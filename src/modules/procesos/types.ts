export const TIPOS = ['civil', 'penal', 'tutela'] as const;
export type Tipo = (typeof TIPOS)[number];

export function isTipo(value: string): value is Tipo {
  return (TIPOS as readonly string[]).includes(value);
}

export const ROLES: Record<Tipo, readonly string[]> = {
  civil: ['demandante', 'demandado'],
  penal: ['denunciante', 'victima', 'apoderado_victima', 'procesado', 'apoderado_procesado'],
  tutela: ['accionante', 'accionado'],
};

/** Columnas de la tabla de detalle propia de cada tipo (todas TEXT). */
export const DETALLE_TABLAS: Record<Tipo, { tabla: string; columnas: readonly string[] } | null> = {
  civil: {
    tabla: 'proceso_civil',
    columnas: [
      'auto_seguir_adelante',
      'sin_acta_audiencia',
      'para_entrar_despacho',
      'actuacion_pendiente_secretaria',
      'posible_desistimiento_tacito',
      'al_despacho',
    ],
  },
  penal: {
    tabla: 'proceso_penal',
    columnas: ['radicado_noticia', 'delito', 'denunciado', 'actas_pendientes', 'audiencia_pendiente'],
  },
  tutela: null,
};

export const PARTE_CAMPOS = [
  'tipo_identificacion',
  'identificacion',
  'tarjeta_profesional',
  'nombre',
  'telefono',
  'email',
] as const;
export type ParteCampo = (typeof PARTE_CAMPOS)[number];

export type Parte = { rol: string; orden: number } & Record<ParteCampo, string | null>;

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

export interface Proceso extends ProcesoInput {
  id: number;
  /** Usuario (uuid de Supabase Auth) que creó el registro; null en registros anteriores a la autenticación. */
  user_id: string | null;
  created_at: string;
  updated_at: string;
}

export function normalizarRadicado(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

/** Etiquetas con las que se muestran los valores vacíos de estado y jurisdicción. */
export const SIN_ESTADO = 'Sin estado';
export const SIN_JURISDICCION = 'Sin jurisdicción';
export const SIN_CLASIFICACION = 'Sin clasificación';
