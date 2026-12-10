import { useState, useEffect } from 'react';
import { Plus, Users, Wallet, CheckCircle2, Edit3, Trash2 } from 'lucide-react';
import api from '../services/api';
import { formatCurrency, formatDate, todayISO, daysAgoISO } from '../utils/format';
import Modal from '../components/Modal';

const EMPTY_EMP = {
  full_name: '',
  position: '',
  phone: '',
  email: '',
  hire_date: todayISO(),
  base_salary: '',
  pay_frequency: 'Quincenal',
  notes: '',
};

export default function EmployeesPayrollPage() {
  const [activeTab, setActiveTab] = useState('employees'); // 'employees' | 'payrolls'
  const [employees, setEmployees] = useState([]);
  const [payrolls, setPayrolls] = useState([]);
  const [loading, setLoading] = useState(true);

  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState(null);
  const [empForm, setEmpForm] = useState(EMPTY_EMP);

  const [prModalOpen, setPrModalOpen] = useState(false);
  const [prForm, setPrForm] = useState({
    employee_id: '',
    period_start: daysAgoISO(14),
    period_end: todayISO(),
    base_amount: '',
    bonuses: '0',
    overtime: '0',
    deductions: '0',
    status: 'pendiente',
    payment_method: 'Transferencia',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [eRes, pRes] = await Promise.all([api.get('/employees'), api.get('/employees/payrolls/list')]);
      setEmployees(eRes.data);
      setPayrolls(pRes.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSaveEmployee = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingEmp) {
        await api.put(`/employees/${editingEmp.id}`, empForm);
      } else {
        await api.post('/employees', empForm);
      }
      setEmpModalOpen(false);
      loadData();
    } catch (err) {
      alert(err.response?.data?.error || 'Error al guardar empleado');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEmployee = async (emp) => {
    if (!window.confirm(`¿Dar de baja a ${emp.full_name}?`)) return;
    await api.delete(`/employees/${emp.id}`);
    loadData();
  };

  const openNewPayroll = () => {
    const activeEmps = employees.filter((e) => e.active);
    const first = activeEmps[0];
    setPrForm({
      employee_id: first ? String(first.id) : '',
      period_start: daysAgoISO(14),
      period_end: todayISO(),
      base_amount: first ? String(first.base_salary) : '',
      bonuses: '0',
      overtime: '0',
      deductions: '0',
      status: 'pendiente',
      payment_method: 'Transferencia',
      notes: '',
    });
    setPrModalOpen(true);
  };

  const handleSelectEmpForPayroll = (empId) => {
    const emp = employees.find((e) => String(e.id) === String(empId));
    setPrForm((prev) => ({
      ...prev,
      employee_id: empId,
      base_amount: emp ? String(emp.base_salary) : prev.base_amount,
    }));
  };

  const handleCreatePayroll = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/employees/payrolls', prForm);
      setPrModalOpen(false);
      loadData();
    } catch (err) {
      alert(err.response?.data?.error || 'Error al registrar nómina');
    } finally {
      setSaving(false);
    }
  };

  const handlePayPayroll = async (pr) => {
    if (
      !window.confirm(
        `¿Confirmar pago de nómina a ${pr.employee_name} por ${formatCurrency(pr.net_total)}? Se registrará automáticamente en Gastos y Pagos.`
      )
    ) {
      return;
    }
    try {
      await api.post(`/employees/payrolls/${pr.id}/pay`, { payment_method: pr.payment_method || 'Transferencia' });
      loadData();
    } catch (err) {
      alert(err.response?.data?.error || 'Error al pagar nómina');
    }
  };

  const pendingPayrollSum = payrolls.filter((p) => p.status === 'pendiente').reduce((a, b) => a + b.net_total, 0);
  const paidPayrollSum = payrolls.filter((p) => p.status === 'pagado').reduce((a, b) => a + b.net_total, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Empleados y Nóminas</h1>
          <p className="text-sm text-stone-500">Control de personal, sueldos y pagos de nómina integrados a gastos.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="inline-flex bg-white p-1 rounded-xl border border-stone-200">
            <button
              onClick={() => setActiveTab('employees')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold cursor-pointer ${
                activeTab === 'employees' ? 'bg-stone-900 text-white' : 'text-stone-600'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Empleados</span>
            </button>
            <button
              onClick={() => setActiveTab('payrolls')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold cursor-pointer ${
                activeTab === 'payrolls' ? 'bg-stone-900 text-white' : 'text-stone-600'
              }`}
            >
              <Wallet className="w-4 h-4" />
              <span>Nóminas</span>
            </button>
          </div>

          {activeTab === 'employees' ? (
            <button
              onClick={() => {
                setEditingEmp(null);
                setEmpForm(EMPTY_EMP);
                setEmpModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Nuevo Empleado</span>
            </button>
          ) : (
            <button
              onClick={openNewPayroll}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Generar Nómina</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-stone-200">
          <p className="text-xs font-semibold text-stone-500 uppercase">Personal Activo</p>
          <p className="text-2xl font-extrabold text-stone-900 mt-1">
            {employees.filter((e) => e.active).length} empleados
          </p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-stone-200">
          <p className="text-xs font-semibold text-stone-500 uppercase">Nómina Pendiente por Pagar</p>
          <p className="text-2xl font-extrabold text-amber-700 mt-1">{formatCurrency(pendingPayrollSum)}</p>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-stone-200">
          <p className="text-xs font-semibold text-stone-500 uppercase">Nómina Pagada Acumulada</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">{formatCurrency(paidPayrollSum)}</p>
        </div>
      </div>

      {activeTab === 'employees' ? (
        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Nombre</th>
                  <th className="text-left px-4 py-3">Puesto</th>
                  <th className="text-left px-4 py-3">Contacto</th>
                  <th className="text-left px-4 py-3">Ingreso</th>
                  <th className="text-right px-4 py-3">Salario Base</th>
                  <th className="text-center px-4 py-3">Estado</th>
                  <th className="text-right px-4 py-3">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-stone-400">
                      Cargando...
                    </td>
                  </tr>
                ) : (
                  employees.map((e) => (
                    <tr key={e.id} className="hover:bg-stone-50">
                      <td className="px-4 py-3 font-bold text-stone-900">{e.full_name}</td>
                      <td className="px-4 py-3 text-stone-700">{e.position}</td>
                      <td className="px-4 py-3 text-xs text-stone-600">
                        <div>{e.phone}</div>
                        <div className="text-stone-400">{e.email}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-stone-600">{formatDate(e.hire_date)}</td>
                      <td className="px-4 py-3 text-right font-bold text-stone-900">
                        {formatCurrency(e.base_salary)}
                        <span className="block text-[11px] font-normal text-stone-400">{e.pay_frequency}</span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold ${
                            e.active ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-200 text-stone-600'
                          }`}
                        >
                          {e.active ? 'Activo' : 'Baja'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-1">
                        <button
                          onClick={() => {
                            setEditingEmp(e);
                            setEmpForm({
                              full_name: e.full_name,
                              position: e.position,
                              phone: e.phone || '',
                              email: e.email || '',
                              hire_date: e.hire_date?.slice(0, 10) || todayISO(),
                              base_salary: e.base_salary,
                              pay_frequency: e.pay_frequency,
                              notes: e.notes || '',
                            });
                            setEmpModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {e.active && (
                          <button
                            onClick={() => handleDeleteEmployee(e)}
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
      ) : (
        <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
                <tr>
                  <th className="text-left px-4 py-3">Empleado</th>
                  <th className="text-left px-4 py-3">Periodo</th>
                  <th className="text-right px-4 py-3">Base</th>
                  <th className="text-right px-4 py-3">Bonos / Extras</th>
                  <th className="text-right px-4 py-3">Deducciones</th>
                  <th className="text-right px-4 py-3">Neto a Pagar</th>
                  <th className="text-center px-4 py-3">Estado</th>
                  <th className="text-right px-4 py-3">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {payrolls.map((pr) => (
                  <tr key={pr.id} className="hover:bg-stone-50">
                    <td className="px-4 py-3">
                      <p className="font-bold text-stone-900">{pr.employee_name}</p>
                      <p className="text-xs text-stone-400">{pr.employee_position}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-stone-600">
                      {formatDate(pr.period_start)} — {formatDate(pr.period_end)}
                    </td>
                    <td className="px-4 py-3 text-right">{formatCurrency(pr.base_amount)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700">
                      +{formatCurrency(pr.bonuses + pr.overtime)}
                    </td>
                    <td className="px-4 py-3 text-right text-rose-700">-{formatCurrency(pr.deductions)}</td>
                    <td className="px-4 py-3 text-right font-extrabold text-stone-900">
                      {formatCurrency(pr.net_total)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold ${
                          pr.status === 'pagado' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {pr.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {pr.status === 'pendiente' ? (
                        <button
                          onClick={() => handlePayPayroll(pr)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Pagar</span>
                        </button>
                      ) : (
                        <span className="text-xs text-stone-400">Pagada {formatDate(pr.paid_at)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Employee Modal */}
      <Modal
        open={empModalOpen}
        onClose={() => setEmpModalOpen(false)}
        title={editingEmp ? 'Editar Empleado' : 'Nuevo Empleado'}
      >
        <form onSubmit={handleSaveEmployee} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Nombre Completo *</label>
              <input
                required
                value={empForm.full_name}
                onChange={(e) => setEmpForm({ ...empForm, full_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Puesto *</label>
              <input
                required
                value={empForm.position}
                onChange={(e) => setEmpForm({ ...empForm, position: e.target.value })}
                placeholder="Carnicero, Cajero, Repartidor..."
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Teléfono</label>
              <input
                value={empForm.phone}
                onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Salario Base ($)</label>
              <input
                type="number"
                step="0.01"
                required
                value={empForm.base_salary}
                onChange={(e) => setEmpForm({ ...empForm, base_salary: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Frecuencia de Pago</label>
              <select
                value={empForm.pay_frequency}
                onChange={(e) => setEmpForm({ ...empForm, pay_frequency: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="Semanal">Semanal</option>
                <option value="Quincenal">Quincenal</option>
                <option value="Mensual">Mensual</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Fecha de Ingreso</label>
              <input
                type="date"
                value={empForm.hire_date}
                onChange={(e) => setEmpForm({ ...empForm, hire_date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Correo</label>
              <input
                type="email"
                value={empForm.email}
                onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-stone-100">
            <button
              type="button"
              onClick={() => setEmpModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-rose-700 text-white text-sm font-semibold cursor-pointer"
            >
              Guardar
            </button>
          </div>
        </form>
      </Modal>

      {/* Payroll Modal */}
      <Modal open={prModalOpen} onClose={() => setPrModalOpen(false)} title="Generar Registro de Nómina">
        <form onSubmit={handleCreatePayroll} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 mb-1">Empleado *</label>
              <select
                required
                value={prForm.employee_id}
                onChange={(e) => handleSelectEmpForPayroll(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="">Selecciona empleado...</option>
                {employees
                  .filter((e) => e.active)
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name} — {e.position}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Inicio Periodo *</label>
              <input
                type="date"
                required
                value={prForm.period_start}
                onChange={(e) => setPrForm({ ...prForm, period_start: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Fin Periodo *</label>
              <input
                type="date"
                required
                value={prForm.period_end}
                onChange={(e) => setPrForm({ ...prForm, period_end: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Sueldo Base ($)</label>
              <input
                type="number"
                step="0.01"
                required
                value={prForm.base_amount}
                onChange={(e) => setPrForm({ ...prForm, base_amount: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Bonos ($)</label>
              <input
                type="number"
                step="0.01"
                value={prForm.bonuses}
                onChange={(e) => setPrForm({ ...prForm, bonuses: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Horas Extra ($)</label>
              <input
                type="number"
                step="0.01"
                value={prForm.overtime}
                onChange={(e) => setPrForm({ ...prForm, overtime: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Deducciones ($)</label>
              <input
                type="number"
                step="0.01"
                value={prForm.deductions}
                onChange={(e) => setPrForm({ ...prForm, deductions: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Estatus</label>
              <select
                value={prForm.status}
                onChange={(e) => setPrForm({ ...prForm, status: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="pendiente">Pendiente</option>
                <option value="pagado">Pagado ahora</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Método de Pago</label>
              <select
                value={prForm.payment_method}
                onChange={(e) => setPrForm({ ...prForm, payment_method: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
              >
                <option value="Transferencia">Transferencia</option>
                <option value="Efectivo">Efectivo</option>
              </select>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-stone-50 border border-stone-200 flex justify-between items-center">
            <span className="text-sm font-semibold text-stone-600">Neto Calculado</span>
            <span className="text-lg font-extrabold text-rose-800">
              {formatCurrency(
                Math.max(
                  0,
                  Number(prForm.base_amount || 0) +
                    Number(prForm.bonuses || 0) +
                    Number(prForm.overtime || 0) -
                    Number(prForm.deductions || 0)
                )
              )}
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPrModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-sm font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-rose-700 text-white text-sm font-semibold cursor-pointer"
            >
              Registrar Nómina
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
