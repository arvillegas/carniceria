import { useState, useRef, useEffect, useCallback } from 'react';
import { NavLink, Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Users,
  TrendingUp,
  UserCheck,
  Receipt,
  Truck,
  CreditCard,
  ShieldCheck,
  Bell,
  Menu,
  X,
  LogOut,
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Mic,
  MicOff,
  Tag,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useVoiceAgent } from '../context/VoiceAgentContext';
import { formatNumber } from '../utils/format';
import SupremaLogo from './SupremaLogo';
import SupremaVoiceDock from './SupremaVoiceDock';

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/ventas', label: 'Punto de Venta', icon: ShoppingCart },
  { to: '/productos', label: 'Inventario', icon: Package },
  { to: '/ofertas', label: 'Ofertas', icon: Tag },
  { to: '/clientes', label: 'Clientes', icon: Users },
  { to: '/reportes', label: 'Reportes y Proyecciones', icon: TrendingUp },
  { to: '/empleados', label: 'Empleados y Nóminas', icon: UserCheck },
  { to: '/gastos', label: 'Gastos', icon: Receipt },
  { to: '/proveedores', label: 'Proveedores', icon: Truck },
  { to: '/pagos', label: 'Pagos', icon: CreditCard },
  { to: '/seguridad', label: 'Seguridad', icon: ShieldCheck, adminOnly: true },
];

