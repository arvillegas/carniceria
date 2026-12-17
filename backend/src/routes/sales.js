const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

// GET /api/sales
router.get('/', async (req, res, next) => {
  try {
    const { startDate, endDate, status, payment_method, search, limit = 100 } = req.query;
    const conditions = [];
    const params = [];

    if (startDate) {
      params.push(startDate);
      conditions.push(`s.sale_date::date >= $${params.length}::date`);
    }
    if (endDate) {
      params.push(endDate);
      conditions.push(`s.sale_date::date <= $${params.length}::date`);
    }
    if (status && status !== 'todas') {
      params.push(status);
      conditions.push(`s.status = $${params.length}`);
    }
    if (payment_method && payment_method !== 'Todos') {
      params.push(payment_method);
      conditions.push(`s.payment_method = $${params.length}`);
    }
    if (search) {
      params.push(`%${search.trim()}%`);
      conditions.push(`(s.folio ILIKE $${params.length} OR s.customer_name ILIKE $${params.length})`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(Number(limit));

    const result = await pool.query(
      `SELECT s.*, u.full_name AS seller_name,
              (SELECT COUNT(*)::int FROM sale_items si WHERE si.sale_id = s.id) AS items_count
       FROM sales s
       LEFT JOIN users u ON u.id = s.user_id
       ${where}
       ORDER BY s.sale_date DESC
       LIMIT $${params.length}`,
      params
    );

    res.json(
      result.rows.map((r) => ({
        ...r,
        subtotal: Number(r.subtotal),
        discount: Number(r.discount),
        total: Number(r.total),
        amount_paid: Number(r.amount_paid),
        change_amount: Number(r.change_amount),
      }))
    );
  } catch (err) {
    next(err);
  }
});

// GET /api/sales/:id
router.get('/:id', async (req, res, next) => {
  try {
    const saleRes = await pool.query(
      `SELECT s.*, u.full_name AS seller_name
       FROM sales s
       LEFT JOIN users u ON u.id = s.user_id
       WHERE s.id = $1`,
      [req.params.id]
    );
    if (saleRes.rowCount === 0) return res.status(404).json({ error: 'Venta no encontrada.' });

    const itemsRes = await pool.query('SELECT * FROM sale_items WHERE sale_id = $1 ORDER BY id ASC', [req.params.id]);

    const sale = saleRes.rows[0];
    res.json({
      ...sale,
      subtotal: Number(sale.subtotal),
      discount: Number(sale.discount),
      total: Number(sale.total),
      amount_paid: Number(sale.amount_paid),
      change_amount: Number(sale.change_amount),
      items: itemsRes.rows.map((i) => ({
        ...i,
        quantity: Number(i.quantity),
        unit_price: Number(i.unit_price),
        cost_price: Number(i.cost_price),
        subtotal: Number(i.subtotal),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/sales  (Customer is OPTIONAL; automatically deducts inventory!)
router.post('/', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const {
      customer_id = null,
      items = [],
      discount = 0,
      payment_method = 'Efectivo',
      amount_paid,
      notes = '',
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Agrega al menos un producto para registrar la venta.' });
    }

    await client.query('BEGIN');

    // Optional customer lookup
    let customerName = 'Público General';
    let validCustomerId = null;
    if (customer_id) {
      const custRes = await client.query('SELECT id, name FROM customers WHERE id = $1', [customer_id]);
      if (custRes.rowCount > 0) {
        validCustomerId = custRes.rows[0].id;
        customerName = custRes.rows[0].name;
      }
    }

    let subtotal = 0;
    const processedItems = [];
    const lowStockWarnings = [];

    for (const item of items) {
      const qty = Number(item.quantity);
      if (isNaN(qty) || qty <= 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Todas las cantidades deben ser mayores a 0.' });
      }

      const prodRes = await client.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [item.product_id]);
      if (prodRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: `Producto ID ${item.product_id} no encontrado.` });
      }

      const prod = prodRes.rows[0];
      const currentStock = Number(prod.stock);
      if (currentStock < qty) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Stock insuficiente para "${prod.name}". Disponible: ${currentStock} ${prod.unit}, solicitado: ${qty} ${prod.unit}.`,
        });
      }

      const unitPrice = item.unit_price !== undefined ? Number(item.unit_price) : Number(prod.sale_price);
      const originalPrice =
        item.original_price !== undefined && item.original_price !== null
          ? Number(item.original_price)
          : Number(prod.sale_price);
      const pricingTier = item.pricing_tier || 'regular';
      const offerName = item.offer_name || null;
      const lineSub = Number((qty * unitPrice).toFixed(2));
      subtotal += lineSub;

      const newStock = Number((currentStock - qty).toFixed(3));
      processedItems.push({
        prod,
        qty,
        unitPrice,
        originalPrice,
        pricingTier,
        offerName,
        lineSub,
        prevStock: currentStock,
        newStock,
      });

      if (newStock <= Number(prod.min_stock)) {
        lowStockWarnings.push({
          id: prod.id,
          name: prod.name,
          new_stock: newStock,
          min_stock: Number(prod.min_stock),
          unit: prod.unit,
        });
      }
    }

    const disc = Math.max(0, Number(discount || 0));
    const total = Number(Math.max(0, subtotal - disc).toFixed(2));
    const paid = amount_paid !== undefined && amount_paid !== '' ? Number(amount_paid) : total;
    const change = Number(Math.max(0, paid - total).toFixed(2));

    // Generate next folio
    const seqRes = await client.query("SELECT COALESCE(MAX(id), 0) + 1001 AS next_num FROM sales");
    const folio = `V-${seqRes.rows[0].next_num}-${Date.now().toString().slice(-3)}`;

    const saleRes = await client.query(
      `INSERT INTO sales (folio, customer_id, customer_name, user_id, subtotal, discount, total, payment_method, amount_paid, change_amount, status, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'completada',$11)
       RETURNING *`,
      [folio, validCustomerId, customerName, req.user.id, subtotal, disc, total, payment_method, paid, change, notes]
    );
    const sale = saleRes.rows[0];

    for (const it of processedItems) {
      await client.query(
        `INSERT INTO sale_items (sale_id, product_id, product_name, product_group, unit, quantity, unit_price, cost_price, subtotal, pricing_tier, offer_name, original_price)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          sale.id,
          it.prod.id,
          it.prod.name,
          it.prod.main_group,
          it.prod.unit,
          it.qty,
          it.unitPrice,
          it.prod.cost_price,
          it.lineSub,
          it.pricingTier,
          it.offerName,
          it.originalPrice,
        ]
      );

      await client.query('UPDATE products SET stock = $1, updated_at = NOW() WHERE id = $2', [it.newStock, it.prod.id]);

      await client.query(
        `INSERT INTO inventory_movements (product_id, movement_type, quantity, previous_stock, new_stock, reference_type, reference_id, notes, user_id)
         VALUES ($1, 'salida', $2, $3, $4, 'venta', $5, $6, $7)`,
        [it.prod.id, it.qty, it.prevStock, it.newStock, sale.id, `Venta folio ${folio}`, req.user.id]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({
      ...sale,
      subtotal: Number(sale.subtotal),
      discount: Number(sale.discount),
      total: Number(sale.total),
      amount_paid: Number(sale.amount_paid),
      change_amount: Number(sale.change_amount),
      items: processedItems.map((i) => ({
        product_id: i.prod.id,
        product_name: i.prod.name,
        unit: i.prod.unit,
        quantity: i.qty,
        unit_price: i.unitPrice,
        original_price: i.originalPrice,
        pricing_tier: i.pricingTier,
        offer_name: i.offerName,
        subtotal: i.lineSub,
      })),
      low_stock_warnings: lowStockWarnings,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// POST /api/sales/:id/cancel (Restores stock!)
router.post('/:id/cancel', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    await client.query('BEGIN');

    const saleRes = await client.query('SELECT * FROM sales WHERE id = $1 FOR UPDATE', [id]);
    if (saleRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Venta no encontrada.' });
    }
    const sale = saleRes.rows[0];
    if (sale.status === 'cancelada') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'La venta ya está cancelada.' });
    }

    const itemsRes = await client.query('SELECT * FROM sale_items WHERE sale_id = $1', [id]);
    for (const item of itemsRes.rows) {
      if (!item.product_id) continue;
      const prodRes = await client.query('SELECT stock FROM products WHERE id = $1 FOR UPDATE', [item.product_id]);
      if (prodRes.rowCount === 0) continue;
      const prevStock = Number(prodRes.rows[0].stock);
      const newStock = Number((prevStock + Number(item.quantity)).toFixed(3));

      await client.query('UPDATE products SET stock = $1, updated_at = NOW() WHERE id = $2', [newStock, item.product_id]);
      await client.query(
        `INSERT INTO inventory_movements (product_id, movement_type, quantity, previous_stock, new_stock, reference_type, reference_id, notes, user_id)
         VALUES ($1, 'devolucion', $2, $3, $4, 'cancelacion_venta', $5, $6, $7)`,
        [item.product_id, item.quantity, prevStock, newStock, sale.id, `Cancelación venta ${sale.folio}`, req.user.id]
      );
    }

    await client.query("UPDATE sales SET status = 'cancelada' WHERE id = $1", [id]);
    await client.query('COMMIT');
    res.json({ message: `Venta ${sale.folio} cancelada y stock reintegrado al inventario.` });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

module.exports = router;
