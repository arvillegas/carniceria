import { useState, useEffect, useRef } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Plus,
  Search,
  AlertTriangle,
  Edit3,
  ArrowUpDown,
  Package,
  History,
  Trash2,
  Tag,
  Play,
  CheckSquare,
  ClipboardList,
  Printer,
  CreditCard,
  Clock,
  XCircle,
  Lock,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useVoiceAgent } from '../context/VoiceAgentContext';
import { formatCurrency, formatNumber, formatDateTime } from '../utils/format';
import { getDisplayOfferForProduct, formatOfferBadge } from '../utils/pricing';
import Modal from '../components/Modal';

const EMPTY_PRODUCT = {
  sku: '',
  name: '',
  main_group: 'Carne',
  category: 'Res',
  unit: 'kg',
  cost_price: '',
  sale_price: '',
  wholesale_cost: '',
  wholesale_price: '',
  wholesale_min_qty: '5',
  stock: '',
  min_stock: '10',
  supplier_id: '',
};

function formatDuration(startStr, endStr) {
  if (!startStr || !endStr) return '—';
  const secs = Math.max(0, Math.round((new Date(endStr) - new Date(startStr)) / 1000));
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  if (mins === 0) return `${rem} seg`;
  return `${mins} min ${rem} seg`;
}

