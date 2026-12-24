import { Link, Navigate, useParams } from 'react-router-dom';
import { obtenerProceso } from '../api/procesos';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useApi } from '../hooks/useApi';
import { mensajeDeCarga } from '../lib/errores';
import { puedeModificar } from '../lib/permisos';
import { CAMPOS_PARTE, ESPEC, claveParte, valoresIniciales } from '../lib/formulario';
import { ETIQUETA_TIPO, esTipo } from '../lib/tipos';

const ETIQUETA_PARTE: Record<(typeof CAMPOS_PARTE)[number], string> = {
  tipo_identificacion: 'Tipo de identificación',
  identificacion: 'Número de identificación',
  tarjeta_profesional: 'Tarjeta profesional',
  nombre: 'Nombre completo',
  telefono: 'Teléfono',
  email: 'Email',
};

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="dato">
      <dt>{etiqueta}</dt>
      <dd>{valor.trim() !== '' ? valor : <span className="muted">—</span>}</dd>
    </div>
  );
}

/** Muestra un proceso en solo lectura: no ofrece ningún campo editable. */
export function ProcesoVerPage() {
  const { tipo, radicado } = useParams();
  const { user } = useAuth();
  const valido = !!tipo && esTipo(tipo) && !!radicado;
  const proceso = useApi(
    (signal) => (valido ? obtenerProceso(tipo as 'civil', radicado!, signal) : Promise.reject(new Error('Ruta inválida'))),
    [tipo, radicado],
  );
  if (!valido || !esTipo(tipo)) return <Navigate to="/tablero" replace />;

  const noExiste = proceso.error instanceof ApiError && proceso.error.status === 404;
  const esp = ESPEC[tipo];
  const v = proceso.data ? valoresIniciales(tipo, proceso.data) : null;
  const puedeEditar = !!proceso.data && puedeModificar(user?.rol);

  return (
    <main className={`contenido contenido-angosto tipo-${tipo}`}>
      <h1>Consultar registro {ETIQUETA_TIPO[tipo].toLowerCase()}</h1>
      <p>
        <Link className="btn-enlace" to="/tablero">
          ← Volver al tablero
        </Link>
        {puedeEditar && (
          <>
            {' · '}
            <Link className="btn-enlace" to={`/registros/${tipo}/${encodeURIComponent(radicado!)}/editar`}>
              Modificar
            </Link>
          </>
        )}
      </p>
      {proceso.cargando && <p className="muted">Cargando…</p>}
      {proceso.error && (
        <div role="alert" className="error-general">
          {noExiste ? 'El proceso no existe o ya fue eliminado.' : `No se pudo cargar el proceso: ${mensajeDeCarga(proceso.error)}`}
        </div>
      )}
      {v && (
        <div className="proceso-vista">
          <section className="grupo" aria-label="Datos del proceso">
            <h2>Datos del proceso</h2>
            <dl className="rejilla">
              <Dato etiqueta="Radicado" valor={v.radicado} />
              <Dato etiqueta="Estado" valor={v.estado} />
              <Dato etiqueta="Jurisdicción" valor={v.jurisdiccion} />
              <Dato etiqueta="Clasificación" valor={v.clasificacion} />
              <Dato etiqueta={tipo === 'tutela' ? 'Subclasificación / derechos' : 'Subclasificación'} valor={v.subclasificacion} />
              {esp.detalle.map((d) => (
                <Dato key={d.nombre} etiqueta={d.etiqueta} valor={v.detalle[d.nombre] ?? ''} />
              ))}
            </dl>
          </section>

          {esp.partes.map((g) => {
            const clave = claveParte(g);
            const p = v.partes[clave]!;
            const campos = CAMPOS_PARTE.filter((c) => c !== 'tarjeta_profesional' || g.tarjeta);
            const vacia = campos.every((c) => p[c] === '');
            return (
              <section className="grupo" key={clave} aria-label={g.etiqueta}>
                <h2>{g.etiqueta}</h2>
                {vacia ? (
                  <p className="muted">Sin datos</p>
                ) : (
                  <dl className="rejilla">
                    {campos.map((c) => (
                      <Dato key={c} etiqueta={ETIQUETA_PARTE[c]} valor={p[c]} />
                    ))}
                  </dl>
                )}
              </section>
            );
          })}

          <section className="grupo" aria-label="Observaciones">
            <h2>Observaciones</h2>
            <p className="dato-largo">{v.observaciones.trim() !== '' ? v.observaciones : <span className="muted">—</span>}</p>
          </section>
        </div>
      )}
    </main>
  );
}
