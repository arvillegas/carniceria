const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

// --- EMPLOYEES ---
router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query('SELECT * FROM employees ORDER BY active DESC, full_name ASC');
    res.json(result.rows.map((r) => ({ ...r, base_salary: Number(r.base_salary) })));
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const { full_name, position, phone, email, hire_date, base_salary, pay_frequency, notes } = req.body;
    if (!full_name || !position) {
      return res.status(400).json({ error: 'Nombre y puesto son obligatorios.' });
    }
    const result = await pool.query(
      `INSERT INTO employees (full_name, position, phone, email, hire_date, base_salary, pay_frequency, notes)
       VALUES ($1,$2,$3,$4,COALESCE($5::date, CURRENT_DATE),$6,$7,$8) RETURNING *`,
      [full_name.trim(), position.trim(), phone || '', email || '', hire_date || null, Number(base_salary || 0), pay_frequency || 'Quincenal', notes || '']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { full_name, position, phone, email, hire_date, base_salary, pay_frequency, active, notes } = req.body;
    const result = await pool.query(
      `UPDATE employees
       SET full_name=$1, position=$2, phone=$3, email=$4, hire_date=COALESCE($5::date, hire_date),
           base_salary=$6, pay_frequency=$7, active=COALESCE($8, active), notes=$9
       WHERE id=$10 RETURNING *`,
      [full_name.trim(), position.trim(), phone || '', email || '', hire_date || null, Number(base_salary || 0), pay_frequency || 'Quincenal', active, notes || '', req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Empleado no encontrado.' });
    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const result = await pool.query('UPDATE employees SET active = FALSE WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Empleado no encontrado.' });
    res.json({ message: 'Empleado dado de baja.' });
  } catch (err) {
    next(err);
  }
});

// --- PAYROLLS ---
router.get('/payrolls/list', async (req, res, next) => {
  try {
    const { status } = req.query;
    const params = [];
    let where = '';
    if (status && status !== 'todos') {
      params.push(status);
      where = 'WHERE pr.status = $1';
    }

    const result = await pool.query(
      `SELECT pr.*, e.full_name AS employee_name, e.position AS employee_position, e.pay_frequency
       FROM payrolls pr
       JOIN employees e ON e.id = pr.employee_id
       ${where}
       ORDER BY pr.status ASC, pr.period_end DESC, pr.id DESC`,
      params
    );
    res.json(
      result.rows.map((r) => ({
        ...r,
        base_amount: Number(r.base_amount),
        bonuses: Number(r.bonuses),
        overtime: Number(r.overtime),
        deductions: Number(r.deductions),
        net_total: Number(r.net_total),
      }))
    );
  } catch (err) {
    next(err);
  }
});

router.post('/payrolls', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const {
      employee_id, period_start, period_end,
      base_amount, bonuses = 0, overtime = 0, deductions = 0,
      status = 'pendiente', payment_method = 'Transferencia', notes = '',
    } = req.body;

    if (!employee_id || !period_start || !period_end) {
      return res.status(400).json({ error: 'Empleado y fechas del periodo son obligatorios.' });
    }

    const base = Number(base_amount || 0);
    const bon = Number(bonuses || 0);
    const ot = Number(overtime || 0);
    const ded = Number(deductions || 0);
    const netTotal = Number(Math.max(0, base + bon + ot - ded).toFixed(2));

    await client.query('BEGIN');
    const empRes = await client.query('SELECT full_name FROM employees WHERE id = $1', [employee_id]);
    if (empRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Empleado no encontrado.' });
    }

    const paidAt = status === 'pagado' ? new Date() : null;
    const prRes = await client.query(
      `INSERT INTO payrolls (employee_id, period_start, period_end, base_amount, bonuses, overtime, deductions, net_total, status, paid_at, payment_method, notes, user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [employee_id, period_start, period_end, base, bon, ot, ded, netTotal, status, paidAt, payment_method, notes, req.user.id]
    );
    const payroll = prRes.rows[0];

    if (status === 'pagado') {
      const refCode = `NOM-${payroll.id}`;
      await client.query(
        `INSERT INTO payments (payment_type, reference_id, beneficiary, amount, payment_method, reference_code, notes, user_id)
         VALUES ('nomina', $1, $2, $3, $4, $5, $6, $7)`,
        [payroll.id, empRes.rows[0].full_name, netTotal, payment_method, refCode, notes || 'Pago de nómina', req.user.id]
      );
      await client.query(
        `INSERT INTO expenses (category, description, amount, payment_method, expense_date, receipt_ref, payroll_id, user_id)
         VALUES ('Nómina', $1, $2, $3, CURRENT_DATE, $4, $5, $6)`,
        [`Pago nómina - ${empRes.rows[0].full_name}`, netTotal, payment_method, refCode, payroll.id, req.user.id]
      );
    }

    await client.query('COMMIT');
    res.status(201).json(payroll);
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// POST /api/employees/payrolls/:id/pay
router.post('/payrolls/:id/pay', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { payment_method = 'Transferencia', notes } = req.body;
    await client.query('BEGIN');

    const prRes = await client.query(
      `SELECT pr.*, e.full_name AS employee_name
       FROM payrolls pr
       JOIN employees e ON e.id = pr.employee_id
       WHERE pr.id = $1 FOR UPDATE`,
      [req.params.id]
    );
    if (prRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Registro de nómina no encontrado.' });
    }
    const pr = prRes.rows[0];
    if (pr.status === 'pagado') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Esta nómina ya fue pagada.' });
    }

    await client.query(
      `UPDATE payrolls SET status = 'pagado', paid_at = NOW(), payment_method = $1, notes = COALESCE($2, notes)
       WHERE id = $3`,
      [payment_method, notes || null, pr.id]
    );

    const refCode = `NOM-${pr.id}`;
    await client.query(
      `INSERT INTO payments (payment_type, reference_id, beneficiary, amount, payment_method, reference_code, notes, user_id)
       VALUES ('nomina', $1, $2, $3, $4, $5, $6, $7)`,
      [pr.id, pr.employee_name, pr.net_total, payment_method, refCode, notes || `Nómina ${pr.period_start} a ${pr.period_end}`, req.user.id]
    );

    await client.query(
      `INSERT INTO expenses (category, description, amount, payment_method, expense_date, receipt_ref, payroll_id, user_id)
       VALUES ('Nómina', $1, $2, $3, CURRENT_DATE, $4, $5, $6)`,
      [`Pago nómina - ${pr.employee_name}`, pr.net_total, payment_method, refCode, pr.id, req.user.id]
    );

    await client.query('COMMIT');
    res.json({ message: 'Nómina pagada y registrada en gastos y pagos.' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

module.exports = router;
