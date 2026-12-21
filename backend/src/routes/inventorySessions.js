const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

function formatSession(s) {
  if (!s) return null;
  return {
    ...s,
    total_items: Number(s.total_items || 0),
    total_quantity: Number(s.total_quantity || 0),
    total_cost: Number(s.total_cost || 0),
  };
}

function formatItem(it) {
  return {
    ...it,
    quantity: Number(it.quantity),
    unit_cost: Number(it.unit_cost),
    subtotal: Number(it.subtotal),
  };
}

// GET /api/inventory-sessions/active
router.get('/active', async (req, res, next) => {
  try {
    const sesRes = await pool.query(
      `SELECT s.*, u.full_name AS user_name, sup.name AS supplier_name
       FROM inventory_sessions s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       WHERE s.status = 'abierta'
       ORDER BY s.started_at DESC
       LIMIT 1`
    );

    if (sesRes.rowCount === 0) {
      return res.json({ session: null, items: [] });
    }

    const session = formatSession(sesRes.rows[0]);
    const itemsRes = await pool.query(
      `SELECT isi.*, sup.name AS supplier_name
       FROM inventory_session_items isi
       LEFT JOIN suppliers sup ON sup.id = isi.supplier_id
       WHERE isi.session_id = $1
       ORDER BY isi.created_at ASC`,
      [session.id]
    );

    res.json({
      session,
      items: itemsRes.rows.map(formatItem),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/inventory-sessions (history list)
router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT s.*, u.full_name AS user_name, sup.name AS supplier_name
       FROM inventory_sessions s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       ORDER BY s.started_at DESC
       LIMIT 50`
    );
    res.json(result.rows.map(formatSession));
  } catch (err) {
    next(err);
  }
});

// GET /api/inventory-sessions/:id (full summary + items + linked payables)
router.get('/:id', async (req, res, next) => {
  try {
    const sesRes = await pool.query(
      `SELECT s.*, u.full_name AS user_name, sup.name AS supplier_name
       FROM inventory_sessions s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       WHERE s.id = $1`,
      [req.params.id]
    );
    if (sesRes.rowCount === 0) return res.status(404).json({ error: 'Sesión de inventario no encontrada.' });

    const [itemsRes, payablesRes] = await Promise.all([
      pool.query(
        `SELECT isi.*, sup.name AS supplier_name
         FROM inventory_session_items isi
         LEFT JOIN suppliers sup ON sup.id = isi.supplier_id
         WHERE isi.session_id = $1
         ORDER BY isi.created_at ASC`,
        [req.params.id]
      ),
      pool.query(
        `SELECT sp.id, sp.folio, sp.total, sp.paid_amount, sp.status, sp.invoice_number, sp.purchase_date,
                sup.id AS supplier_id, sup.name AS supplier_name
         FROM supplier_purchases sp
         JOIN suppliers sup ON sup.id = sp.supplier_id
         WHERE sp.inventory_session_id = $1
         ORDER BY sp.id ASC`,
        [req.params.id]
      ),
    ]);

    res.json({
      session: formatSession(sesRes.rows[0]),
      items: itemsRes.rows.map(formatItem),
      payables: payablesRes.rows.map((p) => ({
        ...p,
        total: Number(p.total),
        paid_amount: Number(p.paid_amount),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/inventory-sessions/start
router.post('/start', async (req, res, next) => {
  try {
    const { supplier_id = null, notes = '' } = req.body || {};

    // Check if an open session already exists
    const existingRes = await pool.query(
      `SELECT s.*, u.full_name AS user_name, sup.name AS supplier_name
       FROM inventory_sessions s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       WHERE s.status = 'abierta'
       ORDER BY s.started_at DESC
       LIMIT 1`
    );

    if (existingRes.rowCount > 0) {
      const existing = formatSession(existingRes.rows[0]);
      const itemsRes = await pool.query(
        `SELECT isi.*, sup.name AS supplier_name
         FROM inventory_session_items isi
         LEFT JOIN suppliers sup ON sup.id = isi.supplier_id
         WHERE isi.session_id = $1
         ORDER BY isi.created_at ASC`,
        [existing.id]
      );
      return res.json({
        already_open: true,
        session: existing,
        items: itemsRes.rows.map(formatItem),
      });
    }

    const seqRes = await pool.query('SELECT COALESCE(MAX(id), 0) + 1001 AS next_num FROM inventory_sessions');
    const folio = `INV-${seqRes.rows[0].next_num}`;

    const insRes = await pool.query(
      `INSERT INTO inventory_sessions (folio, user_id, supplier_id, status, started_at, notes)
       VALUES ($1, $2, $3, 'abierta', NOW(), $4)
       RETURNING *`,
      [folio, req.user.id, supplier_id ? Number(supplier_id) : null, notes.trim()]
    );

    const fullRes = await pool.query(
      `SELECT s.*, u.full_name AS user_name, sup.name AS supplier_name
       FROM inventory_sessions s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       WHERE s.id = $1`,
      [insRes.rows[0].id]
    );

    res.status(201).json({
      already_open: false,
      session: formatSession(fullRes.rows[0]),
      items: [],
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/inventory-sessions/:id/finish
// Finalizes session, computes summary, and automatically registers pending account(s) payable!
router.post('/:id/finish', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { notes = '', invoice_number = '', supplier_id = null } = req.body || {};

    await client.query('BEGIN');

    const sesRes = await client.query('SELECT * FROM inventory_sessions WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (sesRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Sesión de inventario no encontrada.' });
    }
    const session = sesRes.rows[0];
    if (session.status !== 'abierta') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Esta sesión de inventario ya fue finalizada.' });
    }

    const itemsRes = await client.query(
      `SELECT isi.*, sup.name AS supplier_name
       FROM inventory_session_items isi
       LEFT JOIN suppliers sup ON sup.id = isi.supplier_id
       WHERE isi.session_id = $1
       ORDER BY isi.created_at ASC`,
      [session.id]
    );
    const items = itemsRes.rows.map(formatItem);

    // Override supplier if chosen explicitly on finish, otherwise session supplier, otherwise each item's supplier
    const overrideSupplierId = supplier_id ? Number(supplier_id) : session.supplier_id || null;

    // Group positive additions by supplier to generate pending account(s) payable
    const groups = new Map();
    let totalQty = 0;
    let totalCost = 0;

    for (const it of items) {
      if (it.quantity <= 0) continue;
      totalQty += it.quantity;
      totalCost += it.subtotal;
      const supKey = overrideSupplierId || it.supplier_id || 'DEFAULT';
      if (!groups.has(supKey)) groups.set(supKey, []);
      groups.get(supKey).push(it);
    }

    totalQty = Number(totalQty.toFixed(3));
    totalCost = Number(totalCost.toFixed(2));

    // Helper to resolve fallback supplier if any item had no supplier assigned
    let defaultSupplierId = null;
    async function getFallbackSupplierId() {
      if (defaultSupplierId) return defaultSupplierId;
      const found = await client.query(
        "SELECT id FROM suppliers WHERE name = 'Proveedor General (Inventario)' LIMIT 1"
      );
      if (found.rowCount > 0) {
        defaultSupplierId = found.rows[0].id;
        return defaultSupplierId;
      }
      const created = await client.query(
        `INSERT INTO suppliers (name, contact_name, category, payment_terms, balance, notes)
         VALUES ('Proveedor General (Inventario)', 'Recepción de Almacén', 'General', 'Por pagar', 0, 'Creado automáticamente para cuentas por pagar de inventario')
         RETURNING id`
      );
      defaultSupplierId = created.rows[0].id;
      return defaultSupplierId;
    }

    const createdPayables = [];

    for (const [supKey, groupItems] of groups.entries()) {
      const groupTotal = Number(groupItems.reduce((acc, i) => acc + i.subtotal, 0).toFixed(2));
      if (groupTotal <= 0) continue;

      const resolvedSupId = supKey === 'DEFAULT' ? await getFallbackSupplierId() : Number(supKey);
      const supInfoRes = await client.query('SELECT id, name FROM suppliers WHERE id = $1 FOR UPDATE', [resolvedSupId]);
      const supName = supInfoRes.rows[0]?.name || 'Proveedor';

      const seqRes = await client.query('SELECT COALESCE(MAX(id), 0) + 2001 AS next_num FROM supplier_purchases');
      const poFolio = `OC-${seqRes.rows[0].next_num}`;

      const poNotes =
        `Cuenta pendiente generada al cerrar actualización de inventario ${session.folio}` +
        (notes ? ` · ${notes.trim()}` : '');

      const poRes = await client.query(
        `INSERT INTO supplier_purchases
           (folio, supplier_id, user_id, total, paid_amount, status, invoice_number, notes, inventory_session_id)
         VALUES ($1, $2, $3, $4, 0, 'pendiente', $5, $6, $7)
         RETURNING *`,
        [
          poFolio,
          resolvedSupId,
          req.user.id,
          groupTotal,
          invoice_number?.trim() || session.folio,
          poNotes,
          session.id,
        ]
      );
      const po = poRes.rows[0];

      for (const it of groupItems) {
        await client.query(
          `INSERT INTO supplier_purchase_items (purchase_id, product_id, quantity, unit_cost, subtotal)
           VALUES ($1, $2, $3, $4, $5)`,
          [po.id, it.product_id, it.quantity, it.unit_cost, it.subtotal]
        );
      }

      // Increment supplier accounts payable balance
      await client.query('UPDATE suppliers SET balance = balance + $1 WHERE id = $2', [groupTotal, resolvedSupId]);

      createdPayables.push({
        id: po.id,
        folio: po.folio,
        supplier_id: resolvedSupId,
        supplier_name: supName,
        total: Number(po.total),
        paid_amount: 0,
        status: po.status,
        invoice_number: po.invoice_number,
        purchase_date: po.purchase_date,
      });
    }

    const payableFolios = createdPayables.map((p) => p.folio).join(', ');
    const finalNotes = [session.notes, notes?.trim()].filter(Boolean).join(' · ');

    await client.query(
      `UPDATE inventory_sessions
       SET status = 'cerrada',
           ended_at = NOW(),
           supplier_id = COALESCE($1, supplier_id),
           total_items = $2,
           total_quantity = $3,
           total_cost = $4,
           payable_folios = $5,
           notes = $6
       WHERE id = $7`,
      [overrideSupplierId, items.length, totalQty, totalCost, payableFolios || null, finalNotes || null, session.id]
    );

    const updatedRes = await client.query(
      `SELECT s.*, u.full_name AS user_name, sup.name AS supplier_name
       FROM inventory_sessions s
       LEFT JOIN users u ON u.id = s.user_id
       LEFT JOIN suppliers sup ON sup.id = s.supplier_id
       WHERE s.id = $1`,
      [session.id]
    );

    await client.query('COMMIT');

    res.json({
      session: formatSession(updatedRes.rows[0]),
      items,
      payables: createdPayables,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// POST /api/inventory-sessions/:id/cancel
router.post('/:id/cancel', async (req, res, next) => {
  try {
    const result = await pool.query(
      `UPDATE inventory_sessions
       SET status = 'cancelada', ended_at = NOW()
       WHERE id = $1 AND status = 'abierta'
       RETURNING id, folio`,
      [req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Sesión abierta no encontrada.' });
    res.json({ message: `Sesión ${result.rows[0].folio} cerrada sin generar cuenta pendiente.` });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
