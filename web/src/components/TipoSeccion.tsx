import { useState } from 'react';
import { Link } from 'react-router-dom';
import { descargarInformeSecretarial, eliminarProceso, listarProcesos } from '../api/procesos';
import { ApiError } from '../api/client';
import type { Filtros, Parte, Proceso } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { OficioPanel } from './OficioPanel';
import { useApi } from '../hooks/useApi';
import { mensajeDeCarga } from '../lib/errores';
import { DESCRIPCION_TIPO, ETIQUETA_TIPO, type Tipo } from '../lib/tipos';

const POR_PAGINA = 20;

function resumenPartes(partes: Parte[]): string {
  const nombres = partes.map((p) => p.nombre).filter((n): n is string => !!n);
  if (nombres.length === 0) return '—';
  const [a, b] = nombres;
  return nombres.length > 2 ? `${a}, ${b} y ${nombres.length - 2} más` : nombres.join(', ');
}

function fecha(s: string): string {
  return s.slice(0, 10);
}

interface Props {
  tipo: Tipo;
  filtros: Filtros;
  /** Cambia tras una importación para forzar la recarga. */
  recarga: number;
}

/** Listado paginado de un tipo de proceso. Se reinicia (key) al cambiar los filtros. */
export function TipoSeccion({ tipo, filtros, recarga }: Props) {
  const { token, user } = useAuth();
  const [pagina, setPagina] = useState(0);
  const [confirmando, setConfirmando] = useState<number | null>(null);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);
  const [generando, setGenerando] = useState<number | null>(null);
  const [oficioDe, setOficioDe] = useState<Proceso | null>(null);
  const { data, error, cargando, recargar } = useApi(
    (token, signal) => listarProcesos(token, tipo, filtros, { limit: POR_PAGINA, offset: pagina * POR_PAGINA }, signal),
    [tipo, filtros, pagina, recarga],
  );

  const puedeEditar = (p: Proceso) => p.user_id === null || p.user_id === user?.id;

  async function eliminar(p: Proceso) {
    setErrorEliminar(null);
    try {
      await eliminarProceso(token!, tipo, p.radicado);
      setConfirmando(null);
      // Si era el último de la página, retrocede para no quedar en una página vacía.
      if (data && data.items.length === 1 && pagina > 0) setPagina(pagina - 1);
      else recargar();
    } catch (err) {
      setConfirmando(null);
      setErrorEliminar(
        err instanceof ApiError && err.status === 403
          ? `No puedes eliminar el proceso ${p.radicado}: pertenece a otro usuario.`
          : `No se pudo eliminar el proceso ${p.radicado}.`,
      );
    }
  }

  async function generarInforme(p: Proceso) {
    setErrorEliminar(null);
    setGenerando(p.id);
    try {
      await descargarInformeSecretarial(token!, tipo, p.radicado);
    } catch (err) {
      setErrorEliminar(`No se pudo generar el informe de ${p.radicado}: ${mensajeDeCarga(err as Error)}`);
    } finally {
      setGenerando(null);
    }
  }

  const total = data?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  return (
    <section className="tipo-seccion" aria-labelledby={`titulo-${tipo}`}>
      <header className="tipo-cabecera">
        <div>
          <h2 id={`titulo-${tipo}`}>{ETIQUETA_TIPO[tipo]}</h2>
          <p className="muted">
            {DESCRIPCION_TIPO[tipo]} · {data ? `${total} resultado${total === 1 ? '' : 's'}` : 'cargando…'}
          </p>
        </div>
        <Link className="btn-enlace" to={`/registros/${tipo}/nuevo`}>
          + Nuevo registro {ETIQUETA_TIPO[tipo].toLowerCase()}
        </Link>
      </header>

      {error ? (
        <div role="alert" className="error-general">
          No se pudieron cargar los procesos {ETIQUETA_TIPO[tipo].toLowerCase()}: {mensajeDeCarga(error)}{' '}
          <button type="button" className="btn-enlace-inline" onClick={recargar}>
            Reintentar
          </button>
        </div>
      ) : (
        <>
          {errorEliminar && (
            <div role="alert" className="error-general">
              {errorEliminar}
            </div>
          )}
          {oficioDe && <OficioPanel key={oficioDe.id} token={token!} proceso={oficioDe} onCerrar={() => setOficioDe(null)} />}
          <div className="tabla-scroll" aria-busy={cargando}>
            <table>
              <thead>
                <tr>
                  <th>Radicado</th>
                  <th>Estado</th>
                  <th>Jurisdicción</th>
                  <th>Clasificación</th>
                  <th>Partes</th>
                  <th>Actualizado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {data?.items.map((p) => (
                  <tr key={p.id}>
                    <td className="radicado">{p.radicado}</td>
                    <td>{p.estado ?? '—'}</td>
                    <td>{p.jurisdiccion ?? '—'}</td>
                    <td>{p.clasificacion ?? '—'}</td>
                    <td>{resumenPartes(p.partes)}</td>
                    <td>{fecha(p.updated_at)}</td>
                    <td className="celda-acciones">
                      <button
                        type="button"
                        className="btn-secundario"
                        aria-label={`Informe secretarial ${p.radicado}`}
                        disabled={generando === p.id}
                        onClick={() => generarInforme(p)}
                      >
                        {generando === p.id ? 'Generando…' : 'Informe'}
                      </button>{' '}
                      {tipo === 'civil' && (
                        <>
                          <button
                            type="button"
                            className="btn-secundario"
                            aria-label={`Oficio ${p.radicado}`}
                            onClick={() => setOficioDe(p)}
                          >
                            Oficio
                          </button>{' '}
                        </>
                      )}
                      {!puedeEditar(p) ? (
                        <span className="muted">Solo lectura</span>
                      ) : confirmando === p.id ? (
                        <span role="group" aria-label={`Confirmar eliminación de ${p.radicado}`}>
                          ¿Eliminar?{' '}
                          <button type="button" className="btn-peligro" onClick={() => eliminar(p)}>
                            Sí, eliminar
                          </button>{' '}
                          <button type="button" className="btn-secundario" onClick={() => setConfirmando(null)}>
                            No
                          </button>
                        </span>
                      ) : (
                        <>
                          <Link
                            className="btn-enlace"
                            to={`/registros/${tipo}/${encodeURIComponent(p.radicado)}/editar`}
                            aria-label={`Modificar ${p.radicado}`}
                          >
                            Modificar
                          </Link>{' '}
                          <button
                            type="button"
                            className="btn-secundario"
                            aria-label={`Eliminar ${p.radicado}`}
                            onClick={() => setConfirmando(p.id)}
                          >
                            Eliminar
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {data && data.items.length === 0 && (
                  <tr>
                    <td colSpan={7} className="vacio">
                      No hay procesos {ETIQUETA_TIPO[tipo].toLowerCase()} con estos filtros.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {total > POR_PAGINA && (
            <nav className="paginacion" aria-label={`Paginación ${ETIQUETA_TIPO[tipo]}`}>
              <button type="button" className="btn-secundario" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>
                Anterior
              </button>
              <span>
                Página {pagina + 1} de {paginas}
              </span>
              <button
                type="button"
                className="btn-secundario"
                disabled={pagina + 1 >= paginas}
                onClick={() => setPagina(pagina + 1)}
              >
                Siguiente
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
