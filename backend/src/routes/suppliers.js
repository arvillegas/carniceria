const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

// GET /api/suppliers
router.get('/', async (req, res, next) => {
  try {
    const { search } = req.query;
    const params = [];
    let where = 'WHERE s.active = TRUE';
    if (search) {
      params.push(`%${search.trim()}%`);
      where += ` AND (s.name ILIKE $1 OR s.contact_name ILIKE $1 OR s.category ILIKE $1)`;
    }

    const result = await pool.query(
      `SELECT s.*,
              (SELECT COUNT(*)::int FROM products p WHERE p.supplier_id = s.id AND p.active = TRUE) AS products_count,
              (SELECT COUNT(*)::int FROM supplier_purchases sp WHERE sp.supplier_id = s.id) AS purchases_count
       FROM suppliers s
       ${where}
       ORDER BY s.name ASC`,
      params
    );
    res.json(result.rows.map((r) => ({ ...r, balance: Number(r.balance) })));
  } catch (err) {
    next(err);
  }
});

// POST /api/suppliers
router.post('/', async (req, res, next) => {
  try {
    const { name, contact_name, phone, email, address, tax_id, category, payment_terms, notes } = req.body;
    if (!name) return res.status(400).json({ error: 'El nombre del proveedor es obligatorio.' });

    const result = await pool.query(
      `INSERT INTO suppliers (name, contact_name, phone, email, address, tax_id, category, payment_terms, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [name.trim(), contact_name || '', phone || '', email || '', address || '', tax_id || '', category || 'Carnes', payment_terms || 'Contado', notes || '']
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

// PUT /api/suppliers/:id
router.put('/:id', async (req, res, next) => {
  try {
    const { name, contact_name, phone, email, address, tax_id, category, payment_terms, notes } = req.body;
    const result = await pool.query(
      `UPDATE suppliers
       SET name=$1, contact_name=$2, phone=$3, email=$4, address=$5, tax_id=$6, category=$7, payment_terms=$8, notes=$9
       WHERE id=$10 RETURNING *`,
      [name.trim(), contact_name || '', phone || '', email || '', address || '', tax_id || '', category || 'Carnes', payment_terms || 'Contado', notes || '', req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Proveedor no encontrado.' });
    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/suppliers/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const result = await pool.query('UPDATE suppliers SET active = FALSE WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Proveedor no encontrado.' });
    res.json({ message: 'Proveedor desactivado.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/suppliers/purchases/list
router.get('/purchases/list', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT sp.*, s.name AS supplier_name, u.full_name AS user_name
       FROM supplier_purchases sp
       JOIN suppliers s ON s.id = sp.supplier_id
       LEFT JOIN users u ON u.id = sp.user_id
       ORDER BY sp.purchase_date DESC, sp.id DESC
       LIMIT 100`
    );
    res.json(
      result.rows.map((r) => ({
        ...r,
        total: Number(r.total),
        paid_amount: Number(r.paid_amount),
        pending_amount: Number((Number(r.total) - Number(r.paid_amount)).toFixed(2)),
      }))
    );
  } catch (err) {
    next(err);
  }
});

// POST /api/suppliers/purchases (Registers stock entry + supplier payable/payment)
router.post('/purchases', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const {
      supplier_id, invoice_number = '', paid_amount = 0,
      payment_method = 'Transferencia', notes = '', items = [],
    } = req.body;

    if (!supplier_id || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Selecciona un proveedor y al menos un producto.' });
    }

    await client.query('BEGIN');
    const supRes = await client.query('SELECT * FROM suppliers WHERE id = $1 FOR UPDATE', [supplier_id]);
    if (supRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Proveedor no encontrado.' });
    }
    const supplier = supRes.rows[0];

    let total = 0;
    const processed = [];
    for (const item of items) {
      const qty = Number(item.quantity);
      const unitCost = Number(item.unit_cost);
      if (qty <= 0 || unitCost < 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Cantidades y costos inválidos.' });
      }
      const lineSub = Number((qty * unitCost).toFixed(2));
      total += lineSub;
      processed.push({ product_id: item.product_id, qty, unitCost, lineSub });
    }

    const paid = Math.min(total, Math.max(0, Number(paid_amount || 0)));
    const pending = Number((total - paid).toFixed(2));
    const status = pending <= 0 ? 'pagado' : paid > 0 ? 'parcial' : 'pendiente';

    const seqRes = await client.query('SELECT COALESCE(MAX(id), 0) + 2001 AS next_num FROM supplier_purchases');
    const folio = `OC-${seqRes.rows[0].next_num}`;

    const purRes = await client.query(
      `INSERT INTO supplier_purchases (folio, supplier_id, user_id, total, paid_amount, status, invoice_number, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [folio, supplier_id, req.user.id, total, paid, status, invoice_number, notes]
    );
    const purchase = purRes.rows[0];

    for (const it of processed) {
      await client.query(
        `INSERT INTO supplier_purchase_items (purchase_id, product_id, quantity, unit_cost, subtotal)
         VALUES ($1,$2,$3,$4,$5)`,
        [purchase.id, it.product_id, it.qty, it.unitCost, it.lineSub]
      );

      // Update product stock & cost price
      const pRes = await client.query('SELECT stock FROM products WHERE id = $1 FOR UPDATE', [it.product_id]);
      if (pRes.rowCount > 0) {
        const prevStock = Number(pRes.rows[0].stock);
        const newStock = Number((prevStock + it.qty).toFixed(3));
        await client.query(
          'UPDATE products SET stock = $1, cost_price = $2, updated_at = NOW() WHERE id = $3',
          [newStock, it.unitCost, it.product_id]
        );
        await client.query(
          `INSERT INTO inventory_movements (product_id, movement_type, quantity, previous_stock, new_stock, reference_type, reference_id, notes, user_id)
           VALUES ($1, 'entrada', $2, $3, $4, 'compra_proveedor', $5, $6, $7)`,
          [it.product_id, it.qty, prevStock, newStock, purchase.id, `Compra ${folio} - ${supplier.name}`, req.user.id]
        );
      }
    }

    if (pending > 0) {
      await client.query('UPDATE suppliers SET balance = balance + $1 WHERE id = $2', [pending, supplier_id]);
    }

    if (paid > 0) {
      await client.query(
        `INSERT INTO payments (payment_type, reference_id, beneficiary, amount, payment_method, reference_code, notes, user_id)
         VALUES ('proveedor', $1, $2, $3, $4, $5, $6, $7)`,
        [purchase.id, supplier.name, paid, payment_method, invoice_number || folio, `Pago compra ${folio}`, req.user.id]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ ...purchase, total: Number(purchase.total), paid_amount: Number(purchase.paid_amount) });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

module.exports = router;
