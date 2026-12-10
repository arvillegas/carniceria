import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('carniceria_user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);
  const [lowStockAlerts, setLowStockAlerts] = useState([]);

  const refreshAlerts = useCallback(async () => {
    const token = localStorage.getItem('carniceria_token');
    if (!token) return;
    try {
      const { data } = await api.get('/products/alerts/low-stock');
      setLowStockAlerts(data);
    } catch {
      // ignore if unauthenticated
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem('carniceria_token');
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get('/auth/me')
      .then(({ data }) => {
        setUser(data.user);
        localStorage.setItem('carniceria_user', JSON.stringify(data.user));
        refreshAlerts();
      })
      .catch(() => {
        localStorage.removeItem('carniceria_token');
        localStorage.removeItem('carniceria_user');
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [refreshAlerts]);

  const login = async (username, password) => {
    const { data } = await api.post('/auth/login', { username, password });
    localStorage.setItem('carniceria_token', data.token);
    localStorage.setItem('carniceria_user', JSON.stringify(data.user));
    setUser(data.user);
    refreshAlerts();
    return data.user;
  };

  const logout = () => {
    localStorage.removeItem('carniceria_token');
    localStorage.removeItem('carniceria_user');
    setUser(null);
    setLowStockAlerts([]);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, lowStockAlerts, refreshAlerts }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
