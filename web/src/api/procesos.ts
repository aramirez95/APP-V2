import { ApiError, descargar, request, rpc } from './client';
import type { Filtros, ListaProcesos, ModoImportacion, Proceso, ResultadoImportacion } from './types';
import type { Tipo } from '../lib/tipos';
import { filtrosRpc } from './filtros';
import * as navegador from './documentos';

// Datos: directamente con Supabase (funciones SQL con RLS).
// Excel y Word: por defecto se generan en el navegador (./documentos). Con VITE_DOCUMENTOS=api se vuelve a la
// API Express con el token del usuario (rollback; ver docs/MIGRACION-API.md). El modo se lee en cada llamada.
const viaApi = () => import.meta.env.VITE_DOCUMENTOS === 'api';

export { filtrosRpc };

export async function listarProcesos(
  tipo: Tipo,
  filtros: Filtros,
  pagina: { limit: number; offset: number },
  signal?: AbortSignal,
): Promise<ListaProcesos> {
  const r = await rpc<{ total: number; items: Proceso[] }>(
    'buscar_procesos',
    { p_tipo: tipo, p_filtros: filtrosRpc(filtros), p_limit: pagina.limit, p_offset: pagina.offset },
    signal,
  );
  return { tipo, ...r, ...pagina };
}

export type CuerpoProceso = ReturnType<typeof import('../lib/formulario').cuerpoProceso>;

export async function obtenerProceso(tipo: Tipo, radicado: string, signal?: AbortSignal): Promise<Proceso> {
  const p = await rpc<Proceso | null>('obtener_proceso', { p_tipo: tipo, p_radicado: radicado }, signal);
  if (!p) throw new ApiError(404, 'Proceso no encontrado');
  return p;
}

export const crearProceso = (tipo: Tipo, body: CuerpoProceso) =>
  rpc<Proceso>('guardar_proceso', { p_tipo: tipo, p_proceso: body });

export const actualizarProceso = (tipo: Tipo, radicado: string, body: CuerpoProceso) =>
  rpc<Proceso>('guardar_proceso', { p_tipo: tipo, p_proceso: body, p_radicado: radicado });

export async function eliminarProceso(tipo: Tipo, radicado: string): Promise<void> {
  const n = await rpc<number>('eliminar_procesos', { p_tipo: tipo, p_radicados: [radicado] });
  if (n === 0) throw new ApiError(404, 'Proceso no encontrado');
}

export function importarExcel(token: string, archivo: File, modo: ModoImportacion) {
  if (!viaApi()) return navegador.importarDesdeExcel(archivo, modo);
  const body = new FormData();
  body.append('archivo', archivo);
  return request<ResultadoImportacion>(`/procesos/importar?modo=${modo}`, { method: 'POST', body, token });
}

const ruta = (tipo: Tipo, radicado: string) => `/procesos/${tipo}/${encodeURIComponent(radicado)}`;

/** Descarga el informe secretarial (.docx) del proceso. */
export const descargarInformeSecretarial = (token: string, tipo: Tipo, radicado: string, cuerpo?: string) =>
  !viaApi()
    ? navegador.informeSecretarial(tipo, radicado, cuerpo)
    : descargar(
        `${ruta(tipo, radicado)}/informe-secretarial`,
        token,
        `informe-secretarial-${radicado.replace(/[^\w-]+/g, '_')}.docx`,
        cuerpo === undefined ? undefined : { method: 'POST', body: { cuerpo } },
      );

export type DatosOficio = navegador.DatosOficio;

/** Genera y descarga (.zip) los seis oficios de un proceso civil de pertenencia. Siempre en el navegador. */
export const descargarOficiosPertenencia = navegador.oficiosPertenencia;

/** Genera y descarga (.zip) los oficios del registro de la sentencia de un proceso de pertenencia. Siempre en el navegador. */
export const descargarOficiosSentencia = navegador.oficiosSentencia;

/** Genera y descarga (.docx) el oficio de embargo a bancos de un proceso ejecutivo singular. Siempre en el navegador. */
export const descargarOficioBancos = navegador.oficioBancos;

/** Genera y descarga el oficio (.docx) de un proceso civil con el asunto y el contenido indicados. */
export const descargarOficio = (token: string, radicado: string, datos: DatosOficio) =>
  !viaApi()
    ? navegador.oficioCivil(radicado, datos)
    : descargar(`${ruta('civil', radicado)}/oficio`, token, `oficio-${radicado.replace(/[^\w-]+/g, '_')}.docx`, {
        method: 'POST',
        body: datos,
      });

/** Descarga en Excel los procesos con los filtros actuales (un solo tipo o todos). */
export function exportarExcel(token: string, filtros: Filtros, tipo?: Tipo) {
  if (!viaApi()) return navegador.exportarAExcel(filtros, tipo);
  const p = new URLSearchParams();
  for (const campo of ['radicado', 'nombre', 'identificacion', 'jurisdiccion', 'clasificacion', 'subclasificacion', 'auto_seguir_adelante', 'estado'] as const) {
    const v = filtros[campo].trim();
    if (v !== '') p.set(campo, v);
  }
  if (filtros.mios) p.set('mios', 'true');
  if (tipo) p.set('tipo', tipo);
  const q = p.toString();
  return descargar(`/procesos/exportar${q ? `?${q}` : ''}`, token, `procesos-${tipo ?? 'todos'}.xlsx`);
}
