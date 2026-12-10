import { useState, useEffect } from 'react';
import { Plus, Truck, PackagePlus, Edit3, Trash2, Phone, Mail, ShoppingBag } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatCurrency, formatDateTime } from '../utils/format';
import Modal from '../components/Modal';

const EMPTY_SUP = {
  name: '',
  contact_name: '',
  phone: '',
  email: '',
  address: '',
  tax_id: '',
  category: 'Carnes',
  payment_terms: 'Contado',
  notes: '',
};

export default function SuppliersPage() {
  const { refreshAlerts } = useAuth();
  const [activeTab, setActiveTab] = useState('suppliers'); // 'suppliers' | 'purchases'
  const [suppliers, setSuppliers] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [products, setProducts] = useState([]);

  const [supModalOpen, setSupModalOpen] = useState(false);
  const [editingSup, setEditingSup] = useState(null);
  const [supForm, setSupForm] = useState(EMPTY_SUP);

  // Purchase Order Modal
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [poForm, setPoForm] = useState({
    supplier_id: '',
    invoice_number: '',
    paid_amount: '',
    payment_method: 'Transferencia',
    notes: '',
    items: [{ product_id: '', quantity: '10', unit_cost: '' }],
  });
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    try {
      const [sRes, poRes, pRes] = await Promise.all([
        api.get('/suppliers'),
        api.get('/suppliers/purchases/list'),
        api.get('/products'),
      ]);
      setSuppliers(sRes.data);
      setPurchases(poRes.data);
      setProducts(pRes.data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveSupplier = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingSup) await api.put(`/suppliers/${editingSup.id}`, supForm);
      else await api.post('/suppliers', supForm);
      setSupModalOpen(false);
      loadData();
    } catch (err) {
      alert(err.response?.data?.error || 'Error al guardar proveedor');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSupplier = async (s) => {
    if (!window.confirm(`¿Desactivar al proveedor "${s.name}"?`)) return;
    await api.delete(`/suppliers/${s.id}`);
    loadData();
  };

  const openPurchaseModal = (defaultSupplierId = '') => {
    const firstProd = products[0];
    setPoForm({
      supplier_id: defaultSupplierId ? String(defaultSupplierId) : suppliers[0] ? String(suppliers[0].id) : '',
      invoice_number: '',
      paid_amount: '0',
      payment_method: 'Transferencia',
      notes: '',
      items: [
        {
          product_id: firstProd ? String(firstProd.id) : '',
          quantity: '15',
          unit_cost: firstProd ? String(firstProd.cost_price) : '',
        },
      ],
    });
    setPoModalOpen(true);
  };

  const updatePoItem = (idx, field, val) => {
    setPoForm((prev) => {
      const next = [...prev.items];
      next[idx] = { ...next[idx], [field]: val };
      if (field === 'product_id') {
        const prod = products.find((p) => String(p.id) === String(val));
        if (prod) next[idx].unit_cost = String(prod.cost_price);
      }
      return { ...prev, items: next };
    });
  };

  const addPoRow = () => {
    const firstProd = products[0];
    setPoForm((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          product_id: firstProd ? String(firstProd.id) : '',
          quantity: '10',
          unit_cost: firstProd ? String(firstProd.cost_price) : '',
        },
      ],
    }));
  };

  const removePoRow = (idx) => {
    setPoForm((prev) => ({ ...prev, items: prev.items.filter((_, i) => i !== idx) }));
  };

  const poTotal = poForm.items.reduce((acc, it) => acc + Number(it.quantity || 0) * Number(it.unit_cost || 0), 0);

  const handleCreatePurchase = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/suppliers/purchases', {
        ...poForm,
        supplier_id: Number(poForm.supplier_id),
        paid_amount: Number(poForm.paid_amount || 0),
        items: poForm.items.map((it) => ({
          product_id: Number(it.product_id),
          quantity: Number(it.quantity),
          unit_cost: Number(it.unit_cost),
        })),
      });
      setPoModalOpen(false);
      await Promise.all([loadData(), refreshAlerts()]);
    } catch (err) {
      alert(err.response?.data?.error || 'Error al registrar compra');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Proveedores y Compras</h1>
          <p className="text-sm text-stone-500">
            Directorio de proveedores, entradas de mercancía a inventario y saldos pendientes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="inline-flex bg-white p-1 rounded-xl border border-stone-200">
            <button
              onClick={() => setActiveTab('suppliers')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold cursor-pointer ${
                activeTab === 'suppliers' ? 'bg-stone-900 text-white' : 'text-stone-600'
              }`}
            >
              <Truck className="w-4 h-4" />
              <span>Proveedores</span>
            </button>
            <button
              onClick={() => setActiveTab('purchases')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold cursor-pointer ${
                activeTab === 'purchases' ? 'bg-stone-900 text-white' : 'text-stone-600'
              }`}
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Órdenes de Compra</span>
            </button>
          </div>
          <button
            onClick={() => openPurchaseModal()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold cursor-pointer"
          >
            <PackagePlus className="w-4 h-4" />
            <span>Registrar Compra</span>
          </button>
          <button
            onClick={() => {
              setEditingSup(null);
              setSupForm(EMPTY_SUP);
              setSupModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo Proveedor</span>
          </button>
        </div>
      </div>

      {activeTab === 'suppliers' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {suppliers.map((s) => (
            <div key={s.id} className="bg-white rounded-2xl border border-stone-200 p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-stone-100 text-stone-700">
                      {s.category} · {s.payment_terms}
                    </span>
                    <h3 className="text-lg font-bold text-stone-900 mt-1.5">{s.name}</h3>
                    {s.contact_name && <p className="text-xs text-stone-500">Contacto: {s.contact_name}</p>}
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => {
                        setEditingSup(s);
                        setSupForm({
                          name: s.name,
                          contact_name: s.contact_name || '',
                          phone: s.phone || '',
                          email: s.email || '',
                          address: s.address || '',
                          tax_id: s.tax_id || '',
                          category: s.category || 'Carnes',
                          payment_terms: s.payment_terms || 'Contado',
                          notes: s.notes || '',
                        });
                        setSupModalOpen(true);
                      }}
                      className="p-1.5 rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-800 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleDeleteSupplier(s)}
                      className="p-1.5 rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-3 space-y-1 text-xs text-stone-600">
                  {s.phone && (
                    <p className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-stone-400" />
                      <span>{s.phone}</span>
                    </p>
                  )}
                  {s.email && (
                    <p className="flex items-center gap-2">
                      <Mail className="w-3.5 h-3.5 text-stone-400" />
                      <span>{s.email}</span>
                    </p>
                  )}
                  {s.notes && <p className="text-stone-400 pt-1">{s.notes}</p>}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-stone-100 flex items-center justify-between">
                <div>
                  <p className="text-[11px] text-stone-400">Saldo Por Pagar</p>
                  <p className={`text-lg font-extrabold ${s.balance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                    {formatCurrency(s.balance)}
                  </p>
                </div>
                <button
                  onClick={() => openPurchaseModal(s.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-rose-50 hover:text-rose-800 text-xs font-semibold text-stone-700 cursor-pointer"
                >
                  <PackagePlus className="w-3.5 h-3.5" />
                  <span>Nueva Compra</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Folio / Factura</th>
                  <th className="text-left px-4 py-3">Fecha</th>
                  <th className="text-left px-4 py-3">Proveedor</th>
                  <th className="text-right px-4 py-3">Total</th>
                  <th className="text-right px-4 py-3">Pagado</th>
                  <th className="text-right px-4 py-3">Pendiente</th>
                  <th className="text-center px-4 py-3">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {purchases.map((po) => (
                  <tr key={po.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3">
                      <p className="font-bold text-stone-900">{po.folio}</p>
                      <p className="text-xs text-stone-400">{po.invoice_number || 'Sin factura'}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-600">{formatDateTime(po.purchase_date)}</td>
                    <td className="px-4 py-3 font-semibold text-stone-800">{po.supplier_name}</td>
                    <td className="px-4 py-3 text-right font-bold">{formatCurrency(po.total)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700">{formatCurrency(po.paid_amount)}</td>
                    <td className="px-4 py-3 text-right font-bold text-rose-700">{formatCurrency(po.pending_amount)}</td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold ${
                          po.status === 'pagado'
                            ? 'bg-emerald-50 text-emerald-700'
                            : po.status === 'parcial'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {po.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Supplier Modal */}
      <Modal
        open={supModalOpen}
        onClose={() => setSupModalOpen(false)}
        title={editingSup ? 'Editar Proveedor' : 'Nuevo Proveedor'}
      >
        <form onSubmit={handleSaveSupplier} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Razón Social / Nombre *</label>
              <input
                required
                value={supForm.name}
                onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Contacto</label>
              <input
                value={supForm.contact_name}
                onChange={(e) => setSupForm({ ...supForm, contact_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Teléfono</label>
              <input
                value={supForm.phone}
                onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Correo</label>
              <input
                type="email"
                value={supForm.email}
                onChange={(e) => setSupForm({ ...supForm, email: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Categoría</label>
              <input
                value={supForm.category}
                onChange={(e) => setSupForm({ ...supForm, category: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Condiciones de Pago</label>
              <select
                value={supForm.payment_terms}
                onChange={(e) => setSupForm({ ...supForm, payment_terms: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="Contado">Contado</option>
                <option value="Crédito 7 días">Crédito 7 días</option>
                <option value="Crédito 15 días">Crédito 15 días</option>
                <option value="Crédito 30 días">Crédito 30 días</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">RFC</label>
              <input
                value={supForm.tax_id}
                onChange={(e) => setSupForm({ ...supForm, tax_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Notas</label>
              <input
                value={supForm.notes}
                onChange={(e) => setSupForm({ ...supForm, notes: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-stone-100">
            <button
              type="button"
              onClick={() => setSupModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-rose-700 text-white text-sm font-semibold cursor-pointer"
            >
              Guardar Proveedor
            </button>
          </div>
        </form>
      </Modal>

      {/* Register Purchase / Restock Modal */}
      <Modal
        open={poModalOpen}
        onClose={() => setPoModalOpen(false)}
        title="Registrar Compra a Proveedor"
        subtitle="Incrementa automáticamente el inventario y actualiza cuentas por pagar."
        size="lg"
      >
        <form onSubmit={handleCreatePurchase} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Proveedor *</label>
              <select
                required
                value={poForm.supplier_id}
                onChange={(e) => setPoForm({ ...poForm, supplier_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="">Selecciona proveedor...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">No. Factura / Remisión</label>
              <input
                value={poForm.invoice_number}
                onChange={(e) => setPoForm({ ...poForm, invoice_number: e.target.value })}
                placeholder="FAC-1234"
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-stone-700 uppercase">Productos Recibidos</label>
              <button
                type="button"
                onClick={addPoRow}
                className="text-xs font-bold text-rose-700 hover:text-rose-800 cursor-pointer"
              >
                + Agregar producto
              </button>
            </div>
            {poForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-stone-50 p-2.5 rounded-xl">
                <div className="col-span-12 sm:col-span-6">
                  <select
                    required
                    value={it.product_id}
                    onChange={(e) => updatePoItem(idx, 'product_id', e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-stone-200 text-xs bg-white"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-5 sm:col-span-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={it.quantity}
                    onChange={(e) => updatePoItem(idx, 'quantity', e.target.value)}
                    placeholder="Cant."
                    className="w-full px-2.5 py-2 rounded-lg border border-stone-200 text-xs bg-white"
                  />
                </div>
                <div className="col-span-5 sm:col-span-3">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={it.unit_cost}
                    onChange={(e) => updatePoItem(idx, 'unit_cost', e.target.value)}
                    placeholder="Costo unit."
                    className="w-full px-2.5 py-2 rounded-lg border border-stone-200 text-xs bg-white"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1 text-right">
                  {poForm.items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removePoRow(idx)}
                      className="p-1.5 text-stone-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-stone-100">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Abono / Pago Inicial ($)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={poForm.paid_amount}
                onChange={(e) => setPoForm({ ...poForm, paid_amount: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Método de Pago</label>
              <select
                value={poForm.payment_method}
                onChange={(e) => setPoForm({ ...poForm, payment_method: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="Transferencia">Transferencia</option>
                <option value="Efectivo">Efectivo</option>
                <option value="Tarjeta">Tarjeta</option>
              </select>
            </div>
            <div className="bg-stone-950 text-white rounded-xl p-3 flex flex-col justify-center">
              <span className="text-[11px] text-stone-400">Total Compra</span>
              <span className="text-lg font-extrabold">{formatCurrency(poTotal)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPoModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-rose-700 text-white text-sm font-semibold cursor-pointer"
            >
              {saving ? 'Guardando...' : 'Registrar Entrada y Compra'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
