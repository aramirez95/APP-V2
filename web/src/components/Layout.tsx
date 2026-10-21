import { Link, Outlet } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

export function Layout() {
  const { user, cerrarSesion } = useAuth();
  return (
    <>
      <header className="barra">
        <Link to="/tablero" className="marca">
          LBS
        </Link>
        <div className="barra-usuario">
          {user?.rol === 'superadmin' && <Link to="/usuarios">Usuarios</Link>}
          <span>{user?.nombre}</span>
          <button type="button" className="btn-secundario" onClick={cerrarSesion}>
            Cerrar sesión
          </button>
        </div>
      </header>
      <Outlet />
    </>
  );
}
