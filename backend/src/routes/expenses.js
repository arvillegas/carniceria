const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

// GET /api/expenses
router.get('/', async (req, res, next) => {
  try {
    const { startDate, endDate, category } = req.query;
    const conditions = [];
    const params = [];

    if (startDate) {
      params.push(startDate);
      conditions.push(`e.expense_date >= $${params.length}::date`);
    }
    if (endDate) {
      params.push(endDate);
      conditions.push(`e.expense_date <= $${params.length}::date`);
    }
    if (category && category !== 'Todas') {
      params.push(category);
      conditions.push(`e.category = $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const listRes = await pool.query(
      `SELECT e.*, u.full_name AS user_name
       FROM expenses e
       LEFT JOIN users u ON u.id = e.user_id
       ${where}
       ORDER BY e.expense_date DESC, e.id DESC`,
      params
    );

    const summaryRes = await pool.query(
      `SELECT e.category, COALESCE(SUM(e.amount), 0)::numeric(12,2) AS total, COUNT(*)::int AS count
       FROM expenses e
       ${where}
       GROUP BY e.category
       ORDER BY total DESC`,
      params
    );

    const items = listRes.rows.map((r) => ({ ...r, amount: Number(r.amount) }));
    const totalAmount = items.reduce((a, b) => a + b.amount, 0);

    res.json({
      total_amount: Number(totalAmount.toFixed(2)),
      by_category: summaryRes.rows.map((r) => ({ ...r, total: Number(r.total) })),
      expenses: items,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/expenses
router.post('/', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { category, description, amount, payment_method, expense_date, receipt_ref } = req.body;
    if (!category || !description || !amount || Number(amount) <= 0) {
      return res.status(400).json({ error: 'Categoría, descripción y monto mayor a 0 son obligatorios.' });
    }

    await client.query('BEGIN');
    const expRes = await client.query(
      `INSERT INTO expenses (category, description, amount, payment_method, expense_date, receipt_ref, user_id)
       VALUES ($1,$2,$3,$4,COALESCE($5::date, CURRENT_DATE),$6,$7) RETURNING *`,
      [category, description.trim(), Number(amount), payment_method || 'Efectivo', expense_date || null, receipt_ref || '', req.user.id]
    );
    const expense = expRes.rows[0];

    await client.query(
      `INSERT INTO payments (payment_type, reference_id, beneficiary, amount, payment_method, payment_date, reference_code, notes, user_id)
       VALUES ('gasto', $1, $2, $3, $4, COALESCE($5::timestamptz, NOW()), $6, $7, $8)`,
      [expense.id, category, Number(amount), payment_method || 'Efectivo', expense_date || null, receipt_ref || `GAS-${expense.id}`, description.trim(), req.user.id]
    );

    await client.query('COMMIT');
    res.status(201).json({ ...expense, amount: Number(expense.amount) });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// DELETE /api/expenses/:id
router.delete('/:id', async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const del = await client.query('DELETE FROM expenses WHERE id = $1 RETURNING id', [req.params.id]);
    if (del.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Gasto no encontrado.' });
    }
    await client.query("DELETE FROM payments WHERE payment_type = 'gasto' AND reference_id = $1", [req.params.id]);
    await client.query('COMMIT');
    res.json({ message: 'Gasto eliminado correctamente.' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

module.exports = router;
