import { rpc } from './client';
import { filtrosRpc } from './procesos';
import type { Catalogos, Filtros } from './types';
import { Contador, SIN_CLASIFICACION, SIN_JURISDICCION, SIN_DATO, SIN_SUBCLASIFICACION, construirResumen, type FilaAgrupada } from '../lib/resumen';
import type { Tipo } from '../lib/tipos';

/**
 * Conteos agrupados de todos los tipos con los filtros del tablero (los mismos que los listados).
 * Se piden todos los tipos para que las pestañas muestren su total aunque estén desactivadas;
 * el tablero se queda con las filas de los tipos activos.
 */
export function obtenerFilasResumen(filtros: Filtros, signal?: AbortSignal): Promise<FilaAgrupada[]> {
  return rpc<FilaAgrupada[]>('resumen_procesos', { p_filtros: filtrosRpc(filtros) }, signal);
}

interface FilaCombinacion {
  jurisdiccion: string | null;
  clasificacion: string | null;
  subclasificacion: string | null;
  total: number;
}

/** Valores existentes para los filtros y los formularios (unificando mayúsculas y tildes). */
export async function obtenerCatalogos(signal?: AbortSignal): Promise<Catalogos> {
  const [filas, clasificaciones, subclasificaciones, autos, combos] = await Promise.all([
    rpc<FilaAgrupada[]>('resumen_procesos', {}, signal),
    rpc<{ valor: string | null; total: number }[]>('clasificaciones_procesos', {}, signal),
    rpc<{ valor: string | null; total: number }[]>('subclasificaciones_procesos', {}, signal),
    rpc<{ valor: string | null; total: number }[]>('autos_seguir_adelante_procesos', {}, signal),
    // Si la función aún no existe en la base, los filtros siguen funcionando, solo que sin cascada.
    rpc<FilaCombinacion[]>('combinaciones_procesos', {}, signal).catch((e: unknown) => {
      if (signal?.aborted) throw e;
      return [] as FilaCombinacion[];
    }),
  ]);
  const r = construirResumen(filas, 'todos');
  const c = new Contador(SIN_CLASIFICACION);
  for (const f of clasificaciones) c.sumar(f.valor, f.total);
  const sc = new Contador(SIN_SUBCLASIFICACION);
  for (const f of subclasificaciones) sc.sumar(f.valor, f.total);
  const au = new Contador(SIN_DATO);
  for (const f of autos) au.sumar(f.valor, f.total);
  const j = new Contador(SIN_JURISDICCION);
  for (const f of combos) j.sumar(f.jurisdiccion, f.total);
  const etiquetas = (cont: Contador) => new Map(cont.lista().map((x) => [x.etiqueta.toLocaleLowerCase('es'), x.etiqueta]));
  const [eJ, eC, eS] = [etiquetas(j), etiquetas(c), etiquetas(sc)];
  const canon = (m: Map<string, string>, v: string | null, vacio: string) => {
    const t = (v ?? '').trim() || vacio;
    return m.get(t.toLocaleLowerCase('es')) ?? t;
  };
  const vistos = new Set<string>();
  const combinaciones: Catalogos['combinaciones'] = [];
  for (const f of combos) {
    const x = {
      jurisdiccion: canon(eJ, f.jurisdiccion, SIN_JURISDICCION),
      clasificacion: canon(eC, f.clasificacion, SIN_CLASIFICACION),
      subclasificacion: canon(eS, f.subclasificacion, SIN_SUBCLASIFICACION),
    };
    const k = JSON.stringify(x);
    if (!vistos.has(k)) {
      vistos.add(k);
      combinaciones.push(x);
    }
  }
  return {
    combinaciones,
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
