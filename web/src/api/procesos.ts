import { descargar, request } from './client';
import type { Filtros, ListaProcesos, ModoImportacion, Proceso, ResultadoImportacion } from './types';
import type { Tipo } from '../lib/tipos';

export function listarProcesos(
  token: string,
  tipo: Tipo,
  filtros: Filtros,
  pagina: { limit: number; offset: number },
  signal?: AbortSignal,
) {
  const p = new URLSearchParams();
  for (const campo of ['radicado', 'nombre', 'identificacion', 'jurisdiccion', 'clasificacion', 'estado'] as const) {
    const v = filtros[campo].trim();
    if (v !== '') p.set(campo, v);
  }
  if (filtros.mios) p.set('mios', 'true');
  p.set('limit', String(pagina.limit));
  p.set('offset', String(pagina.offset));
  return request<ListaProcesos>(`/procesos/${tipo}?${p}`, { token, signal });
}

export function importarExcel(token: string, archivo: File, modo: ModoImportacion) {
  const body = new FormData();
  body.append('archivo', archivo);
  return request<ResultadoImportacion>(`/procesos/importar?modo=${modo}`, { method: 'POST', body, token });
}

const ruta = (tipo: Tipo, radicado: string) => `/procesos/${tipo}/${encodeURIComponent(radicado)}`;

export type CuerpoProceso = ReturnType<typeof import('../lib/formulario').cuerpoProceso>;

export const obtenerProceso = (token: string, tipo: Tipo, radicado: string, signal?: AbortSignal) =>
  request<Proceso>(ruta(tipo, radicado), { token, signal });

export const crearProceso = (token: string, tipo: Tipo, body: CuerpoProceso) =>
  request<Proceso>(`/procesos/${tipo}`, { method: 'POST', body, token });

export const actualizarProceso = (token: string, tipo: Tipo, radicado: string, body: CuerpoProceso) =>
  request<Proceso>(ruta(tipo, radicado), { method: 'PUT', body, token });

export const eliminarProceso = (token: string, tipo: Tipo, radicado: string) =>
  request<null>(ruta(tipo, radicado), { method: 'DELETE', token });

/** Descarga el informe secretarial (.docx) del proceso. */
export const descargarInformeSecretarial = (token: string, tipo: Tipo, radicado: string) =>
  descargar(`${ruta(tipo, radicado)}/informe-secretarial`, token, `informe-secretarial-${radicado.replace(/[^\w-]+/g, '_')}.docx`);

export interface DatosOficio {
  numero: string;
  asunto: string;
  contenido: string;
}

/** Genera y descarga el oficio (.docx) de un proceso civil con el asunto y el contenido indicados. */
export const descargarOficio = (token: string, radicado: string, datos: DatosOficio) =>
  descargar(`${ruta('civil', radicado)}/oficio`, token, `oficio-${radicado.replace(/[^\w-]+/g, '_')}.docx`, {
    method: 'POST',
    body: datos,
  });