export default function ProductsInventoryPage() {
  const { refreshAlerts } = useAuth();
  const { registerInventoryBridge } = useVoiceAgent();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState('catalog'); // 'catalog' | 'movements' | 'sessions'
  const [products, setProducts] = useState([]);
  const [activeOffers, setActiveOffers] = useState([]);
  const [highlightedId, setHighlightedId] = useState(null);
  const productsRef = useRef([]);
  productsRef.current = products;
  const [suppliers, setSuppliers] = useState([]);
  const [movements, setMovements] = useState([]);
  const [sessionsHistory, setSessionsHistory] = useState([]);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('Todos');
  const [onlyLowStock, setOnlyLowStock] = useState(searchParams.get('low_stock') === 'true');
  const [loading, setLoading] = useState(true);

  // Active Inventory Update Session state
  const [activeSession, setActiveSession] = useState(null);
  const [activeSessionItems, setActiveSessionItems] = useState([]);
  const [startSessionModalOpen, setStartSessionModalOpen] = useState(false);
  const [startSessionForm, setStartSessionForm] = useState({ supplier_id: '', notes: '' });
  const [finishSessionModalOpen, setFinishSessionModalOpen] = useState(false);
  const [finishSessionForm, setFinishSessionForm] = useState({ supplier_id: '', invoice_number: '', notes: '' });
  const [summaryData, setSummaryData] = useState(null); // { session, items, payables }

  // Product & Stock Modals
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [form, setForm] = useState(EMPTY_PRODUCT);

  const [adjustModalProduct, setAdjustModalProduct] = useState(null);
  const [adjustForm, setAdjustForm] = useState({
    movement_type: 'entrada',
    quantity: '',
    notes: '',
    cost_price: '',
    sale_price: '',
    wholesale_cost: '',
    wholesale_price: '',
    wholesale_min_qty: '5',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const fetchActiveSession = async () => {
    try {
      const { data } = await api.get('/inventory-sessions/active');
      setActiveSession(data.session || null);
      setActiveSessionItems(data.items || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchSessionsHistory = async () => {
    try {
      const { data } = await api.get('/inventory-sessions');
      setSessionsHistory(data);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchProducts = async () => {
    setLoading(true);
    try {
      const params = {
        main_group: groupFilter !== 'Todos' ? groupFilter : undefined,
        low_stock: onlyLowStock ? 'true' : undefined,
        search: search || undefined,
      };
      const [pRes, sRes, oRes] = await Promise.all([
        api.get('/products', { params }),
        api.get('/suppliers'),
        api.get('/offers/active'),
      ]);
      setProducts(pRes.data);
      setSuppliers(sRes.data);
      setActiveOffers(oRes.data);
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
    fetchActiveSession();
  }, [groupFilter, onlyLowStock]);

  useEffect(() => {
    if (activeTab === 'movements') fetchMovements();
    if (activeTab === 'sessions') fetchSessionsHistory();
  }, [activeTab]);

  useEffect(() => {
    if (searchParams.get('low_stock') === 'true') {
      setOnlyLowStock(true);
    }
  }, [searchParams]);

  useEffect(() => {
    return registerInventoryBridge({
      getProducts: () => productsRef.current,
      reload: async () => {
        await Promise.all([fetchProducts(), fetchActiveSession()]);
      },
      reloadSession: () => fetchActiveSession(),
      showSessionSummary: (data) => {
        setSummaryData(data);
        fetchActiveSession();
        fetchSessionsHistory();
      },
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

  // --- Inventory Session Actions ---
  const handleStartSession = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/inventory-sessions/start', {
        supplier_id: startSessionForm.supplier_id || null,
        notes: startSessionForm.notes,
      });
      setActiveSession(data.session);
      setActiveSessionItems(data.items || []);
      setStartSessionModalOpen(false);
      setStartSessionForm({ supplier_id: '', notes: '' });
    } catch (err) {
      alert(err.response?.data?.error || 'Error al iniciar actualización de inventario');
    } finally {
      setSaving(false);
    }
  };

  const openFinishModal = () => {
    setFinishSessionForm({
      supplier_id: activeSession?.supplier_id ? String(activeSession.supplier_id) : '',
      invoice_number: '',
      notes: '',
    });
    setFinishSessionModalOpen(true);
  };

  const handleFinishSession = async (e) => {
    e.preventDefault();
    if (!activeSession) return;
    setSaving(true);
    try {
      const { data } = await api.post(`/inventory-sessions/${activeSession.id}/finish`, {
        supplier_id: finishSessionForm.supplier_id || null,
        invoice_number: finishSessionForm.invoice_number,
        notes: finishSessionForm.notes,
      });
      setFinishSessionModalOpen(false);
      setActiveSession(null);
      setActiveSessionItems([]);
      setSummaryData(data);
      fetchSessionsHistory();
    } catch (err) {
      alert(err.response?.data?.error || 'Error al finalizar la sesión');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelSession = async () => {
    if (!activeSession) return;
    if (
      !window.confirm(
        `¿Cerrar la sesión ${activeSession.folio} sin generar cuenta pendiente de pago? (El stock ya ajustado se mantendrá).`
      )
    ) {
      return;
    }
    try {
      await api.post(`/inventory-sessions/${activeSession.id}/cancel`);
      setActiveSession(null);
      setActiveSessionItems([]);
      fetchSessionsHistory();
    } catch (err) {
      alert(err.response?.data?.error || 'Error al cancelar sesión');
    }
  };

  const handleOpenPastSummary = async (sessionId) => {
    try {
      const { data } = await api.get(`/inventory-sessions/${sessionId}`);
      setSummaryData(data);
    } catch (err) {
      alert(err.response?.data?.error || 'No se pudo cargar el resumen');
    }
  };

  // --- Product & Stock Actions ---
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
      wholesale_cost: p.wholesale_cost ?? '',
      wholesale_price: p.wholesale_price ?? '',
      wholesale_min_qty: p.wholesale_min_qty ?? '5',
      stock: p.stock,
      min_stock: p.min_stock,
      supplier_id: p.supplier_id || '',
    });
    setError('');
    setProductModalOpen(true);
  };

  const openAdjustModal = (p) => {
    setAdjustModalProduct(p);
    setAdjustForm({
      movement_type: 'entrada',
      quantity: '',
      notes: '',
      cost_price: String(p.cost_price ?? ''),
      sale_price: String(p.sale_price ?? ''),
      wholesale_cost: p.wholesale_cost !== null && p.wholesale_cost !== undefined ? String(p.wholesale_cost) : '',
      wholesale_price: p.wholesale_price !== null && p.wholesale_price !== undefined ? String(p.wholesale_price) : '',
      wholesale_min_qty: String(p.wholesale_min_qty ?? 5),
    });
    setError('');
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
      await api.post(`/products/${adjustModalProduct.id}/adjust-stock`, {
        ...adjustForm,
        session_id: activeSession ? activeSession.id : null,
      });
      setAdjustModalProduct(null);
      await Promise.all([fetchProducts(), fetchActiveSession(), refreshAlerts()]);
      if (activeTab === 'movements') fetchMovements();
    } catch (err) {
      setError(err.response?.data?.error || 'Error al actualizar stock y precios');
    } finally {
      setSaving(false);
    }
  };

  const toggleLowStockFilter = () => {
    const next = !onlyLowStock;
    setOnlyLowStock(next);
    if (!next) setSearchParams({});
  };

  const calcMargin = (cost, sale) => {
    const c = Number(cost || 0);
    const s = Number(sale || 0);
    if (s <= 0) return null;
    return (((s - c) / s) * 100).toFixed(1);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Productos e Inventario</h1>
          <p className="text-sm text-stone-500">
            Catálogo de Carne y Extras, costos/precios de menudeo y mayoreo, recepción con cuenta por pagar y alertas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-white p-1 rounded-xl border border-stone-200">
            <button
              onClick={() => setActiveTab('catalog')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                activeTab === 'catalog' ? 'bg-stone-900 text-white' : 'text-stone-600'
              }`}
            >
              <Package className="w-4 h-4" />
              <span>Catálogo</span>
            </button>
            <button
              onClick={() => setActiveTab('sessions')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                activeTab === 'sessions' ? 'bg-stone-900 text-white' : 'text-stone-600'
              }`}
            >
              <ClipboardList className="w-4 h-4" />
              <span>Recepciones</span>
            </button>
            <button
              onClick={() => setActiveTab('movements')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold cursor-pointer ${
                activeTab === 'movements' ? 'bg-stone-900 text-white' : 'text-stone-600'
              }`}
            >
              <History className="w-4 h-4" />
              <span>Movimientos</span>
            </button>
          </div>

          {!activeSession && (
            <button
              onClick={() => setStartSessionModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#F5C84C] via-[#E5A93C] to-[#C8841E] hover:from-[#FDE073] hover:to-[#E5A93C] text-[#080808] text-xs sm:text-sm font-black shadow-sm cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Iniciar Actualización</span>
            </button>
          )}

          <button
            onClick={() => navigate('/ofertas')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-[#F5C84C] text-xs sm:text-sm font-semibold cursor-pointer"
          >
            <Tag className="w-4 h-4" />
            <span>Ofertas ({activeOffers.length})</span>
          </button>

          <button
            onClick={openCreateModal}
            disabled={!activeSession}
            title={
              activeSession
                ? 'Crear nuevo producto'
                : 'Inicia el proceso de actualización de inventario para habilitar la edición'
            }
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold shadow-xs transition ${
              activeSession
                ? 'bg-rose-700 hover:bg-rose-800 text-white cursor-pointer'
                : 'bg-stone-200 text-stone-400 cursor-not-allowed'
            }`}
          >
            {activeSession ? <Plus className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>Nuevo Producto</span>
          </button>
        </div>
      </div>

      {/* LOCKED NOTICE BANNER WHEN NO INVENTORY UPDATE SESSION IS ACTIVE */}
      {!activeSession && activeTab === 'catalog' && (
        <div className="bg-stone-900 text-stone-100 rounded-2xl border border-stone-700 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 rounded-xl bg-white/10 text-[#F5C84C] shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-bold text-white">Edición de inventario en modo solo lectura</p>
              <p className="text-xs text-stone-300 mt-0.5">
                Inicia el proceso de actualización (o di <strong className="text-[#FDE073]">«Suprema iniciar inventario»</strong>) para habilitar cambios de stock, precios y productos.
              </p>
            </div>
          </div>
          <button
            onClick={() => setStartSessionModalOpen(true)}
            className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#F5C84C] to-[#C8841E] hover:from-[#FDE073] hover:to-[#E5A93C] text-[#080808] text-xs font-black cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Iniciar Actualización</span>
          </button>
        </div>
      )}

      {/* LIVE ACTIVE INVENTORY UPDATE SESSION BANNER */}
      {activeSession && (
        <div className="bg-[#0A0A0A] text-white rounded-2xl border-2 border-[#E5A93C] p-4 sm:p-5 shadow-xl space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#E5A93C] text-[#080808] text-xs font-black uppercase">
                  <Clock className="w-3.5 h-3.5" />
                  Actualización Activa · {activeSession.folio}
                </span>
                <span className="text-xs text-stone-300">
                  Inicio: <strong>{formatDateTime(activeSession.started_at)}</strong>
                </span>
                {activeSession.supplier_name && (
                  <span className="text-xs text-[#FDE073] font-semibold">
                    · Proveedor: {activeSession.supplier_name}
                  </span>
                )}
              </div>
              <p className="text-xs text-stone-400">
                Cada entrada de inventario que registres (con clic en la fila o con Suprema Voz) se acumulará aquí para generar tu resumen y cuenta pendiente de pago al finalizar.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="bg-white/8 border border-stone-700 rounded-xl px-3.5 py-2 text-right">
                <span className="block text-[10px] uppercase text-stone-400 font-bold">
                  {activeSession.total_items} registro(s) · {formatNumber(activeSession.total_quantity)} uds
                </span>
                <span className="text-lg font-black text-[#FDE073]">
                  {formatCurrency(activeSession.total_cost)}
                </span>
              </div>

              <button
                onClick={openFinishModal}
                className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-gradient-to-r from-[#F5C84C] via-[#E5A93C] to-[#C8841E] hover:from-[#FDE073] hover:to-[#E5A93C] text-[#080808] text-xs sm:text-sm font-black shadow-md cursor-pointer"
              >
                <CheckSquare className="w-4 h-4 stroke-[2.5]" />
                <span>Finalizar y Generar Cuenta por Pagar</span>
              </button>

              <button
                onClick={handleCancelSession}
                title="Cancelar sesión sin generar cuenta"
                className="p-2.5 rounded-xl bg-white/10 hover:bg-red-500/20 text-stone-300 hover:text-red-300 transition cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </div>
          </div>

          {activeSessionItems.length > 0 && (
            <div className="pt-2 border-t border-stone-800 flex flex-wrap gap-2">
              {activeSessionItems.map((it) => (
                <span
                  key={it.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/8 border border-stone-700 text-xs text-stone-200"
                >
                  <strong className="text-[#F5C84C]">+{formatNumber(it.quantity)} {it.unit}</strong>
                  <span>{it.product_name}</span>
                  <span className="text-stone-400">({formatCurrency(it.subtotal)})</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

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
            <div className="px-4 py-2 bg-stone-50/70 border-b border-stone-100 text-xs text-stone-500 flex items-center justify-between">
              <span>
                {activeSession
                  ? 'Edición habilitada: haz clic en cualquier parte de un producto para actualizar su stock y precios.'
                  : 'Modo consulta: inicia el proceso de actualización de inventario para habilitar la edición.'}
              </span>
              <span className="font-semibold text-stone-700">{products.length} producto(s)</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                  <tr>
                    <th className="text-left px-4 py-3">SKU / Producto</th>
                    <th className="text-left px-4 py-3">Grupo / Categoría</th>
                    <th className="text-right px-4 py-3">Costo / Mayoreo</th>
                    <th className="text-right px-4 py-3">Venta Menudeo</th>
                    <th className="text-right px-4 py-3">Venta Mayoreo</th>
                    <th className="text-right px-4 py-3">Stock Actual</th>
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
                    products.map((p) => {
                      const activeOffer = getDisplayOfferForProduct(p, activeOffers);
                      const isEditable = Boolean(activeSession);
                      return (
                        <tr
                          id={`inv-row-${p.id}`}
                          key={p.id}
                          onClick={() => {
                            if (isEditable) openAdjustModal(p);
                          }}
                          title={
                            isEditable
                              ? 'Clic para actualizar stock y precios'
                              : 'Inicia la actualización de inventario para editar'
                          }
                          className={`transition ${isEditable ? 'cursor-pointer' : 'cursor-default'} ${
                            highlightedId === p.id
                              ? 'bg-[#FEF5DA] ring-2 ring-inset ring-[#E5A93C]'
                              : p.is_low_stock
                              ? isEditable
                                ? 'bg-amber-50/40 hover:bg-[#FEF5DA]/75'
                                : 'bg-amber-50/40'
                              : isEditable
                              ? 'hover:bg-[#FEF8E7]'
                              : ''
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-bold text-stone-900">{p.name}</p>
                              {activeOffer && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                                  <Tag className="w-2.5 h-2.5" />
                                  {formatOfferBadge(activeOffer)}
                                </span>
                              )}
                            </div>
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
                          <td className="px-4 py-3 text-right">
                            <p className="text-stone-700 font-semibold">{formatCurrency(p.cost_price)}</p>
                            {p.wholesale_cost !== null && (
                              <p className="text-[11px] text-stone-400">
                                May: {formatCurrency(p.wholesale_cost)}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <p className="font-bold text-stone-900">
                              {formatCurrency(p.sale_price)}
                              <span className="text-xs font-normal text-stone-400">/{p.unit}</span>
                            </p>
                            {activeOffer && (
                              <p className="text-[11px] font-bold text-emerald-700">
                                Oferta: {formatCurrency(activeOffer.preview_price)}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {p.wholesale_price ? (
                              <>
                                <p className="font-bold text-rose-800">
                                  {formatCurrency(p.wholesale_price)}
                                  <span className="text-xs font-normal text-stone-400">/{p.unit}</span>
                                </p>
                                <p className="text-[11px] text-stone-400">
                                  Desde {formatNumber(p.wholesale_min_qty)} {p.unit}
                                </p>
                              </>
                            ) : (
                              <span className="text-xs text-stone-400">—</span>
                            )}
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
                            <p className="text-[11px] text-stone-400 mt-0.5">
                              Mín: {formatNumber(p.min_stock)} {p.unit}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-stone-600 text-xs">{p.supplier_name || '—'}</td>
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5" onClick={(e) => e.stopPropagation()}>
                            <button
                              disabled={!isEditable}
                              onClick={() => isEditable && openAdjustModal(p)}
                              title={
                                isEditable
                                  ? 'Actualizar stock y precios'
                                  : 'Inicia la actualización de inventario para editar'
                              }
                              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold shadow-2xs transition ${
                                isEditable
                                  ? 'bg-[#0A0A0A] hover:bg-[#242320] text-[#F5C84C] cursor-pointer'
                                  : 'bg-stone-100 text-stone-400 cursor-not-allowed'
                              }`}
                            >
                              {isEditable ? <ArrowUpDown className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                              <span>Stock / Precios</span>
                            </button>
                            <button
                              disabled={!isEditable}
                              onClick={() => isEditable && openEditModal(p)}
                              title={isEditable ? 'Editar producto' : 'Bloqueado hasta iniciar actualización'}
                              className={`p-2 rounded-xl transition ${
                                isEditable
                                  ? 'text-stone-500 hover:bg-stone-200/70 hover:text-stone-900 cursor-pointer'
                                  : 'text-stone-300 cursor-not-allowed'
                              }`}
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              disabled={!isEditable}
                              onClick={() => isEditable && handleDeleteProduct(p)}
                              title={isEditable ? 'Desactivar' : 'Bloqueado hasta iniciar actualización'}
                              className={`p-2 rounded-xl transition ${
                                isEditable
                                  ? 'text-stone-400 hover:bg-red-50 hover:text-red-600 cursor-pointer'
                                  : 'text-stone-300 cursor-not-allowed'
                              }`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : activeTab === 'sessions' ? (
        /* Inventory Sessions / Receptions History Tab */
        <div className="bg-white rounded-2xl border border-stone-200 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Folio</th>
                  <th className="text-left px-4 py-3">Inicio → Fin</th>
                  <th className="text-left px-4 py-3">Responsable</th>
                  <th className="text-right px-4 py-3">Registros / Cant.</th>
                  <th className="text-right px-4 py-3">Costo Total</th>
                  <th className="text-left px-4 py-3">Cuenta(s) Pendiente(s)</th>
                  <th className="text-center px-4 py-3">Estado</th>
                  <th className="text-right px-4 py-3">Resumen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {sessionsHistory.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-stone-400">
                      Aún no hay sesiones de actualización registradas. Usa «Iniciar Actualización» para empezar una.
                    </td>
                  </tr>
                ) : (
                  sessionsHistory.map((s) => (
                    <tr key={s.id} className="hover:bg-stone-50">
                      <td className="px-4 py-3 font-bold text-stone-900">{s.folio}</td>
                      <td className="px-4 py-3 text-xs text-stone-600">
                        <div>Inicio: {formatDateTime(s.started_at)}</div>
                        <div className="text-stone-400">
                          Fin: {s.ended_at ? `${formatDateTime(s.ended_at)} (${formatDuration(s.started_at, s.ended_at)})` : 'En curso'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-stone-700">{s.user_name || 'Sistema'}</td>
                      <td className="px-4 py-3 text-right text-xs">
                        <strong>{s.total_items}</strong> movs · {formatNumber(s.total_quantity)} uds
                      </td>
                      <td className="px-4 py-3 text-right font-extrabold text-stone-900">
                        {formatCurrency(s.total_cost)}
                      </td>
                      <td className="px-4 py-3 text-xs font-bold text-rose-800">
                        {s.payable_folios || '—'}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${
                            s.status === 'cerrada'
                              ? 'bg-emerald-50 text-emerald-700'
                              : s.status === 'abierta'
                              ? 'bg-[#FEF5DA] text-[#87520E]'
                              : 'bg-stone-200 text-stone-600'
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleOpenPastSummary(s.id)}
                          className="px-3 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-[#F5C84C] text-xs font-bold cursor-pointer"
                        >
                          Ver Resumen
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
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
                  <th className="text-left px-4 py-3">Notas / Cambios de Precio</th>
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

      {/* Start Inventory Update Session Modal */}
      <Modal
        open={startSessionModalOpen}
        onClose={() => setStartSessionModalOpen(false)}
        title="Iniciar Proceso de Actualización de Inventario"
        subtitle="Se registrará la hora de inicio. Todas las entradas que agregues se acumularán para generar el resumen y cuenta por pagar al finalizar."
        size="sm"
      >
        <form onSubmit={handleStartSession} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Proveedor (Opcional — si se omite se agrupa por proveedor de cada producto)
            </label>
            <select
              value={startSessionForm.supplier_id}
              onChange={(e) => setStartSessionForm({ ...startSessionForm, supplier_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
            >
              <option value="">Automático (según cada producto)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Notas de Recepción</label>
            <input
              value={startSessionForm.notes}
              onChange={(e) => setStartSessionForm({ ...startSessionForm, notes: e.target.value })}
              placeholder="Ej. Recepción matutina cámara fría"
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStartSessionModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#0A0A0A] text-[#F5C84C] text-sm font-black cursor-pointer"
            >
              {saving ? 'Iniciando...' : 'Iniciar Ahora'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Finish Inventory Session Modal */}
      <Modal
        open={finishSessionModalOpen}
        onClose={() => setFinishSessionModalOpen(false)}
        title={`Finalizar Actualización · ${activeSession?.folio || ''}`}
        subtitle={`Se registrará la hora de fin, el resumen de ${activeSession?.total_items || 0} entrada(s) y la cuenta pendiente de pago por ${formatCurrency(activeSession?.total_cost || 0)}.`}
        size="sm"
      >
        <form onSubmit={handleFinishSession} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              Asignar Cuenta Pendiente al Proveedor
            </label>
            <select
              value={finishSessionForm.supplier_id}
              onChange={(e) => setFinishSessionForm({ ...finishSessionForm, supplier_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
            >
              <option value="">Automático (agrupar por proveedor de cada producto)</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">No. Factura / Remisión (Opcional)</label>
            <input
              value={finishSessionForm.invoice_number}
              onChange={(e) => setFinishSessionForm({ ...finishSessionForm, invoice_number: e.target.value })}
              placeholder={activeSession?.folio || 'FAC-001'}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Notas de Cierre</label>
            <input
              value={finishSessionForm.notes}
              onChange={(e) => setFinishSessionForm({ ...finishSessionForm, notes: e.target.value })}
              placeholder="Observaciones finales"
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-between">
            <span className="text-xs font-bold text-stone-600 uppercase">Total Cuenta por Pagar</span>
            <span className="text-lg font-black text-rose-800">{formatCurrency(activeSession?.total_cost || 0)}</span>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFinishSessionModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Volver
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F5C84C] to-[#C8841E] text-[#080808] text-sm font-black cursor-pointer"
            >
              {saving ? 'Finalizando...' : 'Finalizar y Crear Cuenta Pendiente'}
            </button>
          </div>
        </form>
      </Modal>

      {/* INVENTORY UPDATE SUMMARY + ACCOUNTS PAYABLE MODAL */}
      <Modal
        open={!!summaryData}
        onClose={() => setSummaryData(null)}
        title={`Resumen de Actualización de Inventario · ${summaryData?.session?.folio || ''}`}
        subtitle="Registro de inicio, fin, productos agregados y cuenta pendiente de pago generada"
        size="lg"
      >
        {summaryData && (
          <div className="space-y-5">
            {/* Start / End / Duration Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-stone-50 p-3.5 rounded-2xl border border-stone-200 text-xs">
              <div>
                <span className="text-stone-400 uppercase font-bold block">Inicio del Proceso</span>
                <strong className="text-stone-900">{formatDateTime(summaryData.session.started_at)}</strong>
              </div>
              <div>
                <span className="text-stone-400 uppercase font-bold block">Fin del Proceso</span>
                <strong className="text-stone-900">{formatDateTime(summaryData.session.ended_at)}</strong>
              </div>
              <div>
                <span className="text-stone-400 uppercase font-bold block">Duración · Responsable</span>
                <strong className="text-stone-900">
                  {formatDuration(summaryData.session.started_at, summaryData.session.ended_at)} ·{' '}
                  {summaryData.session.user_name || 'Usuario'}
                </strong>
              </div>
            </div>

            {/* Added Products Table */}
            <div className="border border-stone-200 rounded-2xl overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                  <tr>
                    <th className="text-left px-3.5 py-2.5">Producto Agregado</th>
                    <th className="text-left px-3.5 py-2.5">Proveedor</th>
                    <th className="text-right px-3.5 py-2.5">Cantidad</th>
                    <th className="text-right px-3.5 py-2.5">Costo Unit.</th>
                    <th className="text-right px-3.5 py-2.5">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {summaryData.items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-stone-400">
                        No se agregaron entradas de producto durante esta sesión.
                      </td>
                    </tr>
                  ) : (
                    summaryData.items.map((it) => (
                      <tr key={it.id}>
                        <td className="px-3.5 py-2.5">
                          <p className="font-bold text-stone-900">{it.product_name}</p>
                          <p className="text-[11px] text-stone-400">{it.sku}</p>
                        </td>
                        <td className="px-3.5 py-2.5 text-xs text-stone-600">{it.supplier_name || 'General'}</td>
                        <td className="px-3.5 py-2.5 text-right font-bold text-emerald-700">
                          +{formatNumber(it.quantity)} {it.unit}
                        </td>
                        <td className="px-3.5 py-2.5 text-right text-stone-600">{formatCurrency(it.unit_cost)}</td>
                        <td className="px-3.5 py-2.5 text-right font-extrabold text-stone-900">
                          {formatCurrency(it.subtotal)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot className="bg-stone-950 text-white">
                  <tr>
                    <td colSpan={2} className="px-3.5 py-3 text-xs uppercase font-bold text-stone-400">
                      Total Agregado ({summaryData.items.length} registros)
                    </td>
                    <td className="px-3.5 py-3 text-right font-bold text-[#F5C84C]">
                      {formatNumber(summaryData.session.total_quantity)} uds
                    </td>
                    <td />
                    <td className="px-3.5 py-3 text-right text-base font-black text-[#FDE073]">
                      {formatCurrency(summaryData.session.total_cost)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Generated Pending Accounts Payable */}
            {summaryData.payables?.length > 0 && (
              <div className="p-4 rounded-2xl bg-[#FEF8E7] border border-[#E5A93C] space-y-2.5">
                <div className="flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-[#87520E]" />
                  <h4 className="text-sm font-black text-stone-900">
                    Cuenta(s) Pendiente(s) de Pago Registrada(s) Automáticamente
                  </h4>
                </div>
                <div className="space-y-2">
                  {summaryData.payables.map((p) => (
                    <div
                      key={p.id}
                      className="bg-white rounded-xl p-3 border border-[#E5A93C]/40 flex items-center justify-between gap-2 text-sm"
                    >
                      <div>
                        <p className="font-bold text-stone-900">
                          {p.folio} · {p.supplier_name}
                        </p>
                        <p className="text-xs text-stone-500">
                          Ref: {p.invoice_number} · Estado:{' '}
                          <span className="font-bold text-rose-700 uppercase">{p.status}</span>
                        </p>
                      </div>
                      <span className="text-base font-black text-rose-800">{formatCurrency(p.total)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 pt-2 no-print">
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-semibold cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Resumen</span>
              </button>
              {summaryData.payables?.length > 0 && (
                <button
                  onClick={() => {
                    setSummaryData(null);
                    navigate('/pagos');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0A0A0A] hover:bg-[#242320] text-[#F5C84C] text-sm font-bold cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Ver en Cuentas por Pagar</span>
                </button>
              )}
              <button
                onClick={() => setSummaryData(null)}
                className="px-5 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Create/Edit Product Modal (with Wholesale Cost & Sale Price) */}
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
              <label className="block text-xs font-semibold text-stone-700 mb-1">Precio Venta Menudeo ($)</label>
              <input
                type="number"
                step="0.01"
                required
                value={form.sale_price}
                onChange={(e) => setForm({ ...form, sale_price: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>

            <div className="sm:col-span-2 p-3.5 rounded-xl bg-stone-50 border border-stone-200 space-y-3">
              <p className="text-xs font-extrabold text-stone-700 uppercase tracking-wide">
                Costos y Precios de Mayoreo
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Costo Mayoreo ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.wholesale_cost}
                    onChange={(e) => setForm({ ...form, wholesale_cost: e.target.value })}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Precio Venta Mayoreo ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.wholesale_price}
                    onChange={(e) => setForm({ ...form, wholesale_price: e.target.value })}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-600 mb-1">Mín. Mayoreo ({form.unit})</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.5"
                    value={form.wholesale_min_qty}
                    onChange={(e) => setForm({ ...form, wholesale_min_qty: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-sm"
                  />
                </div>
              </div>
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

      {/* Stock + Prices Adjustment Modal */}
      <Modal
        open={!!adjustModalProduct}
        onClose={() => setAdjustModalProduct(null)}
        title={`Actualizar Stock y Precios · ${adjustModalProduct?.name || ''}`}
        subtitle={`Existencia actual: ${formatNumber(adjustModalProduct?.stock)} ${adjustModalProduct?.unit || ''}${
          activeSession ? ` · Se registrará en sesión ${activeSession.folio}` : ''
        }`}
        size="md"
      >
        <form onSubmit={handleAdjustStock} className="space-y-4">
          {error && <div className="p-3 rounded-xl bg-rose-50 text-rose-800 text-xs font-semibold">{error}</div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                <option value="solo_precio">Solo actualizar precios (sin mover stock)</option>
              </select>
            </div>
            {adjustForm.movement_type !== 'solo_precio' && (
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">
                  Cantidad ({adjustModalProduct?.unit}) *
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
            )}
          </div>

          <div className="p-4 rounded-2xl bg-stone-50 border border-stone-200 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-extrabold text-stone-800 uppercase tracking-wide">
                Precios (Menudeo y Mayoreo)
              </p>
              {calcMargin(adjustForm.cost_price, adjustForm.sale_price) && (
                <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg">
                  Margen: {calcMargin(adjustForm.cost_price, adjustForm.sale_price)}%
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Precio Costo ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={adjustForm.cost_price}
                  onChange={(e) => setAdjustForm({ ...adjustForm, cost_price: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 mb-1">Precio Venta ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={adjustForm.sale_price}
                  onChange={(e) => setAdjustForm({ ...adjustForm, sale_price: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-sm font-semibold"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2 border-t border-stone-200">
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">Costo Mayoreo ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={adjustForm.wholesale_cost}
                  onChange={(e) => setAdjustForm({ ...adjustForm, wholesale_cost: e.target.value })}
                  placeholder="Opcional"
                  className="w-full px-2.5 py-2 rounded-xl border border-stone-200 bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">Venta Mayoreo ($)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={adjustForm.wholesale_price}
                  onChange={(e) => setAdjustForm({ ...adjustForm, wholesale_price: e.target.value })}
                  placeholder="Opcional"
                  className="w-full px-2.5 py-2 rounded-xl border border-stone-200 bg-white text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600 mb-1">
                  Mín. ({adjustModalProduct?.unit})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.5"
                  value={adjustForm.wholesale_min_qty}
                  onChange={(e) => setAdjustForm({ ...adjustForm, wholesale_min_qty: e.target.value })}
                  className="w-full px-2.5 py-2 rounded-xl border border-stone-200 bg-white text-sm"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Motivo / Notas</label>
            <input
              value={adjustForm.notes}
              onChange={(e) => setAdjustForm({ ...adjustForm, notes: e.target.value })}
              placeholder="Ej. Nuevo embarque con actualización de costo y venta"
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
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
              {saving ? 'Aplicando...' : 'Guardar Stock y Precios'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
