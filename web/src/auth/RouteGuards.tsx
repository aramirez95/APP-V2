import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';

/** Solo para usuarios con sesión; si no, envía a /ingresar. */
export function RequireAuth() {
  const { token } = useAuth();
  const location = useLocation();
  if (!token) return <Navigate to="/ingresar" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Para /ingresar y /registro: si ya hay sesión, va al tablero. */
export function PublicOnly() {
  const { token } = useAuth();
  if (token) return <Navigate to="/tablero" replace />;
  return <Outlet />;
}

/** Solo superadmin; el resto vuelve al tablero. */
export function RequireSuperadmin() {
  const { user } = useAuth();
  if (user?.rol !== 'superadmin') return <Navigate to="/tablero" replace />;
  return <Outlet />;
}
