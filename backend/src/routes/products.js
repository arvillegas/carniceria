const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

function formatProduct(r) {
  return {
    ...r,
    cost_price: Number(r.cost_price),
    sale_price: Number(r.sale_price),
    wholesale_cost: r.wholesale_cost !== null && r.wholesale_cost !== undefined ? Number(r.wholesale_cost) : null,
    wholesale_price: r.wholesale_price !== null && r.wholesale_price !== undefined ? Number(r.wholesale_price) : null,
    wholesale_min_qty: r.wholesale_min_qty !== null && r.wholesale_min_qty !== undefined ? Number(r.wholesale_min_qty) : 5,
    stock: Number(r.stock),
    min_stock: Number(r.min_stock),
  };
}

function parseOptionalNumber(val) {
  if (val === '' || val === null || val === undefined) return null;
  const n = Number(val);
  return isNaN(n) ? null : n;
}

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

    res.json(result.rows.map(formatProduct));
  } catch (err) {
    next(err);
  }
});

// GET /api/products/alerts/low-stock
router.get('/alerts/low-stock', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT p.id, p.sku, p.name, p.main_group, p.category, p.unit, p.stock, p.min_stock,
              p.cost_price, p.sale_price, p.wholesale_cost, p.wholesale_price, p.wholesale_min_qty,
              s.id AS supplier_id, s.name AS supplier_name, s.phone AS supplier_phone
       FROM products p
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE p.active = TRUE AND p.stock <= p.min_stock
       ORDER BY (p.stock - p.min_stock) ASC`
    );
    res.json(result.rows.map(formatProduct));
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
      cost_price, sale_price, wholesale_cost, wholesale_price, wholesale_min_qty,
      stock, min_stock, supplier_id,
    } = req.body;

    if (!sku || !name) {
      return res.status(400).json({ error: 'SKU y nombre son obligatorios.' });
    }

    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO products (
         sku, name, main_group, category, unit,
         cost_price, sale_price, wholesale_cost, wholesale_price, wholesale_min_qty,
         stock, min_stock, supplier_id
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [
        sku.trim().toUpperCase(),
        name.trim(),
        main_group || 'Carne',
        category || 'Res',
        unit || 'kg',
        Number(cost_price || 0),
        Number(sale_price || 0),
        parseOptionalNumber(wholesale_cost),
        parseOptionalNumber(wholesale_price),
        parseOptionalNumber(wholesale_min_qty) ?? 5,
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
    res.status(201).json(formatProduct(created));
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
      cost_price, sale_price, wholesale_cost, wholesale_price, wholesale_min_qty,
      min_stock, supplier_id, active,
    } = req.body;

    const result = await pool.query(
      `UPDATE products
       SET sku=$1, name=$2, main_group=$3, category=$4, unit=$5,
           cost_price=$6, sale_price=$7, wholesale_cost=$8, wholesale_price=$9, wholesale_min_qty=$10,
           min_stock=$11, supplier_id=$12, active=COALESCE($13, active), updated_at=NOW()
       WHERE id=$14 RETURNING *`,
      [
        sku.trim().toUpperCase(),
        name.trim(),
        main_group || 'Carne',
        category || 'Res',
        unit || 'kg',
        Number(cost_price || 0),
        Number(sale_price || 0),
        parseOptionalNumber(wholesale_cost),
        parseOptionalNumber(wholesale_price),
        parseOptionalNumber(wholesale_min_qty) ?? 5,
        Number(min_stock || 5),
        supplier_id || null,
        active,
        id,
      ]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: 'Producto no encontrado.' });
    res.json(formatProduct(result.rows[0]));
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Ya existe un producto con ese SKU.' });
    }
    next(err);
  }
});

// POST /api/products/:id/adjust-stock (Also allows editing cost_price, sale_price, and wholesale prices!)
router.post('/:id/adjust-stock', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const {
      movement_type = 'entrada',
      quantity = 0,
      notes = '',
      cost_price,
      sale_price,
      wholesale_cost,
      wholesale_price,
      wholesale_min_qty,
      session_id = null,
    } = req.body;

    const allowedMovements = ['entrada', 'salida', 'ajuste', 'merma', 'solo_precio'];
    if (!allowedMovements.includes(movement_type)) {
      return res.status(400).json({ error: 'Tipo de movimiento inválido.' });
    }

    const qty = movement_type === 'solo_precio' ? 0 : Number(quantity);
    if (movement_type !== 'solo_precio' && (isNaN(qty) || qty < 0)) {
      return res.status(400).json({ error: 'Cantidad inválida.' });
    }

    await client.query('BEGIN');
    const prodRes = await client.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [id]);
    if (prodRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Producto no encontrado.' });
    }

    const prod = prodRes.rows[0];
    const prevStock = Number(prod.stock);
    let newStock = prevStock;

    if (movement_type === 'entrada') {
      newStock = Number((prevStock + qty).toFixed(3));
    } else if (movement_type === 'salida' || movement_type === 'merma') {
      newStock = Number(Math.max(0, prevStock - qty).toFixed(3));
    } else if (movement_type === 'ajuste') {
      newStock = Number(qty.toFixed(3));
    }

    // Resolve optional updated prices (keep existing if omitted)
    const nextCost = cost_price !== undefined && cost_price !== '' ? Number(cost_price) : Number(prod.cost_price);
    const nextSale = sale_price !== undefined && sale_price !== '' ? Number(sale_price) : Number(prod.sale_price);
    const nextWCost =
      wholesale_cost !== undefined ? parseOptionalNumber(wholesale_cost) : parseOptionalNumber(prod.wholesale_cost);
    const nextWPrice =
      wholesale_price !== undefined ? parseOptionalNumber(wholesale_price) : parseOptionalNumber(prod.wholesale_price);
    const nextWMin =
      wholesale_min_qty !== undefined && wholesale_min_qty !== ''
        ? Number(wholesale_min_qty)
        : Number(prod.wholesale_min_qty ?? 5);

    if (isNaN(nextCost) || nextCost < 0 || isNaN(nextSale) || nextSale < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Los precios de costo y venta deben ser números válidos mayores o iguales a 0.' });
    }

    const updatedRes = await client.query(
      `UPDATE products
       SET stock = $1,
           cost_price = $2,
           sale_price = $3,
           wholesale_cost = $4,
           wholesale_price = $5,
           wholesale_min_qty = $6,
           updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [newStock, nextCost, nextSale, nextWCost, nextWPrice, nextWMin, id]
    );

    // Build descriptive audit note including any price adjustments
    const priceChanges = [];
    if (nextCost !== Number(prod.cost_price)) priceChanges.push(`Costo: $${Number(prod.cost_price)}→$${nextCost}`);
    if (nextSale !== Number(prod.sale_price)) priceChanges.push(`Venta: $${Number(prod.sale_price)}→$${nextSale}`);
    if (nextWCost !== parseOptionalNumber(prod.wholesale_cost)) {
      priceChanges.push(`Costo Mayoreo: $${nextWCost ?? 'N/A'}`);
    }
    if (nextWPrice !== parseOptionalNumber(prod.wholesale_price)) {
      priceChanges.push(`Venta Mayoreo: $${nextWPrice ?? 'N/A'}`);
    }

    const baseNote =
      notes?.trim() || (movement_type === 'solo_precio' ? 'Actualización de precios' : 'Ajuste manual de inventario');
    const finalNote = priceChanges.length > 0 ? `${baseNote} (${priceChanges.join(', ')})` : baseNote;

    // Check if an inventory update session is currently open (either explicit session_id or latest open)
    let activeSession = null;
    if (session_id) {
      const sRes = await client.query(
        "SELECT id, supplier_id FROM inventory_sessions WHERE id = $1 AND status = 'abierta'",
        [session_id]
      );
      if (sRes.rowCount > 0) activeSession = sRes.rows[0];
    } else {
      const sRes = await client.query(
        "SELECT id, supplier_id FROM inventory_sessions WHERE status = 'abierta' ORDER BY started_at DESC LIMIT 1"
      );
      if (sRes.rowCount > 0) activeSession = sRes.rows[0];
    }

    const dbMovType = movement_type === 'solo_precio' ? 'ajuste' : movement_type;
    const movRes = await client.query(
      `INSERT INTO inventory_movements (product_id, movement_type, quantity, previous_stock, new_stock, reference_type, notes, user_id, session_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        id,
        dbMovType,
        qty,
        prevStock,
        newStock,
        movement_type === 'solo_precio' ? 'actualizacion_precios' : 'ajuste_manual',
        finalNote,
        req.user.id,
        activeSession ? activeSession.id : null,
      ]
    );

    // If an inventory session is open and stock was added (entrada or positive ajuste), record it in the session summary!
    let recordedInSession = false;
    if (activeSession) {
      const addedQty =
        movement_type === 'entrada'
          ? qty
          : movement_type === 'ajuste' && newStock > prevStock
          ? Number((newStock - prevStock).toFixed(3))
          : 0;

      if (addedQty > 0) {
        const lineSub = Number((addedQty * nextCost).toFixed(2));
        const itemSupplierId = activeSession.supplier_id || prod.supplier_id || null;

        await client.query(
          `INSERT INTO inventory_session_items
             (session_id, product_id, product_name, sku, unit, movement_type, quantity, unit_cost, subtotal, supplier_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            activeSession.id,
            prod.id,
            prod.name,
            prod.sku,
            prod.unit,
            movement_type,
            addedQty,
            nextCost,
            lineSub,
            itemSupplierId,
          ]
        );

        await client.query(
          `UPDATE inventory_sessions
           SET total_items = total_items + 1,
               total_quantity = total_quantity + $1,
               total_cost = total_cost + $2
           WHERE id = $3`,
          [addedQty, lineSub, activeSession.id]
        );
        recordedInSession = true;
      }
    }

    await client.query('COMMIT');
    res.json({
      product_id: Number(id),
      previous_stock: prevStock,
      new_stock: newStock,
      recorded_in_session: recordedInSession,
      session_id: activeSession ? activeSession.id : null,
      product: formatProduct(updatedRes.rows[0]),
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
    const result = await pool.query(
      'UPDATE products SET active = FALSE, updated_at = NOW() WHERE id = $1 RETURNING id',
      [req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Producto no encontrado.' });
    res.json({ message: 'Producto desactivado correctamente.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
