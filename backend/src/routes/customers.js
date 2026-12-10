const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

// GET /api/customers
router.get('/', async (req, res, next) => {
  try {
    const { search } = req.query;
    const params = [];
    let where = 'WHERE c.active = TRUE';
    if (search) {
      params.push(`%${search.trim()}%`);
      where += ` AND (c.name ILIKE $1 OR c.phone ILIKE $1 OR c.email ILIKE $1 OR c.tax_id ILIKE $1)`;
    }

    const result = await pool.query(
      `SELECT c.*,
              COUNT(s.id) FILTER (WHERE s.status = 'completada')::int AS total_purchases,
              COALESCE(SUM(s.total) FILTER (WHERE s.status = 'completada'), 0)::numeric(12,2) AS total_spent,
              MAX(s.sale_date) FILTER (WHERE s.status = 'completada') AS last_purchase
       FROM customers c
       LEFT JOIN sales s ON s.customer_id = c.id
       ${where}
       GROUP BY c.id
       ORDER BY c.name ASC`,
      params
    );
    res.json(result.rows.map((r) => ({ ...r, total_spent: Number(r.total_spent) })));
  } catch (err) {
    next(err);
  }
});

// GET /api/customers/:id/sales
router.get('/:id/sales', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT id, folio, total, discount, payment_method, status, sale_date
       FROM sales
       WHERE customer_id = $1
       ORDER BY sale_date DESC
       LIMIT 50`,
      [req.params.id]
    );
    res.json(result.rows.map((r) => ({ ...r, total: Number(r.total), discount: Number(r.discount) })));
  } catch (err) {
    next(err);
  }
});

// POST /api/customers
router.post('/', async (req, res, next) => {
  try {
    const { name, phone, email, address, tax_id, customer_type, notes } = req.body;
    if (!name) return res.status(400).json({ error: 'El nombre del cliente es obligatorio.' });

    const result = await pool.query(
      `INSERT INTO customers (name, phone, email, address, tax_id, customer_type, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [name.trim(), phone || '', email || '', address || '', tax_id || '', customer_type || 'Minorista', notes || '']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

// PUT /api/customers/:id
router.put('/:id', async (req, res, next) => {
  try {
    const { name, phone, email, address, tax_id, customer_type, notes } = req.body;
    const result = await pool.query(
      `UPDATE customers
       SET name=$1, phone=$2, email=$3, address=$4, tax_id=$5, customer_type=$6, notes=$7
       WHERE id=$8 RETURNING *`,
      [name.trim(), phone || '', email || '', address || '', tax_id || '', customer_type || 'Minorista', notes || '', req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Cliente no encontrado.' });
    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/customers/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const result = await pool.query('UPDATE customers SET active = FALSE WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Cliente no encontrado.' });
    res.json({ message: 'Cliente eliminado correctamente.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
