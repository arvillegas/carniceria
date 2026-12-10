import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  AlertTriangle,
  Edit3,
  ArrowUpDown,
  Package,
  History,
  Trash2,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useVoiceAgent } from '../context/VoiceAgentContext';
import { formatCurrency, formatNumber, formatDateTime } from '../utils/format';
import Modal from '../components/Modal';

const EMPTY_PRODUCT = {
  sku: '',
  name: '',
  main_group: 'Carne',
  category: 'Res',
  unit: 'kg',
  cost_price: '',
  sale_price: '',
  stock: '',
  min_stock: '10',
  supplier_id: '',
};

export default function ProductsInventoryPage() {
  const { refreshAlerts } = useAuth();
  const { registerInventoryBridge } = useVoiceAgent();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState('catalog'); // 'catalog' | 'movements'
  const [products, setProducts] = useState([]);
  const [highlightedId, setHighlightedId] = useState(null);
  const productsRef = useRef([]);
  productsRef.current = products;
  const [suppliers, setSuppliers] = useState([]);
  const [movements, setMovements] = useState([]);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('Todos');
  const [onlyLowStock, setOnlyLowStock] = useState(searchParams.get('low_stock') === 'true');
  const [loading, setLoading] = useState(true);

  // Modals
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [form, setForm] = useState(EMPTY_PRODUCT);

  const [adjustModalProduct, setAdjustModalProduct] = useState(null);
  const [adjustForm, setAdjustForm] = useState({ movement_type: 'entrada', quantity: '', notes: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const fetchProducts = async () => {
    setLoading(true);
    try {
      const params = {
        main_group: groupFilter !== 'Todos' ? groupFilter : undefined,
        low_stock: onlyLowStock ? 'true' : undefined,
        search: search || undefined,
      };
      const [pRes, sRes] = await Promise.all([api.get('/products', { params }), api.get('/suppliers')]);
      setProducts(pRes.data);
      setSuppliers(sRes.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const fetchMovements = async () => {
    try {
      const { data } = await api.get('/products/movements');
      setMovements(data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchProducts();
  }, [groupFilter, onlyLowStock]);

  useEffect(() => {
    if (activeTab === 'movements') fetchMovements();
  }, [activeTab]);

  useEffect(() => {
    if (searchParams.get('low_stock') === 'true') {
      setOnlyLowStock(true);
    }
  }, [searchParams]);

  useEffect(() => {
    return registerInventoryBridge({
      getProducts: () => productsRef.current,
      reload: () => fetchProducts(),
      highlightProduct: (productId) => {
        setActiveTab('catalog');
        setHighlightedId(productId);
        setTimeout(() => {
          const el = document.getElementById(`inv-row-${productId}`);
          if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 120);
      },
      showLowStockOnly: () => {
        setActiveTab('catalog');
        setOnlyLowStock(true);
      },
      clearFilter: () => {
        setHighlightedId(null);
        setOnlyLowStock(false);
        setSearchParams({});
      },
    });
  }, [registerInventoryBridge]);

  const lowStockCount = products.filter((p) => p.is_low_stock).length;

  const openCreateModal = () => {
    setEditingProduct(null);
    setForm(EMPTY_PRODUCT);
    setError('');
    setProductModalOpen(true);
  };

  const openEditModal = (p) => {
    setEditingProduct(p);
    setForm({
      sku: p.sku,
      name: p.name,
      main_group: p.main_group,
      category: p.category,
      unit: p.unit,
      cost_price: p.cost_price,
      sale_price: p.sale_price,
      stock: p.stock,
      min_stock: p.min_stock,
      supplier_id: p.supplier_id || '',
    });
    setError('');
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editingProduct) {
        await api.put(`/products/${editingProduct.id}`, form);
      } else {
        await api.post('/products', form);
      }
      setProductModalOpen(false);
      await Promise.all([fetchProducts(), refreshAlerts()]);
    } catch (err) {
      setError(err.response?.data?.error || 'Error al guardar producto');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (p) => {
    if (!window.confirm(`¿Desactivar el producto "${p.name}"?`)) return;
    try {
      await api.delete(`/products/${p.id}`);
      await Promise.all([fetchProducts(), refreshAlerts()]);
    } catch (err) {
      alert(err.response?.data?.error || 'No se pudo desactivar');
    }
  };

  const handleAdjustStock = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post(`/products/${adjustModalProduct.id}/adjust-stock`, adjustForm);
      setAdjustModalProduct(null);
      setAdjustForm({ movement_type: 'entrada', quantity: '', notes: '' });
      await Promise.all([fetchProducts(), refreshAlerts()]);
      if (activeTab === 'movements') fetchMovements();
    } catch (err) {
      setError(err.response?.data?.error || 'Error al ajustar stock');
    } finally {
      setSaving(false);
    }
  };

  const toggleLowStockFilter = () => {
    const next = !onlyLowStock;
    setOnlyLowStock(next);
    if (!next) setSearchParams({});
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Productos e Inventario</h1>
          <p className="text-sm text-stone-500">
            Catálogo de Carne y Productos Extras, control de existencias y alertas de falta de stock.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-white p-1 rounded-xl border border-stone-200">
            <button
              onClick={() => setActiveTab('catalog')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold cursor-pointer ${
                activeTab === 'catalog' ? 'bg-stone-900 text-white' : 'text-stone-600'
              }`}
            >
              <Package className="w-4 h-4" />
              <span>Catálogo</span>
            </button>
            <button
              onClick={() => setActiveTab('movements')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold cursor-pointer ${
                activeTab === 'movements' ? 'bg-stone-900 text-white' : 'text-stone-600'
              }`}
            >
              <History className="w-4 h-4" />
              <span>Movimientos</span>
            </button>
          </div>
          <button
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo Producto</span>
          </button>
        </div>
      </div>

      {activeTab === 'catalog' ? (
        <>
          {/* Filter Bar */}
          <div className="bg-white p-4 rounded-2xl border border-stone-200 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <div className="flex flex-col sm:flex-row gap-2 flex-1">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && fetchProducts()}
                  placeholder="Buscar por nombre, SKU o categoría..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-stone-200 text-sm outline-none focus:border-rose-600"
                />
              </div>
              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white outline-none"
              >
                <option value="Todos">Todos los grupos</option>
                <option value="Carne">Carne</option>
                <option value="Productos Extras">Productos Extras</option>
              </select>
              <button
                onClick={fetchProducts}
                className="px-4 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-semibold cursor-pointer"
              >
                Filtrar
              </button>
            </div>

            <button
              onClick={toggleLowStockFilter}
              className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold border transition cursor-pointer ${
                onlyLowStock
                  ? 'bg-amber-600 border-amber-600 text-white'
                  : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
              <span>Solo Falta de Stock {lowStockCount > 0 ? `(${lowStockCount})` : ''}</span>
            </button>
          </div>

          {/* Table */}
          <div className="bg-white rounded-2xl border border-stone-200 shadow-2xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                  <tr>
                    <th className="text-left px-4 py-3">SKU / Producto</th>
                    <th className="text-left px-4 py-3">Grupo / Categoría</th>
                    <th className="text-right px-4 py-3">Costo</th>
                    <th className="text-right px-4 py-3">Precio Venta</th>
                    <th className="text-right px-4 py-3">Stock Actual</th>
                    <th className="text-right px-4 py-3">Stock Mín.</th>
                    <th className="text-left px-4 py-3">Proveedor</th>
                    <th className="text-right px-4 py-3">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-stone-400">
                        Cargando productos...
                      </td>
                    </tr>
                  ) : products.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-stone-400">
                        No hay productos que coincidan con el filtro.
                      </td>
                    </tr>
                  ) : (
                    products.map((p) => (
                      <tr
                        id={`inv-row-${p.id}`}
                        key={p.id}
                        className={
                          highlightedId === p.id
                            ? 'bg-[#FEF5DA] ring-2 ring-inset ring-[#E5A93C] transition'
                            : p.is_low_stock
                            ? 'bg-amber-50/40 hover:bg-amber-50'
                            : 'hover:bg-stone-50'
                        }
                      >
                        <td className="px-4 py-3">
                          <p className="font-bold text-stone-900">{p.name}</p>
                          <p className="text-xs text-stone-400">{p.sku}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${
                              p.main_group === 'Carne'
                                ? 'bg-rose-50 text-rose-800'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {p.main_group}
                          </span>
                          <p className="text-xs text-stone-500 mt-0.5">{p.category}</p>
                        </td>
                        <td className="px-4 py-3 text-right text-stone-600">{formatCurrency(p.cost_price)}</td>
                        <td className="px-4 py-3 text-right font-bold text-stone-900">
                          {formatCurrency(p.sale_price)}
                          <span className="text-xs font-normal text-stone-400">/{p.unit}</span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-extrabold ${
                              p.is_low_stock ? 'bg-rose-100 text-rose-800' : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {p.is_low_stock && <AlertTriangle className="w-3 h-3" />}
                            {formatNumber(p.stock)} {p.unit}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-stone-500">
                          {formatNumber(p.min_stock)} {p.unit}
                        </td>
                        <td className="px-4 py-3 text-stone-600 text-xs">{p.supplier_name || '—'}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                          <button
                            onClick={() => {
                              setAdjustModalProduct(p);
                              setAdjustForm({ movement_type: 'entrada', quantity: '', notes: '' });
                              setError('');
                            }}
                            title="Ajustar inventario"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-rose-100 hover:text-rose-800 text-xs font-semibold text-stone-700 cursor-pointer"
                          >
                            <ArrowUpDown className="w-3.5 h-3.5" />
                            <span>Stock</span>
                          </button>
                          <button
                            onClick={() => openEditModal(p)}
                            title="Editar producto"
                            className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteProduct(p)}
                            title="Desactivar"
                            className="p-1.5 rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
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
        </>
      ) : (
        /* Movements Tab */
        <div className="bg-white rounded-2xl border border-stone-200 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Fecha</th>
                  <th className="text-left px-4 py-3">Producto</th>
                  <th className="text-center px-4 py-3">Tipo</th>
                  <th className="text-right px-4 py-3">Cantidad</th>
                  <th className="text-right px-4 py-3">Anterior → Nuevo</th>
                  <th className="text-left px-4 py-3">Notas / Referencia</th>
                  <th className="text-left px-4 py-3">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {movements.map((m) => (
                  <tr key={m.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3 text-xs text-stone-600">{formatDateTime(m.created_at)}</td>
                    <td className="px-4 py-3 font-semibold text-stone-900">{m.product_name}</td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold uppercase ${
                          m.movement_type === 'entrada' || m.movement_type === 'devolucion'
                            ? 'bg-emerald-50 text-emerald-700'
                            : m.movement_type === 'salida' || m.movement_type === 'merma'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-indigo-50 text-indigo-700'
                        }`}
                      >
                        {m.movement_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-bold">
                      {formatNumber(m.quantity)} {m.unit}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-stone-600">
                      {formatNumber(m.previous_stock)} → <strong>{formatNumber(m.new_stock)}</strong> {m.unit}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-600">{m.notes}</td>
                    <td className="px-4 py-3 text-xs text-stone-500">{m.user_name || 'Sistema'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create/Edit Product Modal */}
      <Modal
        open={productModalOpen}
        onClose={() => setProductModalOpen(false)}
        title={editingProduct ? 'Editar Producto' : 'Nuevo Producto'}
        size="md"
      >
        <form onSubmit={handleSaveProduct} className="space-y-4">
          {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-800 text-xs font-semibold">{error}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Código SKU *</label>
              <input
                required
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                placeholder="CAR-RES-009"
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Grupo Principal *</label>
              <select
                value={form.main_group}
                onChange={(e) => setForm({ ...form, main_group: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="Carne">Carne</option>
                <option value="Productos Extras">Productos Extras</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Nombre del Producto *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Ej. New York Steak Choice"
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Categoría</label>
              <input
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                placeholder="Res, Cerdo, Pollo, Salsas..."
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Unidad de Medida</label>
              <select
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="kg">Kilogramo (kg)</option>
                <option value="pza">Pieza (pza)</option>
                <option value="paquete">Paquete</option>
                <option value="bolsa">Bolsa</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Precio Costo ($)</label>
              <input
                type="number"
                step="0.01"
                required
                value={form.cost_price}
                onChange={(e) => setForm({ ...form, cost_price: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Precio Venta ($)</label>
              <input
                type="number"
                step="0.01"
                required
                value={form.sale_price}
                onChange={(e) => setForm({ ...form, sale_price: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            {!editingProduct && (
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Stock Inicial</label>
                <input
                  type="number"
                  step="0.01"
                  value={form.stock}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Stock Mínimo (Alerta)</label>
              <input
                type="number"
                step="0.01"
                required
                value={form.min_stock}
                onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Proveedor Principal</label>
              <select
                value={form.supplier_id}
                onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="">Sin proveedor asignado</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-stone-100">
            <button
              type="button"
              onClick={() => setProductModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold cursor-pointer"
            >
              {saving ? 'Guardando...' : 'Guardar Producto'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Stock Adjustment Modal */}
      <Modal
        open={!!adjustModalProduct}
        onClose={() => setAdjustModalProduct(null)}
        title={`Ajustar Stock · ${adjustModalProduct?.name || ''}`}
        subtitle={`Existencia actual: ${formatNumber(adjustModalProduct?.stock)} ${adjustModalProduct?.unit || ''}`}
        size="sm"
      >
        <form onSubmit={handleAdjustStock} className="space-y-4">
          {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-800 text-xs font-semibold">{error}</div>}
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Tipo de Movimiento</label>
            <select
              value={adjustForm.movement_type}
              onChange={(e) => setAdjustForm({ ...adjustForm, movement_type: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
            >
              <option value="entrada">Entrada (+ Sumar stock)</option>
              <option value="salida">Salida (- Restar stock)</option>
              <option value="merma">Merma (- Desperdicio / Corte)</option>
              <option value="ajuste">Ajuste Físico (Fijar stock exacto)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Cantidad ({adjustModalProduct?.unit})
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={adjustForm.quantity}
              onChange={(e) => setAdjustForm({ ...adjustForm, quantity: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Motivo / Notas</label>
            <input
              value={adjustForm.notes}
              onChange={(e) => setAdjustForm({ ...adjustForm, notes: e.target.value })}
              placeholder="Ej. Reabastecimiento cámara fría"
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAdjustModalProduct(null)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold cursor-pointer"
            >
              {saving ? 'Aplicando...' : 'Aplicar Movimiento'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
