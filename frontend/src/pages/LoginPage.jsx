import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, User, AlertCircle, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import SupremaLogo from '../components/SupremaLogo';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin123');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(username, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || 'No se pudo iniciar sesión. Verifica tus credenciales.');
    } finally {
      setSubmitting(false);
    }
  };

  const quickFill = (u, p) => {
    setUsername(u);
    setPassword(p);
    setError('');
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#050505] via-[#121110] to-[#1F1608] p-4">
      <div className="w-full max-w-md">
        {/* Header Brand Medallion matching reference logo */}
        <div className="flex flex-col items-center text-center mb-7">
          <SupremaLogo size="lg" dark showText={false} showSealText />
          <h1 className="text-2xl font-black text-white uppercase tracking-wider mt-4">
            Carnicería{' '}
            <span className="bg-gradient-to-r from-[#FDE073] via-[#E5A93C] to-[#C8841E] bg-clip-text text-transparent">
              Suprema
            </span>
          </h1>
          <p className="text-[#E5A93C]/85 text-[11px] font-bold uppercase tracking-[0.25em] mt-1">
            Sistema Integral de Gestión
          </p>
        </div>

        {/* Card */}
        <div className="bg-[#111110] rounded-3xl shadow-2xl shadow-black/70 p-7 sm:p-8 border border-[#E5A93C]/35 text-white">
          <h2 className="text-xl font-extrabold text-white mb-1">Iniciar Sesión</h2>
          <p className="text-sm text-stone-400 mb-6">Ingresa tus credenciales para acceder al panel.</p>

          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-red-950/70 border border-red-500/40 flex items-center gap-2.5 text-sm text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-[#E5A93C] uppercase tracking-wide mb-1.5">
                Usuario o Correo
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#1A1918] border border-stone-700 text-white focus:border-[#E5A93C] focus:ring-2 focus:ring-[#E5A93C]/25 outline-none text-sm transition"
                  placeholder="admin"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#E5A93C] uppercase tracking-wide mb-1.5">
                Contraseña
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#1A1918] border border-stone-700 text-white focus:border-[#E5A93C] focus:ring-2 focus:ring-[#E5A93C]/25 outline-none text-sm transition"
                  placeholder="••••••••"
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-[#F5C84C] via-[#E5A93C] to-[#C8841E] hover:from-[#FDE073] hover:to-[#E5A93C] disabled:opacity-60 text-[#080808] font-black text-sm flex items-center justify-center gap-2 shadow-lg shadow-black/50 transition cursor-pointer mt-2"
            >
              <span>{submitting ? 'Verificando...' : 'Entrar al Sistema'}</span>
              {!submitting && <ArrowRight className="w-4 h-4 stroke-[2.5]" />}
            </button>
          </form>

          {/* Demo Access Shortcuts */}
          <div className="mt-6 pt-5 border-t border-stone-800">
            <p className="text-xs font-bold text-stone-500 uppercase tracking-wider mb-2.5 text-center">
              Accesos rápidos por rol
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => quickFill('admin', 'admin123')}
                className="px-2.5 py-2 rounded-xl bg-[#1A1918] border border-stone-700 hover:border-[#E5A93C] hover:text-[#FDE073] text-xs font-bold text-stone-300 transition cursor-pointer"
              >
                Admin
              </button>
              <button
                type="button"
                onClick={() => quickFill('cajero', 'cajero123')}
                className="px-2.5 py-2 rounded-xl bg-[#1A1918] border border-stone-700 hover:border-[#E5A93C] hover:text-[#FDE073] text-xs font-bold text-stone-300 transition cursor-pointer"
              >
                Cajero
              </button>
              <button
                type="button"
                onClick={() => quickFill('almacen', 'almacen123')}
                className="px-2.5 py-2 rounded-xl bg-[#1A1918] border border-stone-700 hover:border-[#E5A93C] hover:text-[#FDE073] text-xs font-bold text-stone-300 transition cursor-pointer"
              >
                Almacén
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
