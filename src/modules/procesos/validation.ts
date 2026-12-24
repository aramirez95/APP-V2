import { HttpError } from '../../shared/http-error.js';
// La validación de procesos vive en la base (privado.normalizar_proceso en supabase/schema.sql),
// porque el navegador guarda directamente en Supabase. Aquí solo queda la del oficio, que no se guarda.

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const MAX_ASUNTO = 300;
const MAX_CONTENIDO = 10_000;
const MAX_NUMERO_OFICIO = 30;
const MAX_DESTINATARIO = 150;
export const MAX_CUERPO_INFORME = 5_000;

/** Texto editado del informe secretarial (obligatorio si se envía). */
export function parseInformeBody(body: unknown): string | undefined {
  if (body === undefined || body === null || (esObjeto(body) && body.cuerpo === undefined)) return undefined;
  if (!esObjeto(body) || typeof body.cuerpo !== 'string') throw new HttpError(400, '"cuerpo" debe ser texto');
  const t = body.cuerpo.trim();
  if (t === '') throw new HttpError(400, '"cuerpo" es obligatorio');
  if (t.length > MAX_CUERPO_INFORME) throw new HttpError(400, `"cuerpo" no puede superar ${MAX_CUERPO_INFORME} caracteres`);
  return t;
}

/** Datos del oficio: asunto y contenido obligatorios; número de oficio opcional. */
export function parseOficioBody(body: unknown): {
  numero: string;
  asunto: string;
  contenido: string;
  cargo: string;
  entidad: string;
  dependencia: string;
  correo: string;
  ciudad: string;
} {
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
    cargo: texto('cargo', MAX_DESTINATARIO, true),
    entidad: texto('entidad', MAX_DESTINATARIO, true),
    dependencia: texto('dependencia', MAX_DESTINATARIO, false),
    correo: ((c) => {
      if (c !== '' && !/^\S+@\S+\.\S+$/.test(c)) throw new HttpError(400, '"correo" no es un correo válido');
      return c;
    })(texto('correo', MAX_DESTINATARIO, false)),
    ciudad: texto('ciudad', MAX_DESTINATARIO, true),
  };
}
