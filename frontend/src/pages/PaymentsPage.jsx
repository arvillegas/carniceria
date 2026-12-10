import { useState, useEffect } from 'react';
import { CreditCard, CheckCircle2, Plus, Calendar } from 'lucide-react';
import api from '../services/api';
import { formatCurrency, formatDateTime, todayISO, daysAgoISO } from '../utils/format';
import Modal from '../components/Modal';

export default function PaymentsPage() {
  const [data, setData] = useState({ total_paid: 0, by_type: [], pending_supplier_purchases: [], payments: [] });
  const [typeFilter, setTypeFilter] = useState('todos');
  const [startDate, setStartDate] = useState(daysAgoISO(30));
  const [endDate, setEndDate] = useState(todayISO());

  const [payPurchaseModal, setPayPurchaseModal] = useState(null);
  const [abonoForm, setAbonoForm] = useState({ amount: '', payment_method: 'Transferencia', reference_code: '', notes: '' });

  const [manualModal, setManualModal] = useState(false);
  const [manualForm, setManualForm] = useState({
    payment_type: 'otro',
    beneficiary: '',
    amount: '',
    payment_method: 'Transferencia',
    reference_code: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const loadPayments = async () => {
    try {
      const res = await api.get('/payments', {
        params: { payment_type: typeFilter, startDate, endDate },
      });
      setData(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadPayments();
  }, [typeFilter, startDate, endDate]);

  const handlePaySupplierPurchase = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post(`/payments/supplier-purchase/${payPurchaseModal.id}`, abonoForm);
      setPayPurchaseModal(null);
      loadPayments();
    } catch (err) {
      alert(err.response?.data?.error || 'Error al registrar abono');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateManualPayment = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/payments', manualForm);
      setManualModal(false);
      setManualForm({ payment_type: 'otro', beneficiary: '', amount: '', payment_method: 'Transferencia', reference_code: '', notes: '' });
      loadPayments();
    } catch (err) {
      alert(err.response?.data?.error || 'Error al registrar pago');
    } finally {
      setSaving(false);
    }
  };

  const totalPendingDebt = data.pending_supplier_purchases.reduce((a, b) => a + b.pending_amount, 0);

  const typeBadge = (t) => {
    const map = {
      proveedor: 'bg-indigo-50 text-indigo-800',
      nomina: 'bg-emerald-50 text-emerald-800',
      gasto: 'bg-amber-50 text-amber-800',
      otro: 'bg-stone-100 text-stone-700',
    };
    return map[t] || map.otro;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Pagos y Cuentas por Pagar</h1>
          <p className="text-sm text-stone-500">
            Liquidación de facturas a proveedores e historial consolidado de todos los egresos.
          </p>
        </div>
        <button
          onClick={() => setManualModal(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold self-start cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Registrar Pago Manual</span>
        </button>
      </div>

      {/* Pending Supplier Accounts Payable */}
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-rose-50/40">
          <div>
            <h2 className="text-base font-bold text-stone-900">Cuentas Pendientes con Proveedores</h2>
            <p className="text-xs text-stone-500">Órdenes de compra con saldo pendiente o pago parcial</p>
          </div>
          <span className="text-sm font-extrabold text-rose-800 bg-rose-100 px-3 py-1 rounded-xl self-start">
            Por Pagar: {formatCurrency(totalPendingDebt)}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
              <tr>
                <th className="text-left px-4 py-3">Folio / Factura</th>
                <th className="text-left px-4 py-3">Proveedor</th>
                <th className="text-right px-4 py-3">Total</th>
                <th className="text-right px-4 py-3">Abonado</th>
                <th className="text-right px-4 py-3">Saldo Pendiente</th>
                <th className="text-right px-4 py-3">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.pending_supplier_purchases.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-emerald-700 font-medium">
                    No hay saldos pendientes con proveedores.
                  </td>
                </tr>
              ) : (
                data.pending_supplier_purchases.map((sp) => (
                  <tr key={sp.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3">
                      <p className="font-bold text-stone-900">{sp.folio}</p>
                      <p className="text-xs text-stone-400">{sp.invoice_number || '—'}</p>
                    </td>
                    <td className="px-4 py-3 font-semibold text-stone-800">{sp.supplier_name}</td>
                    <td className="px-4 py-3 text-right">{formatCurrency(sp.total)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700">{formatCurrency(sp.paid_amount)}</td>
                    <td className="px-4 py-3 text-right font-extrabold text-rose-700">
                      {formatCurrency(sp.pending_amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => {
                          setPayPurchaseModal(sp);
                          setAbonoForm({
                            amount: String(sp.pending_amount),
                            payment_method: 'Transferencia',
                            reference_code: '',
                            notes: `Pago orden ${sp.folio}`,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Abonar / Liquidar</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Filters & Payments Ledger */}
      <div className="space-y-4">
        <div className="bg-white p-4 rounded-2xl border border-stone-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-stone-200 text-sm">
              <Calendar className="w-4 h-4 text-stone-400" />
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="outline-none text-xs sm:text-sm" />
              <span className="text-stone-400">a</span>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="outline-none text-xs sm:text-sm" />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
            >
              <option value="todos">Todos los tipos</option>
              <option value="proveedor">Proveedores</option>
              <option value="nomina">Nómina</option>
              <option value="gasto">Gastos</option>
              <option value="otro">Otros</option>
            </select>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <CreditCard className="w-4 h-4 text-rose-700" />
            <span className="text-stone-500">Total Pagado:</span>
            <span className="font-extrabold text-stone-900">{formatCurrency(data.total_paid)}</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Fecha</th>
                  <th className="text-left px-4 py-3">Tipo</th>
                  <th className="text-left px-4 py-3">Beneficiario</th>
                  <th className="text-left px-4 py-3">Método / Ref.</th>
                  <th className="text-left px-4 py-3">Concepto</th>
                  <th className="text-right px-4 py-3">Monto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {data.payments.map((p) => (
                  <tr key={p.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3 text-xs text-stone-600">{formatDateTime(p.payment_date)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${typeBadge(p.payment_type)}`}>
                        {p.payment_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-semibold text-stone-900">{p.beneficiary}</td>
                    <td className="px-4 py-3 text-xs text-stone-600">
                      {p.payment_method} {p.reference_code ? `· ${p.reference_code}` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-500">{p.notes || '—'}</td>
                    <td className="px-4 py-3 text-right font-extrabold text-stone-900">{formatCurrency(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Pay Supplier Purchase Modal */}
      <Modal
        open={!!payPurchaseModal}
        onClose={() => setPayPurchaseModal(null)}
        title={`Registrar Pago · ${payPurchaseModal?.supplier_name || ''}`}
        subtitle={`Orden ${payPurchaseModal?.folio} · Pendiente: ${formatCurrency(payPurchaseModal?.pending_amount)}`}
        size="sm"
      >
        <form onSubmit={handlePaySupplierPurchase} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Monto a Pagar ($) *</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              max={payPurchaseModal?.pending_amount}
              required
              value={abonoForm.amount}
              onChange={(e) => setAbonoForm({ ...abonoForm, amount: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Método de Pago</label>
            <select
              value={abonoForm.payment_method}
              onChange={(e) => setAbonoForm({ ...abonoForm, payment_method: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
            >
              <option value="Transferencia">Transferencia</option>
              <option value="Efectivo">Efectivo</option>
              <option value="Tarjeta">Tarjeta</option>
              <option value="Cheque">Cheque</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Referencia SPEI / Comprobante</label>
            <input
              value={abonoForm.reference_code}
              onChange={(e) => setAbonoForm({ ...abonoForm, reference_code: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Notas</label>
            <input
              value={abonoForm.notes}
              onChange={(e) => setAbonoForm({ ...abonoForm, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayPurchaseModal(null)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
            >
              Confirmar Pago
            </button>
          </div>
        </form>
      </Modal>

      {/* Manual Payment Modal */}
      <Modal open={manualModal} onClose={() => setManualModal(false)} title="Registrar Pago Manual" size="sm">
        <form onSubmit={handleCreateManualPayment} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Beneficiario *</label>
            <input
              required
              value={manualForm.beneficiary}
              onChange={(e) => setManualForm({ ...manualForm, beneficiary: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Monto ($) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={manualForm.amount}
                onChange={(e) => setManualForm({ ...manualForm, amount: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Método</label>
              <select
                value={manualForm.payment_method}
                onChange={(e) => setManualForm({ ...manualForm, payment_method: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="Transferencia">Transferencia</option>
                <option value="Efectivo">Efectivo</option>
                <option value="Tarjeta">Tarjeta</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Referencia</label>
            <input
              value={manualForm.reference_code}
              onChange={(e) => setManualForm({ ...manualForm, reference_code: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Concepto / Notas</label>
            <input
              value={manualForm.notes}
              onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setManualModal(false)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-rose-700 text-white text-sm font-semibold cursor-pointer"
            >
              Guardar Pago
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
