const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

// GET /api/payments
router.get('/', async (req, res, next) => {
  try {
    const { payment_type, startDate, endDate } = req.query;
    const conditions = [];
    const params = [];

    if (payment_type && payment_type !== 'todos') {
      params.push(payment_type);
      conditions.push(`p.payment_type = $${params.length}`);
    }
    if (startDate) {
      params.push(startDate);
      conditions.push(`p.payment_date::date >= $${params.length}::date`);
    }
    if (endDate) {
      params.push(endDate);
      conditions.push(`p.payment_date::date <= $${params.length}::date`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const listRes = await pool.query(
      `SELECT p.*, u.full_name AS user_name
       FROM payments p
       LEFT JOIN users u ON u.id = p.user_id
       ${where}
       ORDER BY p.payment_date DESC, p.id DESC
       LIMIT 150`,
      params
    );

    const summaryRes = await pool.query(
      `SELECT payment_type, COALESCE(SUM(amount), 0)::numeric(12,2) AS total, COUNT(*)::int AS count
       FROM payments p
       ${where}
       GROUP BY payment_type`,
      params
    );

    const pendingPurchasesRes = await pool.query(
      `SELECT sp.id, sp.folio, sp.invoice_number, sp.total, sp.paid_amount,
              (sp.total - sp.paid_amount)::numeric(12,2) AS pending_amount,
              sp.status, sp.purchase_date, s.id AS supplier_id, s.name AS supplier_name
       FROM supplier_purchases sp
       JOIN suppliers s ON s.id = sp.supplier_id
       WHERE sp.status IN ('pendiente', 'parcial')
       ORDER BY sp.purchase_date ASC`
    );

    const payments = listRes.rows.map((r) => ({ ...r, amount: Number(r.amount) }));
    const totalPaid = payments.reduce((a, b) => a + b.amount, 0);

    res.json({
      total_paid: Number(totalPaid.toFixed(2)),
      by_type: summaryRes.rows.map((r) => ({ ...r, total: Number(r.total) })),
      pending_supplier_purchases: pendingPurchasesRes.rows.map((r) => ({
        ...r,
        total: Number(r.total),
        paid_amount: Number(r.paid_amount),
        pending_amount: Number(r.pending_amount),
      })),
      payments,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/payments/supplier-purchase/:id  (Pay or abono to a pending supplier purchase)
router.post('/supplier-purchase/:id', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { amount, payment_method = 'Transferencia', reference_code = '', notes = '' } = req.body;
    const payAmt = Number(amount);
    if (isNaN(payAmt) || payAmt <= 0) {
      return res.status(400).json({ error: 'El monto a pagar debe ser mayor a 0.' });
    }

    await client.query('BEGIN');
    const spRes = await client.query(
      `SELECT sp.*, s.name AS supplier_name
       FROM supplier_purchases sp
       JOIN suppliers s ON s.id = sp.supplier_id
       WHERE sp.id = $1 FOR UPDATE`,
      [req.params.id]
    );
    if (spRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Orden de compra no encontrada.' });
    }
    const sp = spRes.rows[0];
    const pending = Number((Number(sp.total) - Number(sp.paid_amount)).toFixed(2));
    if (pending <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Esta orden ya está liquidada.' });
    }

    const applied = Math.min(pending, payAmt);
    const newPaid = Number((Number(sp.paid_amount) + applied).toFixed(2));
    const newStatus = newPaid >= Number(sp.total) ? 'pagado' : 'parcial';

    await client.query(
      'UPDATE supplier_purchases SET paid_amount = $1, status = $2 WHERE id = $3',
      [newPaid, newStatus, sp.id]
    );

    await client.query(
      'UPDATE suppliers SET balance = GREATEST(0, balance - $1) WHERE id = $2',
      [applied, sp.supplier_id]
    );

    const pRes = await client.query(
      `INSERT INTO payments (payment_type, reference_id, beneficiary, amount, payment_method, reference_code, notes, user_id)
       VALUES ('proveedor', $1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [sp.id, sp.supplier_name, applied, payment_method, reference_code || sp.folio, notes || `Abono orden ${sp.folio}`, req.user.id]
    );

    await client.query('COMMIT');
    res.status(201).json({
      payment: { ...pRes.rows[0], amount: Number(pRes.rows[0].amount) },
      new_status: newStatus,
      remaining: Number((Number(sp.total) - newPaid).toFixed(2)),
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// POST /api/payments (Manual miscellaneous payment)
router.post('/', async (req, res, next) => {
  try {
    const { payment_type = 'otro', beneficiary, amount, payment_method = 'Transferencia', reference_code = '', notes = '' } = req.body;
    if (!beneficiary || !amount || Number(amount) <= 0) {
      return res.status(400).json({ error: 'Beneficiario y monto mayor a 0 son obligatorios.' });
    }

    const result = await pool.query(
      `INSERT INTO payments (payment_type, beneficiary, amount, payment_method, reference_code, notes, user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [payment_type, beneficiary.trim(), Number(amount), payment_method, reference_code, notes, req.user.id]
    );
    res.status(201).json({ ...result.rows[0], amount: Number(result.rows[0].amount) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
