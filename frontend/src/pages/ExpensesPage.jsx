import { useState, useEffect } from 'react';
import { Plus, Trash2, Calendar, Receipt } from 'lucide-react';
import api from '../services/api';
import { formatCurrency, formatDate, todayISO, daysAgoISO } from '../utils/format';
import Modal from '../components/Modal';

const CATEGORIES = [
  'Renta',
  'Electricidad y Refrigeración',
  'Insumos y Empaque',
  'Mantenimiento',
  'Transporte y Gasolina',
  'Nómina',
  'Marketing',
  'Otros',
];

export default function ExpensesPage() {
  const [data, setData] = useState({ total_amount: 0, by_category: [], expenses: [] });
  const [startDate, setStartDate] = useState(daysAgoISO(30));
  const [endDate, setEndDate] = useState(todayISO());
  const [categoryFilter, setCategoryFilter] = useState('Todas');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    category: 'Insumos y Empaque',
    description: '',
    amount: '',
    payment_method: 'Efectivo',
    expense_date: todayISO(),
    receipt_ref: '',
  });
  const [saving, setSaving] = useState(false);

  const loadExpenses = async () => {
    try {
      const res = await api.get('/expenses', {
        params: { startDate, endDate, category: categoryFilter },
      });
      setData(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadExpenses();
  }, [startDate, endDate, categoryFilter]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/expenses', form);
      setModalOpen(false);
      setForm({
        category: 'Insumos y Empaque',
        description: '',
        amount: '',
        payment_method: 'Efectivo',
        expense_date: todayISO(),
        receipt_ref: '',
      });
      loadExpenses();
    } catch (err) {
      alert(err.response?.data?.error || 'Error al registrar gasto');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (exp) => {
    if (!window.confirm(`¿Eliminar el gasto "${exp.description}"?`)) return;
    await api.delete(`/expenses/${exp.id}`);
    loadExpenses();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Control de Gastos</h1>
          <p className="text-sm text-stone-500">Registra y analiza los egresos operativos de la carnicería.</p>
        </div>
        <button
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold self-start cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Registrar Gasto</span>
        </button>
      </div>

      {/* Filters + Total */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white p-4 rounded-2xl border border-stone-200 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-stone-200 text-sm">
            <Calendar className="w-4 h-4 text-stone-400" />
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="outline-none text-xs sm:text-sm" />
            <span className="text-stone-400">a</span>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="outline-none text-xs sm:text-sm" />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
          >
            <option value="Todas">Todas las categorías</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="bg-stone-950 text-white p-4 rounded-2xl flex items-center justify-between">
          <div>
            <p className="text-xs text-stone-400 uppercase font-semibold">Total Gastos Filtrados</p>
            <p className="text-2xl font-extrabold mt-0.5">{formatCurrency(data.total_amount)}</p>
          </div>
          <Receipt className="w-8 h-8 text-rose-400" />
        </div>
      </div>

      {/* Category Pills */}
      {data.by_category.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {data.by_category.map((c) => (
            <div key={c.category} className="bg-white p-3.5 rounded-2xl border border-stone-200">
              <p className="text-xs text-stone-500 truncate font-medium">{c.category}</p>
              <p className="text-base font-extrabold text-stone-900 mt-1">{formatCurrency(c.total)}</p>
              <p className="text-[11px] text-stone-400">{c.count} registro(s)</p>
            </div>
          ))}
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
              <tr>
                <th className="text-left px-4 py-3">Fecha</th>
                <th className="text-left px-4 py-3">Categoría</th>
                <th className="text-left px-4 py-3">Descripción</th>
                <th className="text-left px-4 py-3">Método</th>
                <th className="text-left px-4 py-3">Referencia</th>
                <th className="text-right px-4 py-3">Monto</th>
                <th className="text-right px-4 py-3">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.expenses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-stone-400">
                    Sin gastos en el rango seleccionado.
                  </td>
                </tr>
              ) : (
                data.expenses.map((e) => (
                  <tr key={e.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3 text-stone-600">{formatDate(e.expense_date)}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-stone-100 text-stone-800">
                        {e.category}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-medium text-stone-900">{e.description}</td>
                    <td className="px-4 py-3 text-stone-600 text-xs">{e.payment_method}</td>
                    <td className="px-4 py-3 text-stone-400 text-xs">{e.receipt_ref || '—'}</td>
                    <td className="px-4 py-3 text-right font-extrabold text-rose-800">{formatCurrency(e.amount)}</td>
                    <td className="px-4 py-3 text-right">
                      {!e.payroll_id && (
                        <button
                          onClick={() => handleDelete(e)}
                          className="p-1.5 rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Expense Modal */}
      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Registrar Nuevo Gasto">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Categoría *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                {CATEGORIES.filter((c) => c !== 'Nómina').map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Fecha *</label>
              <input
                type="date"
                required
                value={form.expense_date}
                onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Descripción *</label>
              <input
                required
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Ej. Pago servicio de refrigeración"
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Monto ($) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Método de Pago</label>
              <select
                value={form.payment_method}
                onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="Efectivo">Efectivo</option>
                <option value="Tarjeta">Tarjeta</option>
                <option value="Transferencia">Transferencia</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Referencia / Recibo</label>
              <input
                value={form.receipt_ref}
                onChange={(e) => setForm({ ...form, receipt_ref: e.target.value })}
                placeholder="Folio factura o ticket"
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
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
              className="px-5 py-2 rounded-xl bg-rose-700 text-white text-sm font-semibold cursor-pointer"
            >
              Guardar Gasto
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
