import type { Filtros } from './types';

/** Filtros del tablero tal como los esperan las funciones SQL (buscar_procesos, resumen_procesos, procesos_por_anio). */
export function filtrosRpc(filtros: Filtros): Record<string, string | boolean> {
  const f: Record<string, string | boolean> = {};
  for (const campo of ['radicado', 'nombre', 'identificacion', 'jurisdiccion', 'clasificacion', 'subclasificacion', 'auto_seguir_adelante', 'estado'] as const) {
    const v = filtros[campo].trim();
    if (v !== '') f[campo] = v;
  }
  if (filtros.mios) f.mios = true;
  return f;
}
