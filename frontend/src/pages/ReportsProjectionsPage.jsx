import { useState, useEffect } from 'react';
import {
  TrendingUp,
  Award,
  Download,
  Calendar,
  ArrowUpRight,
  ArrowDownRight,
  PackageCheck,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  Legend,
} from 'recharts';
import api from '../services/api';
import { formatCurrency, formatNumber, todayISO, daysAgoISO, exportToCSV } from '../utils/format';

export default function ReportsProjectionsPage() {
  const [activeTab, setActiveTab] = useState('top'); // 'top' | 'projections'

  // Top products state
  const [startDate, setStartDate] = useState(daysAgoISO(30));
  const [endDate, setEndDate] = useState(todayISO());
  const [mainGroup, setMainGroup] = useState('Todos');
  const [sortBy, setSortBy] = useState('revenue');
  const [topData, setTopData] = useState(null);

  // Projections state
  const [horizon, setHorizon] = useState(14);
  const [projData, setProjData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadTopProducts = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/reports/top-products', {
        params: { startDate, endDate, main_group: mainGroup, sortBy },
      });
      setTopData(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const loadProjections = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/reports/projections', { params: { horizon } });
      setProjData(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'top') loadTopProducts();
    else loadProjections();
  }, [activeTab, startDate, endDate, mainGroup, sortBy, horizon]);

  const handleExportTop = () => {
    if (!topData?.products?.length) return;
    exportToCSV(
      `productos_mas_vendidos_${startDate}_${endDate}.csv`,
      ['Producto', 'Grupo', 'Categoría', 'Unidad', 'Cantidad Vendida', 'Ingresos ($)', 'Utilidad ($)', 'Margen (%)', 'Participación (%)'],
      topData.products.map((p) => [
        p.product_name,
        p.product_group,
        p.category,
        p.unit,
        p.total_quantity,
        p.total_revenue,
        p.total_profit,
        p.margin_pct,
        p.share_pct,
      ])
    );
  };

  const handleExportProjections = () => {
    if (!projData?.product_projections?.length) return;
    exportToCSV(
      `proyeccion_ventas_${horizon}d.csv`,
      ['SKU', 'Producto', 'Grupo', 'Stock Actual', 'Venta Diaria Prom.', `Demanda Proyectada (${horizon}d)`, 'Ingreso Proyectado ($)', 'Días de Stock', 'Reorden Sugerido', 'Costo Est. Reorden ($)'],
      projData.product_projections.map((p) => [
        p.sku,
        p.name,
        p.main_group,
        p.current_stock,
        p.daily_avg_qty,
        p.projected_qty,
        p.projected_revenue,
        p.days_of_stock,
        p.suggested_reorder,
        p.estimated_restock_cost,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Reportes y Proyecciones</h1>
          <p className="text-sm text-stone-500">
            Ranking de productos más vendidos y proyección estadística de ventas y reabastecimiento.
          </p>
        </div>
        <div className="inline-flex bg-white p-1 rounded-xl border border-stone-200 self-start">
          <button
            onClick={() => setActiveTab('top')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
              activeTab === 'top' ? 'bg-rose-700 text-white' : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <Award className="w-4 h-4" />
            <span>Más Vendidos</span>
          </button>
          <button
            onClick={() => setActiveTab('projections')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold cursor-pointer ${
              activeTab === 'projections' ? 'bg-rose-700 text-white' : 'text-stone-600 hover:bg-stone-100'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>Proyecciones de Ventas</span>
          </button>
        </div>
      </div>

      {activeTab === 'top' ? (
        <div className="space-y-5">
          {/* Filters */}
          <div className="bg-white p-4 rounded-2xl border border-stone-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-stone-200 text-sm">
                <Calendar className="w-4 h-4 text-stone-400" />
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="outline-none text-xs sm:text-sm" />
                <span className="text-stone-400">a</span>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="outline-none text-xs sm:text-sm" />
              </div>
              <select
                value={mainGroup}
                onChange={(e) => setMainGroup(e.target.value)}
                className="px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="Todos">Carne y Extras</option>
                <option value="Carne">Solo Carne</option>
                <option value="Productos Extras">Solo Productos Extras</option>
              </select>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="revenue">Ordenar por Ingresos ($)</option>
                <option value="quantity">Ordenar por Cantidad</option>
              </select>
            </div>
            <button
              onClick={handleExportTop}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Exportar CSV</span>
            </button>
          </div>

          {topData && (
            <>
              {/* Category Chart */}
              <div className="bg-white p-5 rounded-2xl border border-stone-200">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-base font-bold text-stone-900">Ventas por Categoría</h2>
                    <p className="text-xs text-stone-500">
                      Ingresos acumulados en el periodo: <strong>{formatCurrency(topData.grand_total_revenue)}</strong>
                    </p>
                  </div>
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topData.by_category}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0ece9" />
                      <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
                      <Tooltip formatter={(val) => [formatCurrency(val), 'Ingresos']} />
                      <Bar dataKey="revenue" fill="#C07F1D" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Ranking Table */}
              <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                      <tr>
                        <th className="text-center px-4 py-3">#</th>
                        <th className="text-left px-4 py-3">Producto</th>
                        <th className="text-left px-4 py-3">Categoría</th>
                        <th className="text-right px-4 py-3">Cant. Vendida</th>
                        <th className="text-right px-4 py-3">Ingresos ($)</th>
                        <th className="text-right px-4 py-3">Utilidad ($)</th>
                        <th className="text-right px-4 py-3">Margen</th>
                        <th className="text-right px-4 py-3">Participación</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {topData.products.map((p, idx) => (
                        <tr key={`${p.product_id}-${idx}`} className="hover:bg-stone-50">
                          <td className="px-4 py-3 text-center">
                            <span
                              className={`inline-flex w-6 h-6 items-center justify-center rounded-full text-xs font-extrabold ${
                                idx < 3 ? 'bg-rose-700 text-white' : 'bg-stone-100 text-stone-600'
                              }`}
                            >
                              {idx + 1}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-bold text-stone-900">{p.product_name}</td>
                          <td className="px-4 py-3 text-xs text-stone-600">
                            {p.product_group} · {p.category}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold">
                            {formatNumber(p.total_quantity)} <span className="text-xs text-stone-400">{p.unit}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-extrabold text-stone-900">
                            {formatCurrency(p.total_revenue)}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                            {formatCurrency(p.total_profit)}
                          </td>
                          <td className="px-4 py-3 text-right text-xs font-semibold text-stone-700">
                            {p.margin_pct}%
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-2">
                              <div className="w-16 h-2 rounded-full bg-stone-100 overflow-hidden">
                                <div
                                  className="h-full bg-rose-700 rounded-full"
                                  style={{ width: `${Math.min(100, p.share_pct * 3)}%` }}
                                />
                              </div>
                              <span className="text-xs font-bold text-stone-700 w-10">{p.share_pct}%</span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        /* Projections Tab */
        <div className="space-y-5">
          <div className="bg-white p-4 rounded-2xl border border-stone-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-stone-500 uppercase">Horizonte de Proyección:</span>
              {[7, 14, 30].map((d) => (
                <button
                  key={d}
                  onClick={() => setHorizon(d)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${
                    horizon === d ? 'bg-rose-700 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  Próximos {d} días
                </button>
              ))}
            </div>
            <button
              onClick={handleExportProjections}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Exportar Proyección CSV</span>
            </button>
          </div>

          {loading && !projData ? (
            <div className="h-64 bg-white rounded-2xl border border-stone-200 animate-pulse" />
          ) : (
            projData && (
              <>
                {/* Projection KPIs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white p-5 rounded-2xl border border-stone-200">
                    <p className="text-xs font-semibold text-stone-500 uppercase">
                      Proyección ({projData.horizon_days} días)
                    </p>
                    <p className="text-2xl font-extrabold text-rose-800 mt-2">
                      {formatCurrency(projData.summary.projected_total_revenue)}
                    </p>
                    <p className="text-xs text-stone-500 mt-1">
                      Promedio diario est.: {formatCurrency(projData.summary.projected_daily_avg)}
                    </p>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-stone-200">
                    <p className="text-xs font-semibold text-stone-500 uppercase">Proyección Mensual (30d)</p>
                    <p className="text-2xl font-extrabold text-stone-900 mt-2">
                      {formatCurrency(projData.summary.projected_30d_estimate)}
                    </p>
                    <p className="text-xs text-stone-500 mt-1">Basado en regresión + estacionalidad</p>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-stone-200">
                    <p className="text-xs font-semibold text-stone-500 uppercase">Crecimiento (14d vs 14d)</p>
                    <p
                      className={`text-2xl font-extrabold mt-2 flex items-center gap-1 ${
                        projData.summary.growth_pct_14d >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {projData.summary.growth_pct_14d >= 0 ? (
                        <ArrowUpRight className="w-6 h-6" />
                      ) : (
                        <ArrowDownRight className="w-6 h-6" />
                      )}
                      {projData.summary.growth_pct_14d}%
                    </p>
                    <p className="text-xs text-stone-500 mt-1">
                      Pendiente: {formatCurrency(projData.summary.daily_trend_slope)} / día
                    </p>
                  </div>
                  <div className="bg-white p-5 rounded-2xl border border-stone-200">
                    <p className="text-xs font-semibold text-stone-500 uppercase">Promedio Histórico Diario</p>
                    <p className="text-2xl font-extrabold text-stone-900 mt-2">
                      {formatCurrency(projData.summary.avg_daily_revenue)}
                    </p>
                    <p className="text-xs text-stone-500 mt-1">Últimos 45 días analizados</p>
                  </div>
                </div>

                {/* Historical vs Projected Chart */}
                <div className="bg-white p-5 rounded-2xl border border-stone-200">
                  <h2 className="text-base font-bold text-stone-900">
                    Histórico (21 días) vs Proyección de Ventas ({projData.horizon_days} días)
                  </h2>
                  <p className="text-xs text-stone-500 mb-4">
                    Modelo estadístico de tendencia lineal ajustado por estacionalidad de días de la semana (viernes-domingo).
                  </p>
                  <div className="h-80">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={projData.chart_series}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f0ece9" />
                        <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
                        <Tooltip formatter={(val) => formatCurrency(val)} />
                        <Legend />
                        <Area
                          type="monotone"
                          dataKey="actual"
                          name="Ventas Reales"
                          stroke="#1A1918"
                          fill="#1A1918"
                          fillOpacity={0.12}
                          strokeWidth={2.5}
                        />
                        <Line
                          type="monotone"
                          dataKey="projected"
                          name="Venta Proyectada"
                          stroke="#D9962B"
                          strokeWidth={3}
                          strokeDasharray="6 4"
                          dot={{ r: 3, fill: '#D9962B' }}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Per-Product Demand Forecast & Reorder */}
                <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
                  <div className="px-5 py-4 border-b border-stone-100 flex items-center gap-2">
                    <PackageCheck className="w-5 h-5 text-rose-700" />
                    <div>
                      <h3 className="text-base font-bold text-stone-900">
                        Demanda Proyectada y Sugerencia de Compra ({projData.horizon_days} días)
                      </h3>
                      <p className="text-xs text-stone-500">
                        Cálculo automático por velocidad de rotación para evitar desabasto
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                        <tr>
                          <th className="text-left px-4 py-3">Producto</th>
                          <th className="text-right px-4 py-3">Stock Actual</th>
                          <th className="text-right px-4 py-3">Prom. Diario</th>
                          <th className="text-right px-4 py-3">Demanda {projData.horizon_days}d</th>
                          <th className="text-right px-4 py-3">Ingreso Est.</th>
                          <th className="text-center px-4 py-3">Cobertura</th>
                          <th className="text-right px-4 py-3">Compra Sugerida</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {projData.product_projections.map((p) => (
                          <tr key={p.id} className="hover:bg-stone-50">
                            <td className="px-4 py-3">
                              <p className="font-bold text-stone-900">{p.name}</p>
                              <p className="text-xs text-stone-400">{p.main_group}</p>
                            </td>
                            <td className="px-4 py-3 text-right font-semibold">
                              {formatNumber(p.current_stock)} {p.unit}
                            </td>
                            <td className="px-4 py-3 text-right text-stone-600">
                              {formatNumber(p.daily_avg_qty)} {p.unit}/día
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-stone-900">
                              {formatNumber(p.projected_qty)} {p.unit}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                              {formatCurrency(p.projected_revenue)}
                            </td>
                            <td className="px-4 py-3 text-center">
                              <span
                                className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold ${
                                  p.days_of_stock <= 5
                                    ? 'bg-rose-100 text-rose-800'
                                    : p.days_of_stock <= 12
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {p.days_of_stock >= 99 ? '+90 días' : `${p.days_of_stock} días`}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right">
                              {p.suggested_reorder > 0 ? (
                                <div>
                                  <span className="font-extrabold text-rose-700">
                                    +{formatNumber(p.suggested_reorder)} {p.unit}
                                  </span>
                                  <p className="text-[11px] text-stone-400">
                                    Est. {formatCurrency(p.estimated_restock_cost)}
                                  </p>
                                </div>
                              ) : (
                                <span className="text-xs text-emerald-600 font-semibold">Stock suficiente</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}
