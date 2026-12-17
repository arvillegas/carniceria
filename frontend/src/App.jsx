import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { VoiceAgentProvider } from './context/VoiceAgentContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import PosSalesPage from './pages/PosSalesPage';
import ProductsInventoryPage from './pages/ProductsInventoryPage';
import CustomersPage from './pages/CustomersPage';
import ReportsProjectionsPage from './pages/ReportsProjectionsPage';
import EmployeesPayrollPage from './pages/EmployeesPayrollPage';
import ExpensesPage from './pages/ExpensesPage';
import SuppliersPage from './pages/SuppliersPage';
import PaymentsPage from './pages/PaymentsPage';
import UsersSecurityPage from './pages/UsersSecurityPage';
import OffersPage from './pages/OffersPage';

function ProtectedRoute({ children, adminOnly = false }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <div className="w-10 h-10 border-4 border-rose-200 border-t-rose-700 rounded-full animate-spin" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && user.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <VoiceAgentProvider>
          <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="ventas" element={<PosSalesPage />} />
            <Route path="productos" element={<ProductsInventoryPage />} />
            <Route path="ofertas" element={<OffersPage />} />
            <Route path="clientes" element={<CustomersPage />} />
            <Route path="reportes" element={<ReportsProjectionsPage />} />
            <Route path="empleados" element={<EmployeesPayrollPage />} />
            <Route path="gastos" element={<ExpensesPage />} />
            <Route path="proveedores" element={<SuppliersPage />} />
            <Route path="pagos" element={<PaymentsPage />} />
            <Route
              path="seguridad"
              element={
                <ProtectedRoute adminOnly>
                  <UsersSecurityPage />
                </ProtectedRoute>
              }
            />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </VoiceAgentProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}
