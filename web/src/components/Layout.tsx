import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { contarPendientes } from '../api/admin';
import { useAuth } from '../auth/AuthContext';
import { useApi } from '../hooks/useApi';
import { MINUTOS_LIMITE } from '../auth/inactividad';
import { useInactividad } from '../auth/useInactividad';
import { ETIQUETA_ROL, puedeModificar } from '../lib/permisos';
import { ETIQUETA_TIPO, TIPOS } from '../lib/tipos';
import { Icono } from './Icono';

const ICONO_TIPO = { civil: 'civil', penal: 'penal', tutela: 'tutela' } as const;

function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1]![0] : '')).toUpperCase() || '?';
}

/** Aviso de cuentas por aprobar (solo administradores). */
function Avisos() {
  const pendientes = useApi((signal) => contarPendientes(signal), []);
  const n = pendientes.data ?? 0;
  return (
    <Link
      to="/usuarios"
      className="boton-icono"
      aria-label={n > 0 ? `${n} cuenta${n === 1 ? '' : 's'} por aprobar` : 'Sin cuentas por aprobar'}
      title={n > 0 ? `${n} cuenta${n === 1 ? '' : 's'} por aprobar` : 'Sin cuentas por aprobar'}
    >
      <Icono nombre="campana" />
      {n > 0 && <span className="insignia">{n > 9 ? '9+' : n}</span>}
    </Link>
  );
}

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Aviso previo al cierre por inactividad; el botón (o cualquier actividad) lo descarta. */
function AvisoInactividad({ restante, seguir }: { restante: number; seguir: () => void }) {
  const boton = useRef<HTMLButtonElement>(null);
  useEffect(() => boton.current?.focus(), []);
  return (
    <div className="aviso-inactividad" role="alertdialog" aria-labelledby="inactividad-titulo" aria-describedby="inactividad-texto">
      <p id="inactividad-titulo" className="aviso-inactividad-titulo">
        ¿Sigues ahí?
      </p>
      <p id="inactividad-texto">
        Por seguridad, tu sesión se cerrará en <strong>{mmss(restante)}</strong> tras {MINUTOS_LIMITE} minutos sin
        actividad. Lo que no hayas guardado se perderá.
      </p>
      <button ref={boton} type="button" onClick={seguir}>
        Seguir conectado
      </button>
    </div>
  );
}

