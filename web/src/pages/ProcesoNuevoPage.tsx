import { Link, Navigate, useParams } from 'react-router-dom';
import { ETIQUETA_TIPO, esTipo } from '../lib/tipos';

// Marcador de posición: el formulario de creación se implementa en una fase posterior.
export function ProcesoNuevoPage() {
  const { tipo } = useParams();
  if (!tipo || !esTipo(tipo)) return <Navigate to="/tablero" replace />;
  return (
    <main className="contenido">
      <h1>Nuevo registro {ETIQUETA_TIPO[tipo].toLowerCase()}</h1>
      <p className="muted">El formulario de creación estará disponible en la siguiente fase.</p>
      <Link className="btn-enlace" to="/tablero">
        ← Volver al tablero
      </Link>
    </main>
  );
}
