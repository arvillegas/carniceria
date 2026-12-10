const express = require('express');
const pool = require('../db/pool');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();
router.use(authenticateToken);

function resolveDateRange(period, startDate, endDate) {
  const now = new Date();
  let start, end;

  if (period === 'range' && startDate && endDate) {
    start = new Date(`${startDate}T00:00:00`);
    end = new Date(`${endDate}T23:59:59.999`);
  } else if (period === 'week') {
    end = new Date(now);
    end.setHours(23, 59, 59, 999);
    start = new Date(now);
    start.setDate(now.getDate() - 6);
    start.setHours(0, 0, 0, 0);
  } else if (period === 'month') {
    end = new Date(now);
    end.setHours(23, 59, 59, 999);
    start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  } else {
    // default 'day' (hoy)
    start = new Date(now);
    start.setHours(0, 0, 0, 0);
    end = new Date(now);
    end.setHours(23, 59, 59, 999);
  }

  return { start, end };
}

// GET /api/dashboard?period=day|week|month|range&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
router.get('/', async (req, res, next) => {
  try {
    const { period = 'month', startDate, endDate } = req.query;
    const { start, end } = resolveDateRange(period, startDate, endDate);

    // 1. Summary KPIs for the chosen period
    const kpiRes = await pool.query(
      `SELECT
         COUNT(*)::int AS sales_count,
         COALESCE(SUM(total), 0)::numeric(12,2) AS total_revenue,
         COALESCE(AVG(total), 0)::numeric(12,2) AS avg_ticket
       FROM sales
       WHERE status = 'completada' AND sale_date BETWEEN $1 AND $2`,
      [start, end]
    );

    const costProfitRes = await pool.query(
      `SELECT
         COALESCE(SUM(si.quantity), 0)::numeric(12,3) AS total_units_sold,
         COALESCE(SUM(si.quantity * si.cost_price), 0)::numeric(12,2) AS total_cogs,
         COALESCE(SUM(si.subtotal - (si.quantity * si.cost_price)), 0)::numeric(12,2) AS gross_profit
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE s.status = 'completada' AND s.sale_date BETWEEN $1 AND $2`,
      [start, end]
    );

    const expensesRes = await pool.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric(12,2) AS total_expenses
       FROM expenses
       WHERE expense_date BETWEEN $1::date AND $2::date`,
      [start, end]
    );

    // 2. Sales by product (money + quantity) in period
    const salesByProductRes = await pool.query(
      `SELECT
         si.product_id,
         si.product_name,
         si.product_group,
         si.unit,
         COALESCE(SUM(si.quantity), 0)::numeric(12,3) AS total_quantity,
         COALESCE(SUM(si.subtotal), 0)::numeric(12,2) AS total_money,
         COALESCE(SUM(si.subtotal - si.quantity * si.cost_price), 0)::numeric(12,2) AS profit,
         COUNT(DISTINCT si.sale_id)::int AS transactions
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE s.status = 'completada' AND s.sale_date BETWEEN $1 AND $2
       GROUP BY si.product_id, si.product_name, si.product_group, si.unit
       ORDER BY total_money DESC`,
      [start, end]
    );

    // 3. Sales by main group (Carne vs Productos Extras)
    const salesByGroupRes = await pool.query(
      `SELECT
         si.product_group AS name,
         COALESCE(SUM(si.subtotal), 0)::numeric(12,2) AS value,
         COALESCE(SUM(si.quantity), 0)::numeric(12,3) AS quantity
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE s.status = 'completada' AND s.sale_date BETWEEN $1 AND $2
       GROUP BY si.product_group
       ORDER BY value DESC`,
      [start, end]
    );

    // 4. Time series trend (by hour if 'day', by date otherwise)
    let trendRes;
    if (period === 'day') {
      trendRes = await pool.query(
        `SELECT
           TO_CHAR(DATE_TRUNC('hour', sale_date), 'HH24:00') AS label,
           COALESCE(SUM(total), 0)::numeric(12,2) AS revenue,
           COUNT(*)::int AS sales_count
         FROM sales
         WHERE status = 'completada' AND sale_date BETWEEN $1 AND $2
         GROUP BY DATE_TRUNC('hour', sale_date)
         ORDER BY DATE_TRUNC('hour', sale_date) ASC`,
        [start, end]
      );
    } else {
      trendRes = await pool.query(
        `SELECT
           TO_CHAR(sale_date::date, 'YYYY-MM-DD') AS label,
           COALESCE(SUM(total), 0)::numeric(12,2) AS revenue,
           COUNT(*)::int AS sales_count
         FROM sales
         WHERE status = 'completada' AND sale_date BETWEEN $1 AND $2
         GROUP BY sale_date::date
         ORDER BY sale_date::date ASC`,
        [start, end]
      );
    }

    // 5. Payment methods breakdown
    const paymentMethodsRes = await pool.query(
      `SELECT
         payment_method AS name,
         COALESCE(SUM(total), 0)::numeric(12,2) AS value,
         COUNT(*)::int AS count
       FROM sales
       WHERE status = 'completada' AND sale_date BETWEEN $1 AND $2
       GROUP BY payment_method
       ORDER BY value DESC`,
      [start, end]
    );

    // 6. Low stock alerts
    const lowStockRes = await pool.query(
      `SELECT p.id, p.sku, p.name, p.main_group, p.category, p.unit, p.stock, p.min_stock,
              s.name AS supplier_name
       FROM products p
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE p.active = TRUE AND p.stock <= p.min_stock
       ORDER BY (p.stock - p.min_stock) ASC`
    );

    // 7. Quick comparative periods (Today, This Week, This Month)
    const quickTotalsRes = await pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN sale_date::date = CURRENT_DATE THEN total ELSE 0 END), 0)::numeric(12,2) AS today_sales,
         COALESCE(SUM(CASE WHEN sale_date >= CURRENT_DATE - INTERVAL '6 days' THEN total ELSE 0 END), 0)::numeric(12,2) AS week_sales,
         COALESCE(SUM(CASE WHEN sale_date >= DATE_TRUNC('month', CURRENT_DATE) THEN total ELSE 0 END), 0)::numeric(12,2) AS month_sales
       FROM sales
       WHERE status = 'completada'`
    );

    // 8. Accounts payable & pending payroll
    const payablesRes = await pool.query(
      `SELECT
         (SELECT COALESCE(SUM(balance), 0)::numeric(12,2) FROM suppliers WHERE active = TRUE) AS supplier_debt,
         (SELECT COALESCE(SUM(net_total), 0)::numeric(12,2) FROM payrolls WHERE status = 'pendiente') AS pending_payroll`
    );

    const kpi = kpiRes.rows[0];
    const costProfit = costProfitRes.rows[0];
    const totalExpenses = Number(expensesRes.rows[0].total_expenses);
    const grossProfit = Number(costProfit.gross_profit);

    res.json({
      period,
      range: { start, end },
      kpis: {
        sales_count: kpi.sales_count,
        total_revenue: Number(kpi.total_revenue),
        avg_ticket: Number(kpi.avg_ticket),
        total_units_sold: Number(costProfit.total_units_sold),
        total_cogs: Number(costProfit.total_cogs),
        gross_profit: grossProfit,
        total_expenses: totalExpenses,
        net_profit: Number((grossProfit - totalExpenses).toFixed(2)),
        low_stock_count: lowStockRes.rowCount,
        supplier_debt: Number(payablesRes.rows[0].supplier_debt),
        pending_payroll: Number(payablesRes.rows[0].pending_payroll),
      },
      quick_totals: {
        today: Number(quickTotalsRes.rows[0].today_sales),
        week: Number(quickTotalsRes.rows[0].week_sales),
        month: Number(quickTotalsRes.rows[0].month_sales),
      },
      sales_by_product: salesByProductRes.rows.map((r) => ({
        ...r,
        total_quantity: Number(r.total_quantity),
        total_money: Number(r.total_money),
        profit: Number(r.profit),
      })),
      sales_by_group: salesByGroupRes.rows.map((r) => ({
        ...r,
        value: Number(r.value),
        quantity: Number(r.quantity),
      })),
      trend: trendRes.rows.map((r) => ({
        label: r.label,
        revenue: Number(r.revenue),
        sales_count: r.sales_count,
      })),
      payment_methods: paymentMethodsRes.rows.map((r) => ({
        ...r,
        value: Number(r.value),
      })),
      low_stock_alerts: lowStockRes.rows.map((r) => ({
        ...r,
        stock: Number(r.stock),
        min_stock: Number(r.min_stock),
      })),
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
