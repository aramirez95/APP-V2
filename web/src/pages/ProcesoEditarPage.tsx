import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { actualizarProceso, obtenerProceso } from '../api/procesos';
import { obtenerCatalogos } from '../api/dashboard';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { ProcesoForm } from '../components/ProcesoForm';
import { useApi } from '../hooks/useApi';
import { mensajeDeCarga } from '../lib/errores';
import { cuerpoProceso, valoresIniciales } from '../lib/formulario';
import { ETIQUETA_TIPO, esTipo } from '../lib/tipos';

/** Modifica un proceso existente; nunca crea uno nuevo (si no existe, informa y no muestra el formulario). */
export function ProcesoEditarPage() {
  const { tipo, radicado } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const valido = !!tipo && esTipo(tipo) && !!radicado;
  const proceso = useApi(
    (signal) => (valido ? obtenerProceso(tipo as 'civil', radicado!, signal) : Promise.reject(new Error('Ruta inválida'))),
    [tipo, radicado],
  );
  const catalogos = useApi((signal) => obtenerCatalogos(signal), []);
  if (!valido || !esTipo(tipo)) return <Navigate to="/tablero" replace />;

  const ajeno = proceso.data && proceso.data.user_id !== null && proceso.data.user_id !== user?.id;
  const noExiste = proceso.error instanceof ApiError && proceso.error.status === 404;

  return (
    <main className={`contenido contenido-angosto tipo-${tipo}`}>
      <h1>Modificar registro {ETIQUETA_TIPO[tipo].toLowerCase()}</h1>
      <p>
        <Link className="btn-enlace" to="/tablero">
          ← Volver al tablero
        </Link>
      </p>
      {proceso.cargando && <p className="muted">Cargando…</p>}
      {proceso.error && (
        <div role="alert" className="error-general">
          {noExiste ? 'El proceso no existe o ya fue eliminado.' : `No se pudo cargar el proceso: ${mensajeDeCarga(proceso.error)}`}
        </div>
      )}
      {ajeno && (
        <div role="alert" className="error-general">
          No puedes modificar este proceso: pertenece a otro usuario.
        </div>
      )}
      {proceso.data && !ajeno && (
        <ProcesoForm
          key={`${tipo}|${proceso.data.radicado}`}
          tipo={tipo}
          modo="editar"
          inicial={valoresIniciales(tipo, proceso.data)}
          catalogos={catalogos.data}
          onEnviar={async (v) => {
            await actualizarProceso(tipo, proceso.data!.radicado, cuerpoProceso(tipo, v));
            navigate('/tablero');
          }}
        />
      )}
    </main>
  );
}
