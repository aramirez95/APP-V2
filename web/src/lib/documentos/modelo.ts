import type { Parte, Proceso } from '../../api/types';
import type { Tipo } from '../tipos';

export type { Parte, Proceso, Tipo };

/** Columnas de la tabla de detalle propia de cada tipo (todas texto). Debe coincidir con supabase/schema.sql. */
export const DETALLE_TABLAS: Record<Tipo, { columnas: readonly string[] } | null> = {
  civil: {
    columnas: [
      'auto_seguir_adelante',
      'sin_acta_audiencia',
      'para_entrar_despacho',
      'actuacion_pendiente_secretaria',
      'posible_desistimiento_tacito',
      'al_despacho',
    ],
  },
  penal: { columnas: ['radicado_noticia', 'delito', 'denunciado', 'actas_pendientes', 'audiencia_pendiente'] },
  tutela: null,
};

export type ParteCampo = 'tipo_identificacion' | 'identificacion' | 'tarjeta_profesional' | 'nombre' | 'telefono' | 'email';

/** Lo que se lee de una fila del Excel: un proceso sin los datos que pone la base (id, dueño, fechas). */
export interface ProcesoInput {
  tipo: Tipo;
  radicado: string;
  estado: string | null;
  jurisdiccion: string | null;
  clasificacion: string | null;
  subclasificacion: string | null;
  observaciones: string | null;
  detalle: Record<string, string | null>;
  partes: Parte[];
}

export function normalizarRadicado(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}
