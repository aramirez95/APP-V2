import type { Parte, Proceso } from '../api/types';
import type { Tipo } from './tipos';

export interface CampoDetalle {
  nombre: string;
  etiqueta: string;
  /** Campo de texto largo (varias líneas). */
  largo?: boolean;
}

export interface GrupoParte {
  rol: string;
  orden: number;
  etiqueta: string;
  /** Incluye la tarjeta profesional (apoderados). */
  tarjeta?: boolean;
}

export interface EspecTipo {
  /** Campos propios del tipo, en el orden de las columnas de la plantilla. */
  detalle: CampoDetalle[];
  partes: GrupoParte[];
}

const grupos = (rol: string, etiqueta: string, n: number): GrupoParte[] =>
  Array.from({ length: n }, (_, i) => ({ rol, orden: i + 1, etiqueta: n > 1 ? `${etiqueta} ${i + 1}` : etiqueta }));

// Mismas columnas que la plantilla "TABLA REGISTROS APP nueva.xlsx" y que src/modules/procesos/excel.ts.
export const ESPEC: Record<Tipo, EspecTipo> = {
  civil: {
    detalle: [
      { nombre: 'auto_seguir_adelante', etiqueta: 'Auto de seguir adelante con la ejecución' },
      { nombre: 'sin_acta_audiencia', etiqueta: 'Sin acta de audiencia' },
      { nombre: 'para_entrar_despacho', etiqueta: 'Para entrar al despacho' },
      { nombre: 'actuacion_pendiente_secretaria', etiqueta: 'Actuación pendiente por secretaría' },
      { nombre: 'posible_desistimiento_tacito', etiqueta: 'Posible desistimiento tácito' },
      { nombre: 'al_despacho', etiqueta: 'Al despacho' },
    ],
    partes: [...grupos('demandante', 'Demandante', 3), ...grupos('demandado', 'Demandado', 3)],
  },
  penal: {
    detalle: [
      { nombre: 'radicado_noticia', etiqueta: 'Radicado de la noticia criminal' },
      { nombre: 'delito', etiqueta: 'Delito' },
      { nombre: 'denunciado', etiqueta: 'Denunciado' },
      { nombre: 'actas_pendientes', etiqueta: 'Actas pendientes (sí / no)' },
      { nombre: 'audiencia_pendiente', etiqueta: 'Audiencia pendiente de programar' },
    ],
    partes: [
      ...grupos('denunciante', 'Denunciante', 1),
      ...grupos('victima', 'Víctima', 1),
      { rol: 'apoderado_victima', orden: 1, etiqueta: 'Apoderado de la víctima', tarjeta: true },
      ...grupos('procesado', 'Procesado', 1),
      { rol: 'apoderado_procesado', orden: 1, etiqueta: 'Apoderado del procesado', tarjeta: true },
    ],
  },
  tutela: {
    detalle: [],
    partes: [...grupos('accionante', 'Accionante', 1), ...grupos('accionado', 'Accionado', 1)],
  },
};

export const TIPOS_IDENTIFICACION = ['Cédula', 'NIT', 'Cédula de extranjería', 'Pasaporte', 'Tarjeta de identidad'];

export type CamposParte = Pick<Parte, 'tipo_identificacion' | 'identificacion' | 'tarjeta_profesional' | 'nombre' | 'telefono' | 'email'>;
export const CAMPOS_PARTE = ['tipo_identificacion', 'identificacion', 'tarjeta_profesional', 'nombre', 'telefono', 'email'] as const;

/** Estado del formulario: todo son cadenas (vacías si no hay valor). */
export interface ValoresProceso {
  radicado: string;
  estado: string;
  jurisdiccion: string;
  clasificacion: string;
  subclasificacion: string;
  observaciones: string;
  detalle: Record<string, string>;
  /** Clave `${rol}:${orden}`. */
  partes: Record<string, Record<(typeof CAMPOS_PARTE)[number], string>>;
}

export const claveParte = (g: { rol: string; orden: number }) => `${g.rol}:${g.orden}`;

const vacioParte = () => Object.fromEntries(CAMPOS_PARTE.map((c) => [c, ''])) as ValoresProceso['partes'][string];

export function valoresIniciales(tipo: Tipo, p?: Proceso): ValoresProceso {
  const esp = ESPEC[tipo];
  const partes: ValoresProceso['partes'] = {};
  for (const g of esp.partes) {
    const existente = p?.partes.find((x) => x.rol === g.rol && x.orden === g.orden);
    const v = vacioParte();
    if (existente) for (const c of CAMPOS_PARTE) v[c] = existente[c] ?? '';
    partes[claveParte(g)] = v;
  }
  return {
    radicado: p?.radicado ?? '',
    estado: p?.estado ?? '',
    jurisdiccion: p?.jurisdiccion ?? '',
    clasificacion: p?.clasificacion ?? '',
    subclasificacion: p?.subclasificacion ?? '',
    observaciones: p?.observaciones ?? '',
    detalle: Object.fromEntries(esp.detalle.map((d) => [d.nombre, p?.detalle[d.nombre] ?? ''])),
    partes,
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Errores por clave de campo: `radicado`, `email:${rol}:${orden}`. */
export function validarProceso(tipo: Tipo, v: ValoresProceso): Record<string, string> {
  const e: Record<string, string> = {};
  if (v.radicado.trim() === '') e.radicado = 'Escribe el número de radicado';
  for (const g of ESPEC[tipo].partes) {
    const email = v.partes[claveParte(g)]?.email.trim() ?? '';
    if (email !== '' && !EMAIL_RE.test(email)) e[`email:${claveParte(g)}`] = 'Escribe un email válido';
  }
  return e;
}

/** Cuerpo para la API; las partes sin ningún dato no se envían. */
export function cuerpoProceso(tipo: Tipo, v: ValoresProceso) {
  const partes = ESPEC[tipo].partes.flatMap((g) => {
    const datos = v.partes[claveParte(g)];
    if (!datos || CAMPOS_PARTE.every((c) => datos[c].trim() === '')) return [];
    return [{ rol: g.rol, orden: g.orden, ...datos }];
  });
  return {
    radicado: v.radicado.trim(),
    estado: v.estado,
    jurisdiccion: v.jurisdiccion,
    clasificacion: v.clasificacion,
    subclasificacion: v.subclasificacion,
    observaciones: v.observaciones,
    detalle: v.detalle,
    partes,
  };
}
