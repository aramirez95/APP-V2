import { useState } from 'react';
import { Link } from 'react-router-dom';
import { reasignarProcesos, type UsuarioAdmin } from '../api/admin';
import { eliminarProceso, listarProcesos } from '../api/procesos';
import { ApiError } from '../api/client';
import type { Filtros, Parte, Proceso } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Estado } from './Estado';
import { InformePanel } from './InformePanel';
import { OficioPanel } from './OficioPanel';
import { PertenenciaPanel } from './PertenenciaPanel';
import { SentenciaPanel } from './SentenciaPanel';
import { OficioBancosPanel } from './OficioBancosPanel';
import { esEjecutivoSingular } from '../lib/documentos/texto-bancos';
import { Radicado } from './Radicado';
import { ConAyuda } from './ConAyuda';
import { Reasignar } from './Reasignar';
import { useApi } from '../hooks/useApi';
import { mensajeDeCarga } from '../lib/errores';
import { esPertenencia } from '../lib/documentos/texto-pertenencia';
import { puedeModificar } from '../lib/permisos';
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
  /** Solo administradores: todas las cuentas. Activa la columna Responsable y la reasignación. */
  equipo?: UsuarioAdmin[];
  /** Tras reasignar (los totales "a tu cargo" del tablero cambian). */
  onReasignado?: () => void;
}

const plural = (n: number) => `${n} proceso${n === 1 ? '' : 's'}`;

