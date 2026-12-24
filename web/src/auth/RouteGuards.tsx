import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { puedeModificar } from '../lib/permisos';
import { useAuth } from './AuthContext';

function Cargando() {
  return (
    <main className="contenido">
      <p className="muted">Cargando…</p>
    </main>
  );
}

/** Solo para usuarios con sesión; si no, envía a /ingresar. */
export function RequireAuth() {
  const { user, cargando, errorConexion, reintentar } = useAuth();
  const location = useLocation();
  if (cargando) return <Cargando />;
  if (errorConexion) {
    return (
      <main className="contenido">
        <div role="alert" className="error-general">
          No se pudo conectar con el servidor.{' '}
          <button type="button" className="btn-enlace-inline" onClick={reintentar}>
            Reintentar
          </button>
        </div>
      </main>
    );
  }
  if (!user) return <Navigate to="/ingresar" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/** Para /ingresar y /registro: si ya hay sesión, va al tablero. */
export function PublicOnly() {
  const { user, cargando } = useAuth();
  if (cargando) return <Cargando />;
  if (user) return <Navigate to="/tablero" replace />;
  return <Outlet />;
}

/** Crear y modificar procesos: administrador y funcionario; quien solo consulta vuelve al tablero. */
export function RequireModificar() {
  const { user } = useAuth();
  if (!puedeModificar(user?.rol)) return <Navigate to="/tablero" replace />;
  return <Outlet />;
}

/** Solo superadmin (rol leído de la base al abrir la app); el resto vuelve al tablero. */
export function RequireSuperadmin() {
  const { user } = useAuth();
  if (user?.rol !== 'superadmin') return <Navigate to="/tablero" replace />;
  return <Outlet />;
}
