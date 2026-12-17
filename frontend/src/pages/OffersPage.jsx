import { useState, useEffect } from 'react';
import {
  Tag,
  Plus,
  Edit3,
  Trash2,
  Power,
  Calendar,
  Percent,
  DollarSign,
  Sparkles,
} from 'lucide-react';
import api from '../services/api';
import { formatCurrency, formatDate, formatNumber, todayISO } from '../utils/format';
import Modal from '../components/Modal';

function addDaysISO(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const EMPTY_OFFER = {
  name: '',
  description: '',
  offer_type: 'percentage',
  discount_value: '',
  scope: 'product',
  product_id: '',
  target_group: 'Carne',
  target_category: 'Res',
  min_quantity: '0',
  start_date: todayISO(),
  end_date: addDaysISO(15),
  active: true,
};

export default function OffersPage() {
  const [offers, setOffers] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('todas');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_OFFER);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [oRes, pRes] = await Promise.all([api.get('/offers'), api.get('/products')]);
      setOffers(oRes.data);
      setProducts(pRes.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const categories = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...EMPTY_OFFER,
      product_id: products[0] ? String(products[0].id) : '',
      start_date: todayISO(),
      end_date: addDaysISO(15),
    });
    setError('');
    setModalOpen(true);
  };

  const openEdit = (o) => {
    setEditing(o);
    setForm({
      name: o.name,
      description: o.description || '',
      offer_type: o.offer_type,
      discount_value: String(o.discount_value),
      scope: o.scope,
      product_id: o.product_id ? String(o.product_id) : products[0] ? String(products[0].id) : '',
      target_group: o.target_group || 'Carne',
      target_category: o.target_category || categories[0] || 'Res',
      min_quantity: String(o.min_quantity || 0),
      start_date: o.start_date ? o.start_date.slice(0, 10) : todayISO(),
      end_date: o.end_date ? o.end_date.slice(0, 10) : addDaysISO(15),
      active: o.active,
    });
    setError('');
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editing) {
        await api.put(`/offers/${editing.id}`, form);
      } else {
        await api.post('/offers', form);
      }
      setModalOpen(false);
      loadData();
    } catch (err) {
      setError(err.response?.data?.error || 'Error al guardar la oferta');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (o) => {
    try {
      await api.put(`/offers/${o.id}`, { active: !o.active });
      loadData();
    } catch (err) {
      alert(err.response?.data?.error || 'No se pudo cambiar el estado');
    }
  };

  const handleDelete = async (o) => {
    if (!window.confirm(`¿Eliminar la oferta "${o.name}"?`)) return;
    await api.delete(`/offers/${o.id}`);
    loadData();
  };

  const filteredOffers = offers.filter((o) =>
    statusFilter === 'todas' ? true : o.computed_status === statusFilter
  );

  const countBy = (st) => offers.filter((o) => o.computed_status === st).length;

  const statusPill = (st) => {
    const styles = {
      vigente: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
      programada: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
      vencida: 'bg-stone-200 text-stone-600',
      inactiva: 'bg-amber-50 text-amber-800 border border-amber-200',
    };
    const labels = {
      vigente: 'Vigente',
      programada: 'Programada',
      vencida: 'Vencida',
      inactiva: 'Pausada',
    };
    return (
      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold ${styles[st] || ''}`}>
        {labels[st] || st}
      </span>
    );
  };

  const formatBenefit = (o) => {
    if (o.offer_type === 'percentage') return `${formatNumber(o.discount_value)}% de descuento`;
    if (o.offer_type === 'fixed_price') return `Precio especial ${formatCurrency(o.discount_value)}`;
    return `${formatCurrency(o.discount_value)} menos por unidad`;
  };

  const formatScope = (o) => {
    if (o.scope === 'product') return `Producto: ${o.product_name || '—'}`;
    if (o.scope === 'group') return `Grupo: ${o.target_group}`;
    if (o.scope === 'category') return `Categoría: ${o.target_category}`;
    return 'Toda la tienda';
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Manejo de Ofertas y Promociones</h1>
          <p className="text-sm text-stone-500">
            Crea descuentos por porcentaje, precio especial o monto fijo; se aplican automáticamente en el Punto de Venta.
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold shadow-xs self-start cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Nueva Oferta</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          onClick={() => setStatusFilter('vigente')}
          className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
            statusFilter === 'vigente' ? 'bg-emerald-50/70 border-emerald-400' : 'bg-white border-stone-200'
          }`}
        >
          <p className="text-xs font-bold text-stone-500 uppercase">Vigentes Ahora</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">{countBy('vigente')}</p>
        </button>
        <button
          onClick={() => setStatusFilter('programada')}
          className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
            statusFilter === 'programada' ? 'bg-indigo-50/70 border-indigo-400' : 'bg-white border-stone-200'
          }`}
        >
          <p className="text-xs font-bold text-stone-500 uppercase">Programadas</p>
          <p className="text-2xl font-extrabold text-indigo-700 mt-1">{countBy('programada')}</p>
        </button>
        <button
          onClick={() => setStatusFilter('inactiva')}
          className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
            statusFilter === 'inactiva' ? 'bg-amber-50/70 border-amber-400' : 'bg-white border-stone-200'
          }`}
        >
          <p className="text-xs font-bold text-stone-500 uppercase">Pausadas</p>
          <p className="text-2xl font-extrabold text-amber-700 mt-1">{countBy('inactiva')}</p>
        </button>
        <button
          onClick={() => setStatusFilter('todas')}
          className={`text-left p-4 rounded-2xl border transition cursor-pointer ${
            statusFilter === 'todas' ? 'bg-rose-50 border-rose-400' : 'bg-white border-stone-200'
          }`}
        >
          <p className="text-xs font-bold text-stone-500 uppercase">Total Ofertas</p>
          <p className="text-2xl font-extrabold text-stone-900 mt-1">{offers.length}</p>
        </button>
      </div>

      {/* Offers Grid / Table */}
      <div className="bg-white rounded-2xl border border-stone-200 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
              <tr>
                <th className="text-left px-4 py-3">Oferta</th>
                <th className="text-left px-4 py-3">Alcance</th>
                <th className="text-left px-4 py-3">Beneficio</th>
                <th className="text-right px-4 py-3">Cant. Mínima</th>
                <th className="text-left px-4 py-3">Vigencia</th>
                <th className="text-center px-4 py-3">Estado</th>
                <th className="text-right px-4 py-3">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-stone-400">
                    Cargando ofertas...
                  </td>
                </tr>
              ) : filteredOffers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-stone-400">
                    No hay ofertas en esta vista. Crea una nueva oferta para promocionar tus cortes.
                  </td>
                </tr>
              ) : (
                filteredOffers.map((o) => (
                  <tr key={o.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3">
                      <div className="flex items-start gap-2">
                        <Tag className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold text-stone-900">{o.name}</p>
                          {o.description && <p className="text-xs text-stone-500">{o.description}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-stone-700">{formatScope(o)}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FEF5DA] text-[#87520E] text-xs font-extrabold border border-[#E5A93C]/40">
                        {o.offer_type === 'percentage' ? (
                          <Percent className="w-3 h-3" />
                        ) : (
                          <DollarSign className="w-3 h-3" />
                        )}
                        {formatBenefit(o)}
                      </span>
                      {o.scope === 'product' && o.product_sale_price && (
                        <p className="text-[11px] text-stone-400 mt-0.5">
                          Regular: {formatCurrency(o.product_sale_price)}/{o.product_unit}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-stone-600">
                      {o.min_quantity > 0 ? `${formatNumber(o.min_quantity)} ${o.product_unit || 'uds'}` : 'Sin mínimo'}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-600 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-stone-400" />
                        {formatDate(o.start_date)} — {formatDate(o.end_date)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">{statusPill(o.computed_status)}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => handleToggleActive(o)}
                        title={o.active ? 'Pausar oferta' : 'Activar oferta'}
                        className={`p-1.5 rounded-lg cursor-pointer ${
                          o.active
                            ? 'text-emerald-600 hover:bg-emerald-50'
                            : 'text-stone-400 hover:bg-stone-100 hover:text-stone-700'
                        }`}
                      >
                        <Power className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => openEdit(o)}
                        title="Editar oferta"
                        className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(o)}
                        title="Eliminar"
                        className="p-1.5 rounded-lg text-stone-400 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Offer Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Editar Oferta' : 'Nueva Oferta / Promoción'}
        subtitle="El Punto de Venta aplicará automáticamente el mejor precio entre Oferta y Mayoreo."
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {error && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-semibold">{error}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Nombre de la Oferta *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ej. Fin de Semana Parrillero - Rib Eye"
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Descripción</label>
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Detalles visibles en catálogo o ticket"
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Tipo de Oferta *</label>
              <select
                value={form.offer_type}
                onChange={(e) => setForm({ ...form, offer_type: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="percentage">Porcentaje de descuento (%)</option>
                <option value="fixed_price">Precio especial fijo ($)</option>
                <option value="fixed_discount">Descuento fijo en pesos ($)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                {form.offer_type === 'percentage'
                  ? 'Porcentaje (%) *'
                  : form.offer_type === 'fixed_price'
                  ? 'Precio Especial ($) *'
                  : 'Descuento por Unidad ($) *'}
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={form.offer_type === 'percentage' ? '95' : undefined}
                required
                value={form.discount_value}
                onChange={(e) => setForm({ ...form, discount_value: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Aplica a *</label>
              <select
                value={form.scope}
                onChange={(e) => setForm({ ...form, scope: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="product">Producto específico</option>
                <option value="category">Categoría (Res, Pollo, Cerdo...)</option>
                <option value="group">Grupo (Carne o Extras)</option>
                <option value="all">Toda la tienda</option>
              </select>
            </div>

            {form.scope === 'product' && (
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Producto *</label>
                <select
                  required
                  value={form.product_id}
                  onChange={(e) => setForm({ ...form, product_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
                >
                  <option value="">Selecciona producto...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatCurrency(p.sale_price)}/{p.unit})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {form.scope === 'group' && (
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Grupo *</label>
                <select
                  value={form.target_group}
                  onChange={(e) => setForm({ ...form, target_group: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
                >
                  <option value="Carne">Carne</option>
                  <option value="Productos Extras">Productos Extras</option>
                </select>
              </div>
            )}

            {form.scope === 'category' && (
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Categoría *</label>
                <select
                  value={form.target_category}
                  onChange={(e) => setForm({ ...form, target_category: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Cantidad Mínima (0 = sin mínimo)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.min_quantity}
                onChange={(e) => setForm({ ...form, min_quantity: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Fecha Inicio *</label>
              <input
                type="date"
                required
                value={form.start_date}
                onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Fecha Fin *</label>
              <input
                type="date"
                required
                value={form.end_date}
                onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>

            <div className="sm:col-span-2 flex items-center gap-2 pt-1">
              <input
                id="offer-active-chk"
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              <label htmlFor="offer-active-chk" className="text-sm font-medium text-stone-700">
                Oferta activa (se aplicará automáticamente dentro de las fechas de vigencia)
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-stone-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{saving ? 'Guardando...' : 'Guardar Oferta'}</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
