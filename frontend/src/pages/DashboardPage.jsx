import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  DollarSign,
  ShoppingBag,
  TrendingUp,
  AlertTriangle,
  Receipt,
  Calendar,
  ArrowUpRight,
  Package,
  CreditCard,
  RefreshCw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import api from '../services/api';
import { formatCurrency, formatNumber, todayISO, daysAgoISO } from '../utils/format';

const GROUP_COLORS = ['#D9962B', '#1A1918', '#9A5D12', '#F5C84C'];

export default function DashboardPage() {
  const navigate = useNavigate();
  const [period, setPeriod] = useState('month');
  const [startDate, setStartDate] = useState(daysAgoISO(14));
  const [endDate, setEndDate] = useState(todayISO());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [productView, setProductView] = useState('money'); // 'money' | 'quantity'

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const params = { period };
      if (period === 'range') {
        params.startDate = startDate;
        params.endDate = endDate;
      }
      const res = await api.get('/dashboard', { params });
      setData(res.data);
    } catch (err) {
      console.error('Error loading dashboard:', err);
    } finally {
      setLoading(false);
    }
  }, [period, startDate, endDate]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const periods = [
    { id: 'day', label: 'Hoy' },
    { id: 'week', label: 'Última Semana' },
    { id: 'month', label: 'Este Mes' },
    { id: 'range', label: 'Rango de Fechas' },
  ];

  const topChartProducts = (data?.sales_by_product || []).slice(0, 8).map((p) => ({
    name: p.product_name.length > 18 ? p.product_name.slice(0, 18) + '…' : p.product_name,
    fullName: p.product_name,
    money: p.total_money,
    quantity: p.total_quantity,
    unit: p.unit,
  }));

  return (
    <div className="space-y-6">
      {/* Header & Period Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Dashboard General</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Resumen de ventas por producto y dinero, rentabilidad y alertas de inventario.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-white p-1 rounded-xl border border-stone-200 shadow-2xs">
            {periods.map((p) => (
              <button
                key={p.id}
                onClick={() => setPeriod(p.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition cursor-pointer ${
                  period === p.id
                    ? 'bg-rose-700 text-white shadow-xs'
                    : 'text-stone-600 hover:text-stone-900 hover:bg-stone-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {period === 'range' && (
            <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-xl border border-stone-200 shadow-2xs">
              <Calendar className="w-4 h-4 text-stone-400" />
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="text-xs sm:text-sm text-stone-700 outline-none"
              />
              <span className="text-stone-400 text-xs">a</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="text-xs sm:text-sm text-stone-700 outline-none"
              />
            </div>
          )}

          <button
            onClick={fetchDashboard}
            className="p-2 rounded-xl bg-white border border-stone-200 text-stone-600 hover:bg-stone-100 transition cursor-pointer"
            title="Actualizar datos"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Quick Period Totals Banner */}
      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            onClick={() => setPeriod('day')}
            className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
              period === 'day'
                ? 'bg-rose-50/80 border-rose-300 ring-1 ring-rose-300'
                : 'bg-white border-stone-200 hover:border-stone-300'
            }`}
          >
            <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider">Ventas de Hoy</p>
            <p className="text-xl font-extrabold text-stone-900 mt-1">{formatCurrency(data.quick_totals.today)}</p>
          </button>
          <button
            onClick={() => setPeriod('week')}
            className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
              period === 'week'
                ? 'bg-rose-50/80 border-rose-300 ring-1 ring-rose-300'
                : 'bg-white border-stone-200 hover:border-stone-300'
            }`}
          >
            <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider">Ventas Última Semana</p>
            <p className="text-xl font-extrabold text-stone-900 mt-1">{formatCurrency(data.quick_totals.week)}</p>
          </button>
          <button
            onClick={() => setPeriod('month')}
            className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
              period === 'month'
                ? 'bg-rose-50/80 border-rose-300 ring-1 ring-rose-300'
                : 'bg-white border-stone-200 hover:border-stone-300'
            }`}
          >
            <p className="text-xs font-semibold text-stone-500 uppercase tracking-wider">Ventas Este Mes</p>
            <p className="text-xl font-extrabold text-stone-900 mt-1">{formatCurrency(data.quick_totals.month)}</p>
          </button>
        </div>
      )}

      {/* Low Stock Urgent Alert Strip */}
      {data?.low_stock_alerts?.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-amber-950">
                Alerta de Falta de Productos: {data.low_stock_alerts.length} producto(s) con stock bajo
              </h3>
              <p className="text-xs text-amber-800 mt-0.5">
                {data.low_stock_alerts
                  .slice(0, 4)
                  .map((a) => `${a.name} (${formatNumber(a.stock)} ${a.unit})`)
                  .join(' · ')}
                {data.low_stock_alerts.length > 4 ? ' …' : ''}
              </p>
            </div>
          </div>
          <button
            onClick={() => navigate('/productos?low_stock=true')}
            className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition cursor-pointer"
          >
            <span>Revisar Inventario</span>
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main KPI Cards */}
      {loading && !data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 bg-white rounded-2xl border border-stone-200 animate-pulse" />
          ))}
        </div>
      ) : (
        data && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                    Ingresos del Periodo
                  </span>
                  <div className="p-2 rounded-xl bg-rose-50 text-rose-700">
                    <DollarSign className="w-5 h-5" />
                  </div>
                </div>
                <p className="text-2xl font-extrabold text-stone-900 mt-3">
                  {formatCurrency(data.kpis.total_revenue)}
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  {data.kpis.sales_count} ventas · Ticket prom. {formatCurrency(data.kpis.avg_ticket)}
                </p>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                    Utilidad Bruta
                  </span>
                  <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                </div>
                <p className="text-2xl font-extrabold text-emerald-700 mt-3">
                  {formatCurrency(data.kpis.gross_profit)}
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  {formatNumber(data.kpis.total_units_sold)} kg/uds vendidas · Neta:{' '}
                  <span className={data.kpis.net_profit >= 0 ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'}>
                    {formatCurrency(data.kpis.net_profit)}
                  </span>
                </p>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                    Gastos del Periodo
                  </span>
                  <div className="p-2 rounded-xl bg-amber-50 text-amber-700">
                    <Receipt className="w-5 h-5" />
                  </div>
                </div>
                <p className="text-2xl font-extrabold text-stone-900 mt-3">
                  {formatCurrency(data.kpis.total_expenses)}
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  Nómina pend.: {formatCurrency(data.kpis.pending_payroll)}
                </p>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-2xs">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                    Por Pagar a Proveedores
                  </span>
                  <div className="p-2 rounded-xl bg-indigo-50 text-indigo-700">
                    <CreditCard className="w-5 h-5" />
                  </div>
                </div>
                <p className="text-2xl font-extrabold text-stone-900 mt-3">
                  {formatCurrency(data.kpis.supplier_debt)}
                </p>
                <p className="text-xs text-stone-500 mt-1">
                  {data.kpis.low_stock_count} producto(s) bajo stock mínimo
                </p>
              </div>
            </div>

            {/* Charts Row 1: Trend + Group Split */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-white rounded-2xl p-5 border border-stone-200 shadow-2xs">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-base font-bold text-stone-900">Tendencia de Ventas en Dinero</h2>
                    <p className="text-xs text-stone-500">Comportamiento de ingresos en el periodo seleccionado</p>
                  </div>
                </div>
                <div className="h-72">
                  {data.trend.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-stone-400">
                      Sin ventas registradas en este periodo.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={data.trend}>
                        <defs>
                          <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#D9962B" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#D9962B" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e8e4dc" />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#78716c' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#78716c' }} tickFormatter={(v) => `$${v}`} />
                        <Tooltip
                          formatter={(value) => [formatCurrency(value), 'Ventas']}
                          contentStyle={{ borderRadius: 12, borderColor: '#dfdad0', fontSize: 12 }}
                        />
                        <Area
                          type="monotone"
                          dataKey="revenue"
                          stroke="#B8731C"
                          strokeWidth={2.5}
                          fill="url(#revGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="bg-white rounded-2xl p-5 border border-stone-200 shadow-2xs flex flex-col">
                <h2 className="text-base font-bold text-stone-900">Carne vs Productos Extras</h2>
                <p className="text-xs text-stone-500 mb-3">Distribución de ingresos por grupo</p>
                <div className="h-52">
                  {data.sales_by_group.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-stone-400">Sin datos</div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={data.sales_by_group}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={52}
                          outerRadius={80}
                          paddingAngle={4}
                        >
                          {data.sales_by_group.map((entry, idx) => (
                            <Cell key={entry.name} fill={GROUP_COLORS[idx % GROUP_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(val) => formatCurrency(val)} />
                      </PieChart>
                    </ResponsiveContainer>
                  )}
                </div>
                <div className="space-y-2 mt-auto pt-2 border-t border-stone-100">
                  {data.sales_by_group.map((g, idx) => (
                    <div key={g.name} className="flex items-center justify-between text-sm">
                      <span className="flex items-center gap-2 text-stone-700 font-medium">
                        <span
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: GROUP_COLORS[idx % GROUP_COLORS.length] }}
                        />
                        {g.name}
                      </span>
                      <span className="font-bold text-stone-900">{formatCurrency(g.value)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Charts Row 2: Sales by Product (Money & Units) */}
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
              <div className="lg:col-span-2 bg-white rounded-2xl p-5 border border-stone-200 shadow-2xs">
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div>
                    <h2 className="text-base font-bold text-stone-900">Top Productos</h2>
                    <p className="text-xs text-stone-500">Comparativa del periodo</p>
                  </div>
                  <div className="inline-flex bg-stone-100 p-0.5 rounded-lg text-xs">
                    <button
                      onClick={() => setProductView('money')}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        productView === 'money' ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-500'
                      }`}
                    >
                      Dinero ($)
                    </button>
                    <button
                      onClick={() => setProductView('quantity')}
                      className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        productView === 'quantity' ? 'bg-white text-stone-900 shadow-2xs' : 'text-stone-500'
                      }`}
                    >
                      Cantidad
                    </button>
                  </div>
                </div>
                <div className="h-80">
                  {topChartProducts.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-sm text-stone-400">Sin datos</div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={topChartProducts} layout="vertical" margin={{ left: 10, right: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0ece9" />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#78716c' }} />
                        <YAxis dataKey="name" type="category" width={120} tick={{ fontSize: 11, fill: '#44403c' }} />
                        <Tooltip
                          formatter={(val) =>
                            productView === 'money' ? [formatCurrency(val), 'Venta ($)'] : [formatNumber(val), 'Cantidad']
                          }
                        />
                        <Bar
                          dataKey={productView}
                          fill={productView === 'money' ? '#C07F1D' : '#1A1918'}
                          radius={[0, 6, 6, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              {/* Detailed Table: Sales by Product & Money */}
              <div className="lg:col-span-3 bg-white rounded-2xl border border-stone-200 shadow-2xs overflow-hidden flex flex-col">
                <div className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-stone-900">Ventas por Producto y Dinero</h2>
                    <p className="text-xs text-stone-500">Detalle completo de volumen e ingresos en el periodo</p>
                  </div>
                  <button
                    onClick={() => navigate('/reportes')}
                    className="text-xs font-semibold text-rose-700 hover:text-rose-800 flex items-center gap-1 cursor-pointer"
                  >
                    <span>Ver proyecciones</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="overflow-x-auto flex-1 max-h-96 overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-stone-50 text-stone-500 text-xs uppercase sticky top-0">
                      <tr>
                        <th className="text-left px-4 py-3 font-semibold">Producto</th>
                        <th className="text-left px-4 py-3 font-semibold">Grupo</th>
                        <th className="text-right px-4 py-3 font-semibold">Cantidad</th>
                        <th className="text-right px-4 py-3 font-semibold">Ventas ($)</th>
                        <th className="text-right px-4 py-3 font-semibold">Utilidad</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {data.sales_by_product.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-stone-400">
                            No hay ventas registradas para este periodo.
                          </td>
                        </tr>
                      ) : (
                        data.sales_by_product.map((row) => (
                          <tr key={`${row.product_id}-${row.product_name}`} className="hover:bg-stone-50/70">
                            <td className="px-4 py-3 font-semibold text-stone-900">{row.product_name}</td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${
                                  row.product_group === 'Carne'
                                    ? 'bg-rose-50 text-rose-800'
                                    : 'bg-amber-50 text-amber-800'
                                }`}
                              >
                                {row.product_group}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right text-stone-700">
                              {formatNumber(row.total_quantity)} <span className="text-xs text-stone-400">{row.unit}</span>
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-stone-900">
                              {formatCurrency(row.total_money)}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                              {formatCurrency(row.profit)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        )
      )}
    </div>
  );
}