/** Listado paginado de un tipo de proceso. Se reinicia (key) al cambiar los filtros. */
export function TipoSeccion({ tipo, filtros, recarga, equipo, onReasignado }: Props) {
  const { token, user } = useAuth();
  const [pagina, setPagina] = useState(0);
  const [confirmando, setConfirmando] = useState<number | null>(null);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);
  const [oficioDe, setOficioDe] = useState<Proceso | null>(null);
  const [informeDe, setInformeDe] = useState<Proceso | null>(null);
  const [pertenenciaDe, setPertenenciaDe] = useState<Proceso | null>(null);
  const [sentenciaDe, setSentenciaDe] = useState<Proceso | null>(null);
  const [bancosDe, setBancosDe] = useState<Proceso | null>(null);
  const [seleccion, setSeleccion] = useState<string[]>([]);
  const [verReasignar, setVerReasignar] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const admin = equipo !== undefined;
  const nombreDe = new Map(equipo?.map((u) => [u.id, u.nombre]));
  const destinos = (equipo ?? []).filter((u) => u.estado === 'aprobado');
  const { data, error, cargando, recargar } = useApi(
    (signal) => listarProcesos(tipo, filtros, { limit: POR_PAGINA, offset: pagina * POR_PAGINA }, signal),
    [tipo, filtros, pagina, recarga],
  );

  const modifica = puedeModificar(user?.rol);
  const puedeEditar = (_p: Proceso) => modifica;

  /** La selección es de la página visible: al cambiar de página se vacía. */
  function irAPagina(n: number) {
    setPagina(n);
    setSeleccion([]);
    setVerReasignar(false);
  }
  const visibles = data?.items.map((p) => p.radicado) ?? [];
  const todos = visibles.length > 0 && visibles.every((r) => seleccion.includes(r));
  const alternar = (r: string) => setSeleccion((s) => (s.includes(r) ? s.filter((x) => x !== r) : [...s, r]));

  async function reasignar(destino: UsuarioAdmin) {
    setErrorEliminar(null);
    setAviso(null);
    try {
      const n = await reasignarProcesos(tipo, seleccion, destino.id);
      const pedidos = seleccion.length;
      setSeleccion([]);
      setVerReasignar(false);
      setAviso(
        n === pedidos
          ? `${plural(n)} reasignado${n === 1 ? '' : 's'} a ${destino.nombre}.`
          : `${plural(n)} reasignado${n === 1 ? '' : 's'} a ${destino.nombre}; ${plural(pedidos - n)} ya estaba${pedidos - n === 1 ? '' : 'n'} a su cargo.`,
      );
      recargar();
      onReasignado?.();
    } catch (err) {
      setErrorEliminar(`No se pudo reasignar: ${err instanceof ApiError ? err.message : mensajeDeCarga(err as Error)}`);
    }
  }

  async function eliminar(p: Proceso) {
    setErrorEliminar(null);
    try {
      await eliminarProceso(tipo, p.radicado);
      setConfirmando(null);
      // Si era el último de la página, retrocede para no quedar en una página vacía.
      if (data && data.items.length === 1 && pagina > 0) irAPagina(pagina - 1);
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

  function abrirInforme(p: Proceso) {
    setErrorEliminar(null);
    setOficioDe(null);
    setPertenenciaDe(null);
    setSentenciaDe(null);
    setBancosDe(null);
    setInformeDe(p);
  }

  const total = data?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  return (
    <section className={`tipo-seccion tipo-${tipo}`} aria-labelledby={`titulo-${tipo}`}>
      <header className="tipo-cabecera">
        <div>
          <h2 id={`titulo-${tipo}`}>{ETIQUETA_TIPO[tipo]}</h2>
          <p className="muted">
            {DESCRIPCION_TIPO[tipo]}. {data ? `${total} resultado${total === 1 ? '' : 's'}` : 'Cargando…'}
          </p>
        </div>
        {modifica && (
          <Link className="btn-enlace btn-discreto" to={`/registros/${tipo}/nuevo`}>
            + Nuevo registro {ETIQUETA_TIPO[tipo].toLowerCase()}
          </Link>
        )}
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
          {aviso && (
            <div role="status" className="aviso">
              {aviso}
            </div>
          )}
          {admin && seleccion.length > 0 && (
            <div className="barra-seleccion" role="region" aria-label={`Selección ${ETIQUETA_TIPO[tipo]}`}>
              {verReasignar ? (
                <Reasignar
                  descripcion={seleccion.length === 1 ? `el proceso ${seleccion[0]}` : plural(seleccion.length)}
                  destinos={destinos}
                  onReasignar={reasignar}
                  onCancelar={() => setVerReasignar(false)}
                />
              ) : (
                <>
                  <span>
                    {seleccion.length} seleccionado
                    {seleccion.length === 1 ? '' : 's'}
                  </span>
                  <button type="button" className="btn-compacto" onClick={() => setVerReasignar(true)}>
                    Reasignar seleccionados
                  </button>
                  <button type="button" className="btn-secundario" onClick={() => setSeleccion([])}>
                    Quitar selección
                  </button>
                </>
              )}
            </div>
          )}
          {pertenenciaDe && (
            <PertenenciaPanel key={pertenenciaDe.id} proceso={pertenenciaDe} onCerrar={() => setPertenenciaDe(null)} />
          )}
          {bancosDe && <OficioBancosPanel key={bancosDe.id} proceso={bancosDe} onCerrar={() => setBancosDe(null)} />}
          {sentenciaDe && (
            <SentenciaPanel key={sentenciaDe.id} proceso={sentenciaDe} onCerrar={() => setSentenciaDe(null)} />
          )}
          {informeDe && (
            <InformePanel key={informeDe.id} token={token!} proceso={informeDe} onCerrar={() => setInformeDe(null)} />
          )}
          {oficioDe && (
            <OficioPanel key={oficioDe.id} token={token!} proceso={oficioDe} onCerrar={() => setOficioDe(null)} />
          )}
          <div className="tabla-scroll" aria-busy={cargando}>
            <table>
              <thead>
                <tr>
                  {admin && (
                    <th className="celda-check">
                      <input
                        type="checkbox"
                        aria-label={`Seleccionar todos los procesos ${ETIQUETA_TIPO[tipo].toLowerCase()} de esta página`}
                        checked={todos}
                        disabled={visibles.length === 0}
                        onChange={() => setSeleccion(todos ? [] : visibles)}
                      />
                    </th>
                  )}
                  <th>Radicado</th>
                  <th>Estado</th>
                  <th>Jurisdicción</th>
                  <th>Clasificación</th>
                  <th>Partes</th>
                  {admin && <th>Responsable</th>}
                  <th>Actualizado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {data?.items.map((p) => (
                  <tr key={p.id} className={seleccion.includes(p.radicado) ? 'fila-seleccionada' : undefined}>
                    {admin && (
                      <td className="celda-check">
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar ${p.radicado}`}
                          checked={seleccion.includes(p.radicado)}
                          onChange={() => alternar(p.radicado)}
                        />
                      </td>
                    )}
                    <td className="celda-radicado">
                      <Radicado valor={p.radicado} />
                    </td>
                    <td>
                      <Estado valor={p.estado} />
                    </td>
                    <td>{p.jurisdiccion ?? '—'}</td>
                    <td>{p.clasificacion ?? '—'}</td>
                    <td className="celda-partes">{resumenPartes(p.partes)}</td>
                    {admin && (
                      <td>
                        {p.user_id ? (
                          (nombreDe.get(p.user_id) ?? 'Cuenta eliminada')
                        ) : (
                          <span className="muted">Sin asignar</span>
                        )}
                      </td>
                    )}
                    <td className="celda-fecha">{fecha(p.updated_at)}</td>
                    <td className="celda-acciones">
                      <div className="acciones-proceso">
                        <ConAyuda texto="Abre el informe secretarial de este proceso para revisar o editar su texto y descargarlo en Word.">
                          <button
                            type="button"
                            className="accion accion-informe"
                            aria-label={`Informe secretarial ${p.radicado}`}
                            onClick={() => abrirInforme(p)}
                          >
                            Informe
                          </button>
                        </ConAyuda>
                        {tipo === 'civil' && esPertenencia(p) && (
                          <ConAyuda texto="Genera de una vez los cinco oficios del registro de la sentencia (ORIP, IGAC y Catastro) y, si lo pides, el acta de la audiencia, en un .zip.">
                            <button
                              type="button"
                              className="accion accion-oficio"
                              aria-label={`Registro sentencia ${p.radicado}`}
                              onClick={() => {
                                setInformeDe(null);
                                setOficioDe(null);
                                setPertenenciaDe(null);
                                setBancosDe(null);
                                setSentenciaDe(p);
                              }}
                            >
                              Registro sentencia
                            </button>
                          </ConAyuda>
                        )}
                        {tipo === 'civil' && !esPertenencia(p) && (
                          <ConAyuda texto="Redacta un oficio en Word con el número, el asunto y el contenido que indiques.">
                            <button
                              type="button"
                              className="accion accion-oficio"
                              aria-label={`Oficio ${p.radicado}`}
                              onClick={() => {
                                setInformeDe(null);
                                setPertenenciaDe(null);
                                setSentenciaDe(null);
                                setBancosDe(null);
                                setOficioDe(p);
                              }}
                            >
                              Oficio
                            </button>
                          </ConAyuda>
                        )}
                        {esEjecutivoSingular(p) && (
                          <ConAyuda texto="Genera el oficio que comunica el embargo de dineros a los bancos que elijas, cada uno con su correo.">
                            <button
                              type="button"
                              className="accion accion-oficio"
                              aria-label={`Oficio Bancos ${p.radicado}`}
                              onClick={() => {
                                setInformeDe(null);
                                setOficioDe(null);
                                setPertenenciaDe(null);
                                setSentenciaDe(null);
                                setBancosDe(p);
                              }}
                            >
                              Oficio Bancos
                            </button>
                          </ConAyuda>
                        )}
                        {esPertenencia(p) && (
                          <ConAyuda texto="Genera de una vez los seis oficios de pertenencia de este proceso (Tierras, Víctimas, Notariado, IGAC, Catastro y ORIP) en un .zip.">
                            <button
                              type="button"
                              className="accion accion-oficio"
                              aria-label={`Registra Admisorio ${p.radicado}`}
                              onClick={() => {
                                setInformeDe(null);
                                setOficioDe(null);
                                setSentenciaDe(null);
                                setBancosDe(null);
                                setPertenenciaDe(p);
                              }}
                            >
                              Registra Admisorio
                            </button>
                          </ConAyuda>
                        )}
                        {admin && (
                          <ConAyuda texto="Pasa este proceso a otra persona del despacho; desde entonces será quien pueda modificarlo.">
                            <button
                              type="button"
                              className="accion accion-reasignar"
                              aria-label={`Reasignar ${p.radicado}`}
                              onClick={() => {
                                setAviso(null);
                                setSeleccion([p.radicado]);
                                setVerReasignar(true);
                              }}
                            >
                              Reasignar
                            </button>
                          </ConAyuda>
                        )}
                        {confirmando !== p.id && (
                          <ConAyuda texto="Muestra todos los datos del proceso y sus partes, sin posibilidad de modificarlos.">
                            <Link
                              className="accion"
                              to={`/registros/${tipo}/${encodeURIComponent(p.radicado)}`}
                              aria-label={`Ver ${p.radicado}`}
                            >
                              Ver
                            </Link>
                          </ConAyuda>
                        )}
                        {!puedeEditar(p) ? (
                          <ConAyuda texto="Tu perfil permite consultar los procesos, no modificarlos.">
                            <span className="solo-lectura" tabIndex={0}>
                              Solo lectura
                            </span>
                          </ConAyuda>
                        ) : confirmando === p.id ? (
                          <span role="group" aria-label={`Confirmar eliminación de ${p.radicado}`}>
                            ¿Eliminar?
                            <button type="button" className="btn-peligro" onClick={() => eliminar(p)}>
                              Sí, eliminar
                            </button>
                            <button type="button" className="accion" onClick={() => setConfirmando(null)}>
                              No
                            </button>
                          </span>
                        ) : (
                          <>
                            <ConAyuda texto="Abre el formulario para corregir los datos del proceso y sus partes.">
                              <Link
                                className="accion accion-modificar"
                                to={`/registros/${tipo}/${encodeURIComponent(p.radicado)}/editar`}
                                aria-label={`Modificar ${p.radicado}`}
                              >
                                Modificar
                              </Link>
                            </ConAyuda>
                            <ConAyuda texto="Borra el proceso y sus partes. Te pedirá confirmación; no se puede deshacer.">
                              <button
                                type="button"
                                className="accion accion-eliminar"
                                aria-label={`Eliminar ${p.radicado}`}
                                onClick={() => setConfirmando(p.id)}
                              >
                                Eliminar
                              </button>
                            </ConAyuda>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {data && data.items.length === 0 && (
                  <tr>
                    <td colSpan={admin ? 9 : 7} className="vacio">
                      {modifica
                        ? `No hay procesos ${ETIQUETA_TIPO[tipo].toLowerCase()} con estos filtros.`
                        : `No hay procesos ${ETIQUETA_TIPO[tipo].toLowerCase()} que coincidan con tu búsqueda.`}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {total > POR_PAGINA && (
            <nav className="paginacion" aria-label={`Paginación ${ETIQUETA_TIPO[tipo]}`}>
              <button
                type="button"
                className="btn-secundario"
                disabled={pagina === 0}
                onClick={() => irAPagina(pagina - 1)}
              >
                Anterior
              </button>
              <span>
                Página {pagina + 1} de {paginas}
              </span>
              <button
                type="button"
                className="btn-secundario"
                disabled={pagina + 1 >= paginas}
                onClick={() => irAPagina(pagina + 1)}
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