export function Layout() {
  const { user, cerrarSesion } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [expandida, setExpandida] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const esAdmin = user?.rol === 'superadmin';
  const modifica = puedeModificar(user?.rol);
  const { restante, seguir } = useInactividad(() => cerrarSesion('inactividad'));

  // En móvil la barra lateral se superpone: se cierra al navegar.
  useEffect(() => setExpandida(false), [location.pathname]);

  function buscar(e: FormEvent) {
    e.preventDefault();
    const v = busqueda.trim();
    navigate(v ? `/tablero?radicado=${encodeURIComponent(v)}` : '/tablero');
  }

  return (
    <div className={`marco${expandida ? ' marco-expandido' : ''}`}>
      <a className="saltar" href="#contenido">
        Ir al contenido
      </a>

      <nav className="lateral" aria-label="Principal">
        <button
          type="button"
          className="lateral-menu"
          aria-expanded={expandida}
          aria-label={expandida ? 'Contraer menú' : 'Expandir menú'}
          onClick={() => setExpandida((v) => !v)}
        >
          <Icono nombre="menu" />
        </button>
        <NavLink to="/tablero" className="lateral-item" title="Tablero">
          <Icono nombre="inicio" />
          <span className="lateral-texto">Tablero</span>
        </NavLink>
        {modifica && (
        <div className="lateral-grupo">
          <span className="lateral-titulo">Crear registro</span>
          {TIPOS.map((t) => (
            <NavLink key={t} to={`/registros/${t}/nuevo`} className={`lateral-item tipo-${t}`} title={`Nuevo ${ETIQUETA_TIPO[t].toLowerCase()}`}>
              <Icono nombre={ICONO_TIPO[t]} />
              <span className="lateral-texto">Nuevo {ETIQUETA_TIPO[t].toLowerCase()}</span>
            </NavLink>
          ))}
        </div>
        )}
        {modifica && (
          <NavLink to="/estados" className="lateral-item" title="Estados civiles">
            <Icono nombre="estado" />
            <span className="lateral-texto">Estados</span>
          </NavLink>
        )}
        <NavLink to="/bancos" className="lateral-item" title="Bancos">
          <Icono nombre="banco" />
          <span className="lateral-texto">Bancos</span>
        </NavLink>
        {esAdmin && (
          <NavLink to="/usuarios" className="lateral-item" title="Usuarios">
            <Icono nombre="usuarios" />
            <span className="lateral-texto">Usuarios</span>
          </NavLink>
        )}
        <span className="lateral-pie">{new Date().getFullYear()}</span>
      </nav>
      {expandida && <div className="lateral-velo" onClick={() => setExpandida(false)} aria-hidden="true" />}

      <div className="principal">
        <header className="barra">
          <button
            type="button"
            className="barra-menu boton-icono"
            aria-label="Abrir menú"
            aria-expanded={expandida}
            onClick={() => setExpandida(true)}
          >
            <Icono nombre="menu" />
          </button>
          <Link to="/tablero" className="marca" aria-label="LBS, ir al tablero">
            <span className="marca-logo" aria-hidden="true">
              L
            </span>
            <span className="marca-texto">LBS</span>
          </Link>

          <form className="buscador" role="search" onSubmit={buscar}>
            <label htmlFor="buscar-radicado" className="solo-lector">
              Buscar por radicado
            </label>
            <input
              id="buscar-radicado"
              type="search"
              placeholder="Buscar radicado"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
            <button type="submit" className="buscador-boton" aria-label="Buscar radicado">
              <Icono nombre="buscar" tamano={18} />
            </button>
          </form>

          <div className="barra-acciones">
            {esAdmin && <Avisos />}
            <details className="ayuda-menu">
              <summary className="boton-icono" aria-label="Ayuda" title="Ayuda">
                <Icono nombre="ayuda" />
              </summary>
              <div className="ayuda-panel">
                <p>
                  <strong>Buscar:</strong> escribe el radicado completo o una parte, por ejemplo el año y el consecutivo
                  (2005 00025).
                </p>
                <p>
                  <strong>Colores:</strong> verde es civil, coral es penal y ámbar es tutela.
                </p>
                <p>
                  <strong>Excel:</strong> «Exportar Excel» descarga lo que muestran los filtros
                  {modifica ? '; «Carga masiva» importa un archivo con las hojas CIVIL, GARANTIAS Y CONOCIMIENTO y TUTELAS.' : '.'}
                  {!modifica && ' Con tu perfil solo ves los procesos que buscas (por radicado, nombre o identificación).'}
                </p>
              </div>
            </details>
            <Link to="/cuenta" className="cuenta-enlace" title="Mi cuenta: cambiar contraseña" aria-label="Mi cuenta">
              <span className="avatar" aria-hidden="true">
                {iniciales(user?.nombre ?? '')}
              </span>
              <span className="usuario">
                <span className="usuario-nombre">{user?.nombre}</span>
                <span className="usuario-rol">{user ? ETIQUETA_ROL[user.rol] : ''}</span>
              </span>
            </Link>
            <button type="button" className="boton-salir" onClick={() => cerrarSesion()} title="Cerrar sesión">
              <Icono nombre="salir" tamano={18} />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </header>
        <div id="contenido">
          <Outlet />
        </div>
        {restante !== null && <AvisoInactividad key="aviso" restante={restante} seguir={seguir} />}
      </div>
    </div>
  );
}
