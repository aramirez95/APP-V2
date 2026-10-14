import { request } from './client';
import type { Filtros, ListaProcesos, ModoImportacion, ResultadoImportacion } from './types';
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
