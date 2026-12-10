const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

// GET /api/reports/top-products?startDate=&endDate=&main_group=&sortBy=revenue|quantity
router.get('/top-products', async (req, res, next) => {
  try {
    const { startDate, endDate, main_group, sortBy = 'revenue' } = req.query;
    const conditions = [`s.status = 'completada'`];
    const params = [];

    if (startDate) {
      params.push(startDate);
      conditions.push(`s.sale_date::date >= $${params.length}::date`);
    }
    if (endDate) {
      params.push(endDate);
      conditions.push(`s.sale_date::date <= $${params.length}::date`);
    }
    if (main_group && main_group !== 'Todos') {
      params.push(main_group);
      conditions.push(`si.product_group = $${params.length}`);
    }

    const orderCol = sortBy === 'quantity' ? 'total_quantity DESC' : 'total_revenue DESC';
    const where = `WHERE ${conditions.join(' AND ')}`;

    const productsRes = await pool.query(
      `SELECT
         si.product_id,
         si.product_name,
         si.product_group,
         COALESCE(p.category, 'General') AS category,
         si.unit,
         COALESCE(p.stock, 0)::numeric(12,3) AS current_stock,
         COALESCE(SUM(si.quantity), 0)::numeric(12,3) AS total_quantity,
         COALESCE(SUM(si.subtotal), 0)::numeric(12,2) AS total_revenue,
         COALESCE(SUM(si.quantity * si.cost_price), 0)::numeric(12,2) AS total_cost,
         COALESCE(SUM(si.subtotal - si.quantity * si.cost_price), 0)::numeric(12,2) AS total_profit,
         COUNT(DISTINCT si.sale_id)::int AS sales_count
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       LEFT JOIN products p ON p.id = si.product_id
       ${where}
       GROUP BY si.product_id, si.product_name, si.product_group, p.category, si.unit, p.stock
       ORDER BY ${orderCol}`,
      params
    );

    const categoryRes = await pool.query(
      `SELECT
         COALESCE(p.category, si.product_group) AS category,
         si.product_group,
         COALESCE(SUM(si.subtotal), 0)::numeric(12,2) AS revenue,
         COALESCE(SUM(si.quantity), 0)::numeric(12,3) AS quantity
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       LEFT JOIN products p ON p.id = si.product_id
       ${where}
       GROUP BY COALESCE(p.category, si.product_group), si.product_group
       ORDER BY revenue DESC`,
      params
    );

    const rows = productsRes.rows.map((r) => {
      const rev = Number(r.total_revenue);
      const profit = Number(r.total_profit);
      return {
        ...r,
        current_stock: Number(r.current_stock),
        total_quantity: Number(r.total_quantity),
        total_revenue: rev,
        total_cost: Number(r.total_cost),
        total_profit: profit,
        margin_pct: rev > 0 ? Number(((profit / rev) * 100).toFixed(1)) : 0,
      };
    });

    const grandTotal = rows.reduce((acc, r) => acc + r.total_revenue, 0);

    res.json({
      grand_total_revenue: Number(grandTotal.toFixed(2)),
      products: rows.map((r) => ({
        ...r,
        share_pct: grandTotal > 0 ? Number(((r.total_revenue / grandTotal) * 100).toFixed(1)) : 0,
      })),
      by_category: categoryRes.rows.map((r) => ({
        ...r,
        revenue: Number(r.revenue),
        quantity: Number(r.quantity),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/reports/projections?horizon=14|30|7
router.get('/projections', async (req, res, next) => {
  try {
    const horizon = Math.min(60, Math.max(7, Number(req.query.horizon || 14)));

    // Fetch last 45 days of daily sales
    const dailyRes = await pool.query(
      `WITH dates AS (
         SELECT generate_series(CURRENT_DATE - INTERVAL '44 days', CURRENT_DATE, INTERVAL '1 day')::date AS dt
       )
       SELECT
         TO_CHAR(d.dt, 'YYYY-MM-DD') AS date,
         EXTRACT(DOW FROM d.dt)::int AS dow,
         COALESCE(SUM(s.total), 0)::numeric(12,2) AS revenue,
         COUNT(s.id)::int AS tx_count
       FROM dates d
       LEFT JOIN sales s ON s.sale_date::date = d.dt AND s.status = 'completada'
       GROUP BY d.dt
       ORDER BY d.dt ASC`
    );

    const history = dailyRes.rows.map((r, idx) => ({
      idx,
      date: r.date,
      dow: r.dow,
      revenue: Number(r.revenue),
      tx_count: r.tx_count,
    }));

    // Linear regression (y = a + b*x) on historical daily revenue
    const n = history.length;
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    for (const pt of history) {
      sumX += pt.idx;
      sumY += pt.revenue;
      sumXY += pt.idx * pt.revenue;
      sumXX += pt.idx * pt.idx;
    }
    const meanX = sumX / n;
    const meanY = sumY / n;
    const denom = sumXX - n * meanX * meanX;
    const slope = denom !== 0 ? (sumXY - n * meanX * meanY) / denom : 0;
    const intercept = meanY - slope * meanX;

    // Day-of-week seasonal index (e.g. Fri/Sat/Sun stronger in butcher shops)
    const dowSums = Array(7).fill(0);
    const dowCounts = Array(7).fill(0);
    for (const pt of history) {
      dowSums[pt.dow] += pt.revenue;
      dowCounts[pt.dow] += 1;
    }
    const dowMultipliers = dowSums.map((s, d) => {
      const avg = dowCounts[d] > 0 ? s / dowCounts[d] : meanY;
      return meanY > 0 ? Math.min(1.8, Math.max(0.5, avg / meanY)) : 1;
    });

    // Recent 14-day average vs prior 14-day average for growth rate
    const recent14 = history.slice(-14).reduce((a, b) => a + b.revenue, 0);
    const prev14 = history.slice(-28, -14).reduce((a, b) => a + b.revenue, 0);
    const growthPct = prev14 > 0 ? Number((((recent14 - prev14) / prev14) * 100).toFixed(1)) : 0;

    // Build combined chart series (last 21 days actual + next `horizon` days projected)
    const recentHistory = history.slice(-21).map((h) => ({
      date: h.date,
      actual: h.revenue,
      projected: null,
    }));

    const forecastPoints = [];
    let totalProjectedRevenue = 0;
    const today = new Date();

    for (let i = 1; i <= horizon; i++) {
      const fDate = new Date(today);
      fDate.setDate(today.getDate() + i);
      const iso = fDate.toISOString().slice(0, 10);
      const dow = fDate.getDay();

      // Trend baseline clamped to positive + seasonal adjustment
      const trendBase = Math.max(meanY * 0.4, intercept + slope * (n - 1 + i));
      const predicted = Number(Math.max(0, trendBase * dowMultipliers[dow]).toFixed(2));
      totalProjectedRevenue += predicted;

      forecastPoints.push({
        date: iso,
        actual: null,
        projected: predicted,
      });
    }

    // Per-product demand forecast over the next `horizon` days based on last 30 days velocity
    const prodVelocityRes = await pool.query(
      `SELECT
         p.id,
         p.sku,
         p.name,
         p.main_group,
         p.category,
         p.unit,
         p.stock::numeric(12,3) AS current_stock,
         p.min_stock::numeric(12,3) AS min_stock,
         p.sale_price::numeric(10,2) AS sale_price,
         p.cost_price::numeric(10,2) AS cost_price,
         COALESCE(SUM(si.quantity), 0)::numeric(12,3) AS sold_30d,
         COALESCE(SUM(si.subtotal), 0)::numeric(12,2) AS rev_30d
       FROM products p
       LEFT JOIN sale_items si ON si.product_id = p.id
       LEFT JOIN sales s ON s.id = si.sale_id AND s.status = 'completada' AND s.sale_date >= NOW() - INTERVAL '30 days'
       WHERE p.active = TRUE
       GROUP BY p.id
       ORDER BY rev_30d DESC`
    );

    // Apply modest growth multiplier clamped between 0.85 and 1.25
    const growthMult = Math.min(1.25, Math.max(0.85, 1 + growthPct / 100 / 2));

    const productProjections = prodVelocityRes.rows.map((p) => {
      const sold30 = Number(p.sold_30d);
      const dailyRate = sold30 / 30;
      const projectedQty = Number((dailyRate * horizon * growthMult).toFixed(2));
      const projectedRevenue = Number((projectedQty * Number(p.sale_price)).toFixed(2));
      const currentStock = Number(p.current_stock);
      const daysOfStock = dailyRate > 0 ? Number((currentStock / dailyRate).toFixed(1)) : 99;
      const suggestedReorder = Math.max(0, Number((projectedQty + Number(p.min_stock) - currentStock).toFixed(2)));

      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        main_group: p.main_group,
        unit: p.unit,
        current_stock: currentStock,
        daily_avg_qty: Number(dailyRate.toFixed(2)),
        projected_qty: projectedQty,
        projected_revenue: projectedRevenue,
        days_of_stock: daysOfStock,
        suggested_reorder: suggestedReorder,
        estimated_restock_cost: Number((suggestedReorder * Number(p.cost_price)).toFixed(2)),
      };
    });

    res.json({
      horizon_days: horizon,
      summary: {
        avg_daily_revenue: Number(meanY.toFixed(2)),
        daily_trend_slope: Number(slope.toFixed(2)),
        growth_pct_14d: growthPct,
        projected_total_revenue: Number(totalProjectedRevenue.toFixed(2)),
        projected_daily_avg: Number((totalProjectedRevenue / horizon).toFixed(2)),
        projected_30d_estimate: Number(((totalProjectedRevenue / horizon) * 30).toFixed(2)),
      },
      chart_series: [...recentHistory, ...forecastPoints],
      product_projections: productProjections,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
