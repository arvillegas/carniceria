const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

// GET /api/products
router.get('/', async (req, res, next) => {
  try {
    const { search, main_group, category, low_stock, active = 'true' } = req.query;
    const conditions = [];
    const params = [];

    if (active !== 'all') {
      params.push(active === 'true');
      conditions.push(`p.active = $${params.length}`);
    }
    if (main_group && main_group !== 'Todos') {
      params.push(main_group);
      conditions.push(`p.main_group = $${params.length}`);
    }
    if (category && category !== 'Todas') {
      params.push(category);
      conditions.push(`p.category = $${params.length}`);
    }
    if (low_stock === 'true') {
      conditions.push(`p.stock <= p.min_stock`);
    }
    if (search) {
      params.push(`%${search.trim()}%`);
      conditions.push(`(p.name ILIKE $${params.length} OR p.sku ILIKE $${params.length} OR p.category ILIKE $${params.length})`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT p.*, s.name AS supplier_name,
              (p.stock <= p.min_stock) AS is_low_stock
       FROM products p
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       ${where}
       ORDER BY p.main_group ASC, p.name ASC`,
      params
    );

    res.json(
      result.rows.map((r) => ({
        ...r,
        cost_price: Number(r.cost_price),
        sale_price: Number(r.sale_price),
        stock: Number(r.stock),
        min_stock: Number(r.min_stock),
      }))
    );
  } catch (err) {
    next(err);
  }
});

// GET /api/products/alerts/low-stock
router.get('/alerts/low-stock', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT p.id, p.sku, p.name, p.main_group, p.category, p.unit, p.stock, p.min_stock, p.cost_price,
              s.id AS supplier_id, s.name AS supplier_name, s.phone AS supplier_phone
       FROM products p
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE p.active = TRUE AND p.stock <= p.min_stock
       ORDER BY (p.stock - p.min_stock) ASC`
    );
    res.json(
      result.rows.map((r) => ({
        ...r,
        stock: Number(r.stock),
        min_stock: Number(r.min_stock),
        cost_price: Number(r.cost_price),
      }))
    );
  } catch (err) {
    next(err);
  }
});

// GET /api/products/movements
router.get('/movements', async (req, res, next) => {
  try {
    const { product_id, limit = 100 } = req.query;
    const params = [];
    let where = '';
    if (product_id) {
      params.push(product_id);
      where = `WHERE im.product_id = $1`;
    }
    params.push(Number(limit));

    const result = await pool.query(
      `SELECT im.*, p.name AS product_name, p.sku, p.unit, u.full_name AS user_name
       FROM inventory_movements im
       JOIN products p ON p.id = im.product_id
       LEFT JOIN users u ON u.id = im.user_id
       ${where}
       ORDER BY im.created_at DESC
       LIMIT $${params.length}`,
      params
    );
    res.json(
      result.rows.map((r) => ({
        ...r,
        quantity: Number(r.quantity),
        previous_stock: Number(r.previous_stock),
        new_stock: Number(r.new_stock),
      }))
    );
  } catch (err) {
    next(err);
  }
});

// POST /api/products
router.post('/', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const {
      sku, name, main_group, category, unit,
      cost_price, sale_price, stock, min_stock, supplier_id,
    } = req.body;

    if (!sku || !name) {
      return res.status(400).json({ error: 'SKU y nombre son obligatorios.' });
    }

    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO products (sku, name, main_group, category, unit, cost_price, sale_price, stock, min_stock, supplier_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        sku.trim().toUpperCase(),
        name.trim(),
        main_group || 'Carne',
        category || 'Res',
        unit || 'kg',
        Number(cost_price || 0),
        Number(sale_price || 0),
        Number(stock || 0),
        Number(min_stock || 5),
        supplier_id || null,
      ]
    );
    const created = result.rows[0];

    if (Number(stock) > 0) {
      await client.query(
        `INSERT INTO inventory_movements (product_id, movement_type, quantity, previous_stock, new_stock, reference_type, notes, user_id)
         VALUES ($1, 'entrada', $2, 0, $2, 'alta_producto', 'Stock inicial al crear producto', $3)`,
        [created.id, Number(stock), req.user.id]
      );
    }

    await client.query('COMMIT');
    res.status(201).json(created);
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ya existe un producto con ese código SKU.' });
    }
    next(err);
  } finally {
    client.release();
  }
});

// PUT /api/products/:id
router.put('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      sku, name, main_group, category, unit,
      cost_price, sale_price, min_stock, supplier_id, active,
    } = req.body;

    const result = await pool.query(
      `UPDATE products
       SET sku=$1, name=$2, main_group=$3, category=$4, unit=$5,
           cost_price=$6, sale_price=$7, min_stock=$8, supplier_id=$9,
           active=COALESCE($10, active), updated_at=NOW()
       WHERE id=$11 RETURNING *`,
      [
        sku.trim().toUpperCase(),
        name.trim(),
        main_group || 'Carne',
        category || 'Res',
        unit || 'kg',
        Number(cost_price || 0),
        Number(sale_price || 0),
        Number(min_stock || 5),
        supplier_id || null,
        active,
        id,
      ]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: 'Producto no encontrado.' });
    res.json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ya existe un producto con ese SKU.' });
    }
    next(err);
  }
});

// POST /api/products/:id/adjust-stock
router.post('/:id/adjust-stock', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { movement_type, quantity, notes } = req.body;
    const qty = Number(quantity);

    if (!['entrada', 'salida', 'ajuste', 'merma'].includes(movement_type)) {
      return res.status(400).json({ error: 'Tipo de movimiento inválido.' });
    }
    if (isNaN(qty) || qty < 0) {
      return res.status(400).json({ error: 'Cantidad inválida.' });
    }

    await client.query('BEGIN');
    const prodRes = await client.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [id]);
    if (prodRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    const prevStock = Number(prodRes.rows[0].stock);
    let newStock = prevStock;
    if (movement_type === 'entrada') {
      newStock = prevStock + qty;
    } else if (movement_type === 'salida' || movement_type === 'merma') {
      newStock = Math.max(0, prevStock - qty);
    } else if (movement_type === 'ajuste') {
      newStock = qty; // exact physical count
    }

    await client.query('UPDATE products SET stock = $1, updated_at = NOW() WHERE id = $2', [newStock, id]);

    const movRes = await client.query(
      `INSERT INTO inventory_movements (product_id, movement_type, quantity, previous_stock, new_stock, reference_type, notes, user_id)
       VALUES ($1, $2, $3, $4, $5, 'ajuste_manual', $6, $7) RETURNING *`,
      [id, movement_type, qty, prevStock, newStock, notes || 'Ajuste manual de inventario', req.user.id]
    );

    await client.query('COMMIT');
    res.json({
      product_id: Number(id),
      previous_stock: prevStock,
      new_stock: newStock,
      movement: movRes.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// DELETE /api/products/:id (soft delete)
router.delete('/:id', async (req, res, next) => {
  try {
    const result = await pool.query('UPDATE products SET active = FALSE, updated_at = NOW() WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Producto no encontrado.' });
    res.json({ message: 'Producto desactivado correctamente.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
