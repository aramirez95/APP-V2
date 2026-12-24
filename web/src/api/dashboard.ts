import { rpc } from './client';
import { filtrosRpc } from './procesos';
import type { Catalogos, Filtros } from './types';
import { Contador, SIN_CLASIFICACION, SIN_DATO, SIN_SUBCLASIFICACION, construirResumen, type FilaAgrupada } from '../lib/resumen';
import type { Tipo } from '../lib/tipos';

/**
 * Conteos agrupados de todos los tipos con los filtros del tablero (los mismos que los listados).
 * Se piden todos los tipos para que las pestañas muestren su total aunque estén desactivadas;
 * el tablero se queda con las filas de los tipos activos.
 */
export function obtenerFilasResumen(filtros: Filtros, signal?: AbortSignal): Promise<FilaAgrupada[]> {
  return rpc<FilaAgrupada[]>('resumen_procesos', { p_filtros: filtrosRpc(filtros) }, signal);
}

/** Valores existentes para los filtros y los formularios (unificando mayúsculas y tildes). */
export async function obtenerCatalogos(signal?: AbortSignal): Promise<Catalogos> {
  const [filas, clasificaciones, subclasificaciones, autos] = await Promise.all([
    rpc<FilaAgrupada[]>('resumen_procesos', {}, signal),
    rpc<{ valor: string | null; total: number }[]>('clasificaciones_procesos', {}, signal),
    rpc<{ valor: string | null; total: number }[]>('subclasificaciones_procesos', {}, signal),
    rpc<{ valor: string | null; total: number }[]>('autos_seguir_adelante_procesos', {}, signal),
  ]);
  const r = construirResumen(filas, 'todos');
  const c = new Contador(SIN_CLASIFICACION);
  for (const f of clasificaciones) c.sumar(f.valor, f.total);
  const sc = new Contador(SIN_SUBCLASIFICACION);
  for (const f of subclasificaciones) sc.sumar(f.valor, f.total);
  const au = new Contador(SIN_DATO);
  for (const f of autos) au.sumar(f.valor, f.total);
  return {
    estados: r.porEstado.map((e) => e.estado),
    jurisdicciones: r.porJurisdiccion.map((j) => j.jurisdiccion),
    clasificaciones: c.lista().map((x) => x.etiqueta),
    subclasificaciones: sc.lista().map((x) => x.etiqueta),
    autosSeguirAdelante: au.lista().map((x) => x.etiqueta),
  };
}

/** Procesos por año de radicación (el año sale del propio radicado), de los tipos y filtros del tablero. */
export function obtenerPorAnio(
  tipos: Tipo[],
  filtros: Filtros,
  signal?: AbortSignal,
): Promise<{ anio: number; total: number }[]> {
  return rpc<{ anio: number; total: number }[]>(
    'procesos_por_anio',
    { p_tipos: tipos, p_filtros: filtrosRpc(filtros) },
    signal,
  );
}
