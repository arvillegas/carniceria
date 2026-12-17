const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

function computeStatus(row) {
  if (!row.active) return 'inactiva';
  const today = new Date().toISOString().slice(0, 10);
  const start = new Date(row.start_date).toISOString().slice(0, 10);
  const end = new Date(row.end_date).toISOString().slice(0, 10);
  if (today < start) return 'programada';
  if (today > end) return 'vencida';
  return 'vigente';
}

function formatOffer(r) {
  return {
    ...r,
    discount_value: Number(r.discount_value),
    min_quantity: Number(r.min_quantity || 0),
    product_sale_price: r.product_sale_price !== null && r.product_sale_price !== undefined ? Number(r.product_sale_price) : null,
    computed_status: computeStatus(r),
  };
}

// GET /api/offers
router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT o.*, p.name AS product_name, p.sku AS product_sku, p.sale_price AS product_sale_price, p.unit AS product_unit
       FROM offers o
       LEFT JOIN products p ON p.id = o.product_id
       ORDER BY o.active DESC, o.end_date DESC, o.id DESC`
    );
    res.json(result.rows.map(formatOffer));
  } catch (err) {
    next(err);
  }
});

// GET /api/offers/active
router.get('/active', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT o.*, p.name AS product_name, p.sku AS product_sku, p.sale_price AS product_sale_price, p.unit AS product_unit
       FROM offers o
       LEFT JOIN products p ON p.id = o.product_id
       WHERE o.active = TRUE
         AND CURRENT_DATE BETWEEN o.start_date AND o.end_date
       ORDER BY o.id DESC`
    );
    res.json(result.rows.map(formatOffer));
  } catch (err) {
    next(err);
  }
});

// POST /api/offers
router.post('/', async (req, res, next) => {
  try {
    const {
      name,
      description = '',
      offer_type = 'percentage',
      discount_value,
      scope = 'product',
      product_id = null,
      target_group = null,
      target_category = null,
      min_quantity = 0,
      start_date,
      end_date,
      active = true,
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'El nombre de la oferta es obligatorio.' });
    }
    if (!['percentage', 'fixed_price', 'fixed_discount'].includes(offer_type)) {
      return res.status(400).json({ error: 'Tipo de oferta inválido.' });
    }
    const val = Number(discount_value);
    if (isNaN(val) || val <= 0) {
      return res.status(400).json({ error: 'El valor de la oferta debe ser mayor a 0.' });
    }
    if (offer_type === 'percentage' && val > 95) {
      return res.status(400).json({ error: 'El porcentaje de descuento no puede exceder 95%.' });
    }
    if (!end_date) {
      return res.status(400).json({ error: 'La fecha de fin es obligatoria.' });
    }
    if (scope === 'product' && !product_id) {
      return res.status(400).json({ error: 'Selecciona el producto al que aplica la oferta.' });
    }
    if (scope === 'group' && !target_group) {
      return res.status(400).json({ error: 'Selecciona el grupo (Carne o Productos Extras).' });
    }
    if (scope === 'category' && !target_category) {
      return res.status(400).json({ error: 'Indica la categoría a la que aplica la oferta.' });
    }

    const result = await pool.query(
      `INSERT INTO offers (
         name, description, offer_type, discount_value, scope,
         product_id, target_group, target_category, min_quantity,
         start_date, end_date, active
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10::date, CURRENT_DATE),$11::date,$12)
       RETURNING *`,
      [
        name.trim(),
        description.trim(),
        offer_type,
        val,
        scope,
        scope === 'product' ? Number(product_id) : null,
        scope === 'group' ? target_group : null,
        scope === 'category' ? target_category.trim() : null,
        Math.max(0, Number(min_quantity || 0)),
        start_date || null,
        end_date,
        Boolean(active),
      ]
    );
    res.status(201).json(formatOffer(result.rows[0]));
  } catch (err) {
    next(err);
  }
});

// PUT /api/offers/:id
router.put('/:id', async (req, res, next) => {
  try {
    const {
      name,
      description,
      offer_type,
      discount_value,
      scope,
      product_id,
      target_group,
      target_category,
      min_quantity,
      start_date,
      end_date,
      active,
    } = req.body;

    // Quick toggle support if only `active` is sent
    if (Object.keys(req.body).length === 1 && active !== undefined) {
      const toggleRes = await pool.query(
        'UPDATE offers SET active = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
        [Boolean(active), req.params.id]
      );
      if (toggleRes.rowCount === 0) return res.status(404).json({ error: 'Oferta no encontrada.' });
      return res.json(formatOffer(toggleRes.rows[0]));
    }

    const result = await pool.query(
      `UPDATE offers
       SET name=$1, description=$2, offer_type=$3, discount_value=$4, scope=$5,
           product_id=$6, target_group=$7, target_category=$8, min_quantity=$9,
           start_date=COALESCE($10::date, start_date), end_date=$11::date,
           active=COALESCE($12, active), updated_at=NOW()
       WHERE id=$13 RETURNING *`,
      [
        name.trim(),
        (description || '').trim(),
        offer_type,
        Number(discount_value),
        scope,
        scope === 'product' && product_id ? Number(product_id) : null,
        scope === 'group' ? target_group : null,
        scope === 'category' ? (target_category || '').trim() : null,
        Math.max(0, Number(min_quantity || 0)),
        start_date || null,
        end_date,
        active,
        req.params.id,
      ]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: 'Oferta no encontrada.' });
    res.json(formatOffer(result.rows[0]));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/offers/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const result = await pool.query('DELETE FROM offers WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Oferta no encontrada.' });
    res.json({ message: 'Oferta eliminada correctamente.' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
