import { useState, useEffect } from 'react';
import { ShieldCheck, Plus, Edit3, KeyRound } from 'lucide-react';
import api from '../services/api';
import { formatDate } from '../utils/format';
import Modal from '../components/Modal';

export default function UsersSecurityPage() {
  const [users, setUsers] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    username: '',
    full_name: '',
    email: '',
    role: 'cajero',
    password: '',
    active: true,
  });

  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '' });
  const [pwdMsg, setPwdMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const loadUsers = async () => {
    try {
      const { data } = await api.get('/auth/users');
      setUsers(data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({ username: '', full_name: '', email: '', role: 'cajero', password: '', active: true });
    setModalOpen(true);
  };

  const openEdit = (u) => {
    setEditing(u);
    setForm({
      username: u.username,
      full_name: u.full_name,
      email: u.email,
      role: u.role,
      password: '',
      active: u.active,
    });
    setModalOpen(true);
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/auth/users/${editing.id}`, form);
      } else {
        await api.post('/auth/users', form);
      }
      setModalOpen(false);
      loadUsers();
    } catch (err) {
      alert(err.response?.data?.error || 'Error al guardar usuario');
    } finally {
      setSaving(false);
    }
  };

  const handleChangeOwnPassword = async (e) => {
    e.preventDefault();
    setPwdMsg('');
    try {
      const { data } = await api.put('/auth/change-password', pwdForm);
      setPwdMsg(data.message);
      setPwdForm({ currentPassword: '', newPassword: '' });
    } catch (err) {
      setPwdMsg(err.response?.data?.error || 'No se pudo actualizar la contraseña');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-stone-900 tracking-tight">Seguridad y Usuarios</h1>
          <p className="text-sm text-stone-500">Control de acceso por roles (Admin, Cajero, Almacén) y contraseñas.</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold self-start cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Nuevo Usuario</span>
        </button>
      </div>

      {/* Users Table */}
      <div className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-stone-500 text-xs uppercase">
              <tr>
                <th className="text-left px-4 py-3">Usuario</th>
                <th className="text-left px-4 py-3">Nombre</th>
                <th className="text-left px-4 py-3">Correo</th>
                <th className="text-center px-4 py-3">Rol</th>
                <th className="text-center px-4 py-3">Estado</th>
                <th className="text-left px-4 py-3">Creado</th>
                <th className="text-right px-4 py-3">Editar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-stone-50">
                  <td className="px-4 py-3 font-bold text-stone-900">@{u.username}</td>
                  <td className="px-4 py-3 font-medium text-stone-800">{u.full_name}</td>
                  <td className="px-4 py-3 text-stone-600 text-xs">{u.email}</td>
                  <td className="px-4 py-3 text-center">
                    <span
                      className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${
                        u.role === 'admin'
                          ? 'bg-rose-100 text-rose-800'
                          : u.role === 'cajero'
                          ? 'bg-indigo-50 text-indigo-800'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span
                      className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        u.active ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-200 text-stone-600'
                      }`}
                    >
                      {u.active ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-stone-500">{formatDate(u.created_at)}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => openEdit(u)}
                      className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Own Password Change */}
      <div className="bg-white rounded-2xl border border-stone-200 p-6 max-w-xl">
        <div className="flex items-center gap-2 mb-4">
          <KeyRound className="w-5 h-5 text-rose-700" />
          <h2 className="text-base font-bold text-stone-900">Cambiar Mi Contraseña</h2>
        </div>
        {pwdMsg && (
          <div className="mb-4 p-3 rounded-xl bg-stone-100 text-xs font-semibold text-stone-800">{pwdMsg}</div>
        )}
        <form onSubmit={handleChangeOwnPassword} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Contraseña Actual</label>
            <input
              type="password"
              required
              value={pwdForm.currentPassword}
              onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Nueva Contraseña (mín. 6 caracteres)</label>
            <input
              type="password"
              required
              minLength={6}
              value={pwdForm.newPassword}
              onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold cursor-pointer"
          >
            Actualizar Contraseña
          </button>
        </form>
      </div>

      {/* User Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Editar Usuario @${editing.username}` : 'Crear Nuevo Usuario'}
        size="sm"
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          {!editing && (
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">Usuario *</label>
              <input
                required
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Nombre Completo *</label>
            <input
              required
              value={form.full_name}
              onChange={(e) => setForm({ ...form, full_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Correo Electrónico *</label>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">Rol</label>
            <select
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm bg-white"
            >
              <option value="admin">Administrador</option>
              <option value="cajero">Cajero / Ventas</option>
              <option value="almacen">Almacén / Inventarios</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-700 mb-1">
              {editing ? 'Nueva Contraseña (dejar vacío para mantener)' : 'Contraseña *'}
            </label>
            <input
              type="password"
              required={!editing}
              minLength={editing ? 0 : 6}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-stone-200 text-sm"
            />
          </div>
          {editing && (
            <label className="flex items-center gap-2 text-sm text-stone-700">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })}
              />
              <span>Usuario activo</span>
            </label>
          )}
          <div className="flex justify-end gap-2 pt-2">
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
              Guardar
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
