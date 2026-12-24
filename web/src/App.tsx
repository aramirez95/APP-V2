import { Navigate, Route, Routes } from 'react-router-dom';
import { PublicOnly, RequireAuth, RequireModificar, RequireSuperadmin } from './auth/RouteGuards';
import { Layout } from './components/Layout';
import { BancosPage } from './pages/BancosPage';
import { CuentaPage } from './pages/CuentaPage';
import { EstadosPage } from './pages/EstadosPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { ProcesoEditarPage } from './pages/ProcesoEditarPage';
import { ProcesoNuevoPage } from './pages/ProcesoNuevoPage';
import { ProcesoVerPage } from './pages/ProcesoVerPage';
import { RegisterPage } from './pages/RegisterPage';
import { UsuariosPage } from './pages/UsuariosPage';

export function App() {
  return (
    <Routes>
      <Route element={<PublicOnly />}>
        <Route path="/ingresar" element={<LoginPage />} />
        <Route path="/registro" element={<RegisterPage />} />
      </Route>
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route path="/cuenta" element={<CuentaPage />} />
          <Route path="/tablero" element={<DashboardPage />} />
          <Route path="/bancos" element={<BancosPage />} />
          <Route element={<RequireModificar />}>
            <Route path="/estados" element={<EstadosPage />} />
            <Route path="/registros/:tipo/nuevo" element={<ProcesoNuevoPage />} />
            <Route path="/registros/:tipo/:radicado/editar" element={<ProcesoEditarPage />} />
          </Route>
          <Route path="/registros/:tipo/:radicado" element={<ProcesoVerPage />} />
          <Route element={<RequireSuperadmin />}>
            <Route path="/usuarios" element={<UsuariosPage />} />
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/tablero" replace />} />
    </Routes>
  );
}
