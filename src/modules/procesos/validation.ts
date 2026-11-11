import { HttpError } from '../../shared/http-error.js';
import {
  DETALLE_TABLAS,
  PARTE_CAMPOS,
  ROLES,
  normalizarRadicado,
  type Parte,
  type ProcesoInput,
  type Tipo,
} from './types.js';

function textoOpcional(obj: Record<string, unknown>, campo: string): string | null {
  const v = obj[campo];
  if (v === undefined || v === null) return null;
  if (typeof v === 'number') return String(v);
  if (typeof v !== 'string') throw new HttpError(400, `"${campo}" debe ser texto`);
  const s = v.trim();
  return s === '' ? null : s;
}

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseProcesoBody(tipo: Tipo, body: unknown, radicadoUrl?: string): ProcesoInput {
  if (!esObjeto(body)) throw new HttpError(400, 'El cuerpo debe ser un objeto JSON');

  const radicadoRaw = radicadoUrl ?? body.radicado;
  if (typeof radicadoRaw !== 'string' || radicadoRaw.trim() === '') {
    throw new HttpError(400, '"radicado" es obligatorio');
  }

  const detalleIn = body.detalle ?? {};
  if (!esObjeto(detalleIn)) throw new HttpError(400, '"detalle" debe ser un objeto');
  const detalle: Record<string, string | null> = {};
  for (const col of DETALLE_TABLAS[tipo]?.columnas ?? []) detalle[col] = textoOpcional(detalleIn, col);

  const partesIn = body.partes ?? [];
  if (!Array.isArray(partesIn)) throw new HttpError(400, '"partes" debe ser una lista');
  const contadores = new Map<string, number>();
  const partes: Parte[] = partesIn.map((raw, i) => {
    if (!esObjeto(raw)) throw new HttpError(400, `partes[${i}] debe ser un objeto`);
    const rol = raw.rol;
    if (typeof rol !== 'string' || !ROLES[tipo].includes(rol)) {
      throw new HttpError(400, `partes[${i}].rol inválido para ${tipo}; permitidos: ${ROLES[tipo].join(', ')}`);
    }
    let orden = raw.orden;
    if (orden === undefined) orden = (contadores.get(rol) ?? 0) + 1;
    if (!Number.isInteger(orden) || (orden as number) < 1) {
      throw new HttpError(400, `partes[${i}].orden debe ser un entero >= 1`);
    }
    contadores.set(rol, orden as number);
    const parte = { rol, orden: orden as number } as Parte;
    for (const c of PARTE_CAMPOS) parte[c] = textoOpcional(raw, c);
    return parte;
  });

  const claves = new Set<string>();
  for (const p of partes) {
    const k = `${p.rol}:${p.orden}`;
    if (claves.has(k)) throw new HttpError(400, `Parte duplicada: ${k}`);
    claves.add(k);
  }

  return {
    tipo,
    radicado: normalizarRadicado(radicadoRaw),
    estado: textoOpcional(body, 'estado'),
    jurisdiccion: textoOpcional(body, 'jurisdiccion'),
    clasificacion: textoOpcional(body, 'clasificacion'),
    subclasificacion: textoOpcional(body, 'subclasificacion'),
    observaciones: textoOpcional(body, 'observaciones'),
    detalle,
    partes,
  };
}

export function parseRadicados(body: unknown): string[] {
  if (!esObjeto(body) || !Array.isArray(body.radicados) || body.radicados.length === 0) {
    throw new HttpError(400, '"radicados" debe ser una lista no vacía');
  }
  return body.radicados.map((r, i) => {
    if (typeof r !== 'string' || r.trim() === '') throw new HttpError(400, `radicados[${i}] inválido`);
    return normalizarRadicado(r);
  });
}

const MAX_ASUNTO = 300;
const MAX_CONTENIDO = 10_000;
const MAX_NUMERO_OFICIO = 30;

/** Datos del oficio: asunto y contenido obligatorios; número de oficio opcional. */
export function parseOficioBody(body: unknown): { numero: string; asunto: string; contenido: string } {
  if (!esObjeto(body)) throw new HttpError(400, 'El cuerpo debe ser un objeto JSON');
  const texto = (campo: string, max: number, obligatorio: boolean): string => {
    const v = body[campo];
    if (v === undefined || v === null || v === '') {
      if (obligatorio) throw new HttpError(400, `"${campo}" es obligatorio`);
      return '';
    }
    if (typeof v !== 'string') throw new HttpError(400, `"${campo}" debe ser texto`);
    const t = v.trim();
    if (t === '' && obligatorio) throw new HttpError(400, `"${campo}" es obligatorio`);
    if (t.length > max) throw new HttpError(400, `"${campo}" no puede superar ${max} caracteres`);
    return t;
  };
  return {
    numero: texto('numero', MAX_NUMERO_OFICIO, false),
    asunto: texto('asunto', MAX_ASUNTO, true),
    contenido: texto('contenido', MAX_CONTENIDO, true),
  };
}
