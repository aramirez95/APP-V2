export const TIPOS = ['civil', 'penal', 'tutela'] as const;
export type Tipo = (typeof TIPOS)[number];

export const ETIQUETA_TIPO: Record<Tipo, string> = {
  civil: 'Civil',
  penal: 'Penal',
  tutela: 'Tutelas',
};

export const DESCRIPCION_TIPO: Record<Tipo, string> = {
  civil: 'Procesos civiles',
  penal: 'Garantías y conocimiento',
  tutela: 'Acciones de tutela',
};

export function esTipo(v: string): v is Tipo {
  return (TIPOS as readonly string[]).includes(v);
}
