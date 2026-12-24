import type { Tipo } from '../lib/tipos';

export interface Parte {
  rol: string;
  orden: number;
  tipo_identificacion: string | null;
  identificacion: string | null;
  tarjeta_profesional: string | null;
  nombre: string | null;
  telefono: string | null;
  email: string | null;
}

export interface Proceso {
  id: number;
  tipo: Tipo;
  radicado: string;
  estado: string | null;
  jurisdiccion: string | null;
  clasificacion: string | null;
  subclasificacion: string | null;
  observaciones: string | null;
  /** uuid del dueño en Supabase Auth; null en procesos anteriores a la autenticación. */
  user_id: string | null;
  detalle: Record<string, string | null>;
  partes: Parte[];
  created_at: string;
  updated_at: string;
}

export interface ListaProcesos {
  tipo: Tipo;
  total: number;
  items: Proceso[];
  limit: number;
  offset: number;
}

export interface ResumenDashboard {
  alcance: 'todos' | 'mios';
  total: number;
  mios: number;
  porTipo: Record<Tipo, number>;
}

export interface Catalogos {
  estados: string[];
  jurisdicciones: string[];
  clasificaciones: string[];
  subclasificaciones: string[];
  /** Combinaciones que existen (etiquetas ya unificadas); vacío si no se pudieron leer: entonces no hay cascada. */
  combinaciones: { jurisdiccion: string; clasificacion: string; subclasificacion: string }[];
  autosSeguirAdelante: string[];
}

export type ModoImportacion = 'upsert' | 'sync' | 'eliminar';

export interface ResultadoImportacion {
  modo: ModoImportacion;
  hojas: Tipo[];
  creados: number;
  actualizados: number;
  eliminados: number;
  errores: { hoja: string; fila: number; mensaje: string }[];
}

export interface Filtros {
  radicado: string;
  nombre: string;
  identificacion: string;
  jurisdiccion: string;
  clasificacion: string;
  subclasificacion: string;
  /** Solo procesos civiles. */
  auto_seguir_adelante: string;
  estado: string;
  mios: boolean;
}