export default function Layout() {
  const { user, logout, lowStockAlerts } = useAuth();
  const { voiceStatus, expectingSlot, armedRemainingMs, startMicrophone, setPanelOpen } = useVoiceAgent();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const alertsRef = useRef(null);

  // Horizontal top nav scroll state
  const navScrollRef = useRef(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateNavScrollButtons = useCallback(() => {
    const el = navScrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = navScrollRef.current;
    if (!el) return;
    updateNavScrollButtons();
    const ro = new ResizeObserver(updateNavScrollButtons);
    ro.observe(el);
    window.addEventListener('resize', updateNavScrollButtons);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateNavScrollButtons);
    };
  }, [updateNavScrollButtons, user?.role]);

  // Keep active tab scrolled into view when route changes
  useEffect(() => {
    const el = navScrollRef.current;
    if (!el) return;
    const activeLink = el.querySelector('[aria-current="page"]');
    if (activeLink) {
      activeLink.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
    const timer = setTimeout(updateNavScrollButtons, 250);
    return () => clearTimeout(timer);
  }, [location.pathname, updateNavScrollButtons]);

  const scrollNavBy = (delta) => {
    const el = navScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleNavWheel = (e) => {
    const el = navScrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      updateNavScrollButtons();
    }
  };

  useEffect(() => {
    const handler = (e) => {
      if (alertsRef.current && !alertsRef.current.contains(e.target)) {
        setAlertsOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const visibleNavItems = navItems.filter((item) => !item.adminOnly || user?.role === 'admin');

  const roleLabels = {
    admin: 'Administrador',
    cajero: 'Cajero',
    almacen: 'Almacén',
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F5F0]">
      {/* Sticky Top Header + Top Menu */}
      <header className="sticky top-0 z-30 shadow-lg shadow-black/20 no-print">
        {/* Tier 1: Pure Black Brand Bar with Metallic Gold Accents */}
        <div className="bg-[#080808] text-white border-b border-[#E5A93C]/30">
          <div className="w-full px-3 sm:px-5 lg:px-7 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="md:hidden p-2 rounded-xl text-[#F5C84C] hover:bg-white/10 transition cursor-pointer"
                aria-label="Abrir menú"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
              <Link to="/" className="hover:opacity-95 transition">
                <SupremaLogo size="sm" dark />
              </Link>
            </div>

            <div className="flex items-center gap-2 sm:gap-3">
              {/* Suprema Voice Agent Trigger Button */}
              <button
                type="button"
                onClick={() => {
                  if (voiceStatus === 'off') {
                    startMicrophone('armed');
                    setPanelOpen(true);
                  } else {
                    setPanelOpen(true);
                  }
                }}
                title="Agente de Voz Suprema"
                className={`relative inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs sm:text-sm font-bold transition cursor-pointer ${
                  voiceStatus === 'armed'
                    ? 'bg-gradient-to-r from-[#F5C84C] to-[#D18D24] border-[#FDE073] text-[#080808] shadow-md shadow-[#E5A93C]/30'
                    : voiceStatus === 'active'
                    ? 'bg-[#E5A93C]/20 border-[#F5C84C] text-[#FDE073] shadow-md shadow-[#E5A93C]/20'
                    : voiceStatus === 'standby'
                    ? 'bg-white/10 border-[#E5A93C]/50 text-[#F5C84C]'
                    : 'bg-white/5 border-white/15 text-stone-200 hover:border-[#E5A93C]/60 hover:text-[#FDE073]'
                }`}
              >
                {voiceStatus === 'active' || voiceStatus === 'armed' ? (
                  <span className="relative flex h-2.5 w-2.5">
                    <span
                      className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                        voiceStatus === 'armed' ? 'bg-[#080808]' : 'bg-[#F5C84C]'
                      }`}
                    />
                    <span
                      className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                        voiceStatus === 'armed' ? 'bg-[#080808]' : 'bg-[#FDE073]'
                      }`}
                    />
                  </span>
                ) : null}
                {voiceStatus === 'off' ? (
                  <MicOff className="w-4 h-4 text-[#E5A93C]" />
                ) : (
                  <Mic className={`w-4 h-4 ${voiceStatus === 'armed' ? 'text-[#080808]' : 'text-[#FDE073]'}`} />
                )}
                <span className="hidden sm:inline">
                  {expectingSlot
                    ? 'Suprema · Esperando...'
                    : voiceStatus === 'armed'
                    ? `Suprema · ${Math.ceil(armedRemainingMs / 1000)}s`
                    : voiceStatus === 'active'
                    ? 'Suprema Activa'
                    : voiceStatus === 'standby'
                    ? 'Suprema · Espera'
                    : 'Suprema Voz'}
                </span>
              </button>

              {/* Quick POS Gold CTA */}
              <button
                onClick={() => navigate('/ventas')}
                className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 rounded-xl bg-gradient-to-r from-[#F5C84C] via-[#E5A93C] to-[#C8841E] hover:from-[#FDE073] hover:to-[#E5A93C] text-[#080808] text-xs sm:text-sm font-black shadow-md shadow-black/40 transition cursor-pointer"
              >
                <ShoppingCart className="w-4 h-4 stroke-[2.5]" />
                <span className="hidden sm:inline">Nueva Venta</span>
              </button>

              {/* Low-Stock Alerts Dropdown */}
              <div className="relative" ref={alertsRef}>
                <button
                  onClick={() => setAlertsOpen((v) => !v)}
                  className={`relative p-2.5 rounded-xl border transition cursor-pointer ${
                    lowStockAlerts.length > 0
                      ? 'bg-[#E5A93C]/15 border-[#E5A93C]/60 text-[#FDE073] hover:bg-[#E5A93C]/25'
                      : 'bg-white/5 border-white/15 text-stone-300 hover:bg-white/10'
                  }`}
                  title="Alertas de falta de productos"
                >
                  <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
                  {lowStockAlerts.length > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-[#E5A93C] text-[#080808] text-[11px] font-black flex items-center justify-center ring-2 ring-[#080808]">
                      {lowStockAlerts.length}
                    </span>
                  )}
                </button>

                {alertsOpen && (
                  <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden z-50 text-stone-900">
                    <div className="px-4 py-3 bg-[#121212] border-b border-[#E5A93C]/40 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-[#F5C84C]" />
                        <h4 className="text-sm font-bold text-white">Alertas de Falta de Productos</h4>
                      </div>
                      <span className="text-xs font-black px-2 py-0.5 rounded-full bg-[#E5A93C] text-[#080808]">
                        {lowStockAlerts.length}
                      </span>
                    </div>
                    <div className="max-h-80 overflow-y-auto divide-y divide-stone-100">
                      {lowStockAlerts.length === 0 ? (
                        <p className="p-5 text-sm text-stone-500 text-center">
                          Todos los productos tienen stock suficiente.
                        </p>
                      ) : (
                        lowStockAlerts.map((item) => (
                          <div key={item.id} className="px-4 py-3 hover:bg-stone-50 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-stone-900 truncate">{item.name}</p>
                              <p className="text-xs text-stone-500">
                                {item.main_group} · {item.supplier_name || 'Sin proveedor'}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="inline-block px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 text-xs font-bold">
                                {formatNumber(item.stock)} {item.unit}
                              </span>
                              <p className="text-[11px] text-stone-400 mt-0.5">
                                Mín: {formatNumber(item.min_stock)} {item.unit}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="p-3 bg-stone-50 border-t border-stone-100">
                      <button
                        onClick={() => {
                          setAlertsOpen(false);
                          navigate('/productos?low_stock=true');
                        }}
                        className="w-full py-2.5 px-3 rounded-xl bg-[#0A0A0A] hover:bg-[#1E1D1B] text-[#F5C84C] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <span>Ver inventario y reabastecer</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* User Pill & Logout */}
              <div className="flex items-center gap-2 pl-2 sm:pl-3 border-l border-white/15">
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#F5C84C] to-[#B8731C] flex items-center justify-center text-xs font-black text-[#080808] ring-1 ring-[#FDE073]/50">
                  {user?.full_name?.charAt(0)?.toUpperCase() || 'U'}
                </div>
                <div className="hidden lg:block leading-tight">
                  <p className="text-xs font-bold text-white max-w-[160px] truncate">{user?.full_name}</p>
                  <p className="text-[10px] text-[#E5A93C] font-bold uppercase tracking-wide">
                    {roleLabels[user?.role] || user?.role}
                  </p>
                </div>
                <button
                  onClick={handleLogout}
                  title="Cerrar sesión"
                  className="p-2 rounded-xl text-stone-300 hover:text-[#FDE073] hover:bg-white/10 transition cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Tier 2: Horizontal Top Navigation Bar with Left/Right Scroll Controls */}
        <nav className="hidden md:block bg-[#151514] border-b-2 border-[#E5A93C]/50 relative">
          <div className="w-full px-3 sm:px-5 lg:px-7 relative flex items-center">
            {/* Left scroll button */}
            {canScrollLeft && (
              <div className="absolute left-0 inset-y-0 z-10 flex items-center pl-2 pr-6 bg-gradient-to-r from-[#151514] via-[#151514]/95 to-transparent pointer-events-none">
                <button
                  type="button"
                  onClick={() => scrollNavBy(-260)}
                  aria-label="Desplazar menú a la izquierda"
                  className="pointer-events-auto w-8 h-8 rounded-full bg-[#080808] hover:bg-[#E5A93C] text-[#F5C84C] hover:text-[#080808] border border-[#E5A93C]/70 shadow-lg flex items-center justify-center transition cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>
            )}

            <div
              ref={navScrollRef}
              onScroll={updateNavScrollButtons}
              onWheel={handleNavWheel}
              className="flex items-center gap-1 py-1.5 overflow-x-auto no-scrollbar scroll-smooth w-full"
            >
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const showBadge = item.to === '/productos' && lowStockAlerts.length > 0;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs lg:text-sm whitespace-nowrap transition-all shrink-0 ${
                        isActive
                          ? 'bg-gradient-to-r from-[#F5C84C] via-[#E5A93C] to-[#D18D24] text-[#080808] font-extrabold shadow-sm'
                          : 'text-stone-300 hover:bg-white/8 hover:text-[#FDE073] font-semibold'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                    {showBadge && (
                      <span className="px-1.5 py-0.5 text-[10px] font-black rounded-full bg-[#080808] text-[#FDE073] ring-1 ring-[#E5A93C]/60">
                        {lowStockAlerts.length}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>

            {/* Right scroll button */}
            {canScrollRight && (
              <div className="absolute right-0 inset-y-0 z-10 flex items-center pr-2 pl-6 bg-gradient-to-l from-[#151514] via-[#151514]/95 to-transparent pointer-events-none">
                <button
                  type="button"
                  onClick={() => scrollNavBy(260)}
                  aria-label="Desplazar menú a la derecha"
                  className="pointer-events-auto w-8 h-8 rounded-full bg-[#080808] hover:bg-[#E5A93C] text-[#F5C84C] hover:text-[#080808] border border-[#E5A93C]/70 shadow-lg flex items-center justify-center transition cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>
            )}
          </div>
        </nav>

        {/* Mobile Dropdown Navigation Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-[#121211] border-b-2 border-[#E5A93C]/60 px-3 py-3 shadow-2xl">
            <div className="grid grid-cols-2 gap-1.5">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const showBadge = item.to === '/productos' && lowStockAlerts.length > 0;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition ${
                        isActive
                          ? 'bg-gradient-to-r from-[#F5C84C] to-[#D18D24] text-[#080808]'
                          : 'bg-white/5 text-stone-200 hover:bg-white/10'
                      }`
                    }
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {showBadge && (
                      <span className="px-1.5 py-0.5 text-[10px] font-black rounded-full bg-[#080808] text-[#FDE073]">
                        {lowStockAlerts.length}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* Full-Width Page Canvas */}
      <main className="flex-1 w-full px-3 sm:px-5 lg:px-7 py-5">
        <Outlet />
      </main>

      {/* Suprema Floating Voice Assistant */}
      <SupremaVoiceDock />
    </div>
  );
}
