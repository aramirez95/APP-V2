import type { Proceso } from './modelo';
import { partesFecha } from './texto-pertenencia';

// Estado civil: relación de providencias del día. Aparte de estados.ts para poder usarlo en la pantalla sin JSZip.

export interface ProvidenciaEstado {
  proceso: Proceso;
  /** Fecha de la providencia, AAAA-MM-DD. */
  fechaProvidencia: string;
  descripcion: string;
}

export interface DatosEstado {
  numero: number;
  /** Fecha del estado, AAAA-MM-DD. */
  fechaEstado: string;
  providencias: ProvidenciaEstado[];
}

/** "2026-08-26" → "26/08/2026". */
export function fechaDMA(iso: string): string {
  const f = partesFecha(iso);
  if (!f) throw new RangeError(`Fecha inválida: ${iso}`);
  return `${String(f.d).padStart(2, '0')}/${String(f.m).padStart(2, '0')}/${f.a}`;
}

/** Radicado como lo muestra el estado: 258754089001 2021 00212 00 (se deja tal cual si no tiene 21 o 23 dígitos). */
export function radicadoEstado(radicado: string): string {
  const d = radicado.replace(/\s+/g, '');
  if (!/^\d{21}(\d{2})?$/.test(d)) return radicado.trim();
  return `${d.slice(0, 12)} ${d.slice(12, 16)} ${d.slice(16, 21)} ${d.slice(21) || '00'}`;
}

const unir = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

/** Valores de la fila de un proceso en la tabla del estado. */
export function filaEstado(p: ProvidenciaEstado): Record<string, string> {
  const nombres = (rol: string) => p.proceso.partes.filter((x) => x.rol === rol && (x.nombre ?? '').trim() !== '').map((x) => x.nombre!.trim());
  return {
    radicado: radicadoEstado(p.proceso.radicado),
    clase: (p.proceso.subclasificacion ?? p.proceso.clasificacion ?? '').trim(),
    demandante: unir(nombres('demandante')),
    demandado: unir(nombres('demandado')),
    fecha_providencia: fechaDMA(p.fechaProvidencia),
    descripcion: p.descripcion.trim(),
  };
}

/** Línea que se agrega a las observaciones del proceso: «26/08/2026: Requiere apoderado judicial». */
export function lineaObservacion(fechaProvidencia: string, descripcion: string): string {
  return `${fechaDMA(fechaProvidencia)}: ${descripcion.trim().replace(/\s*\n\s*/g, ' ')}`;
}

/** Añade la línea al final de las observaciones (en un renglón nuevo) sin repetirla si ya está. */
export function agregarObservacion(actual: string | null, linea: string): string {
  const previo = (actual ?? '').trim();
  if (previo.split(/\r?\n/).some((l) => l.trim() === linea)) return previo;
  return previo === '' ? linea : `${previo}\n${linea}`;
}
