import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { crearProceso } from '../api/procesos';
import { obtenerCatalogos } from '../api/dashboard';
import { ProcesoForm } from '../components/ProcesoForm';
import { useApi } from '../hooks/useApi';
import { cuerpoProceso, valoresIniciales } from '../lib/formulario';
import { ETIQUETA_TIPO, esTipo } from '../lib/tipos';

/** La creación solo se alcanza desde los botones "Nuevo …" del tablero. */
export function ProcesoNuevoPage() {
  const { tipo } = useParams();
  const navigate = useNavigate();
  const catalogos = useApi((signal) => obtenerCatalogos(signal), []);
  if (!tipo || !esTipo(tipo)) return <Navigate to="/tablero" replace />;

  return (
    <main className={`contenido contenido-angosto tipo-${tipo}`}>
      <h1>Nuevo registro {ETIQUETA_TIPO[tipo].toLowerCase()}</h1>
      <p>
        <Link className="btn-enlace" to="/tablero">
          ← Volver al tablero
        </Link>
      </p>
      {/* key: al pasar de un tipo a otro desde el menú lateral, el formulario se reinicia con sus campos. */}
      <ProcesoForm
        key={tipo}
        tipo={tipo}
        modo="crear"
        inicial={valoresIniciales(tipo)}
        catalogos={catalogos.data}
        onEnviar={async (v) => {
          await crearProceso(tipo, cuerpoProceso(tipo, v));
          navigate('/tablero');
        }}
      />
    </main>
  );
}
