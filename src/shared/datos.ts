import { HttpError } from './http-error.js';

/**
 * Acceso a los datos en nombre de un usuario: llama a las funciones RPC de supabase/schema.sql
 * con su sesión, de modo que RLS decide qué puede ver y modificar (la API no tiene más permisos que él).
 */
export interface ClienteDatos {
  rpc<T>(funcion: string, args: Record<string, unknown>): Promise<T>;
}

/** Crea el cliente de datos a partir del token (JWT de Supabase Auth) que envía el navegador. */
export type FabricaDatos = (token: string) => ClienteDatos;

/**
 * Convierte un error de Postgres/PostgREST en un HttpError. Las funciones SQL lanzan códigos
 * PT4xx (PostgREST los traduce a ese estado HTTP); el resto se mapea por su significado.
 */
export function errorDeDatos(err: { code?: string; message?: string }, status?: number): HttpError {
  const code = err.code ?? '';
  const mensaje = err.message ?? 'Error en la base de datos';
  const pt = /^PT(\d{3})$/.exec(code);
  if (pt) return new HttpError(Number(pt[1]), mensaje);
  if (code === '42501') return new HttpError(403, 'No tienes permiso para esta operación');
  if (code === '23505') return new HttpError(409, 'El registro ya existe');
  if (code === '22P02' || code === '22023') return new HttpError(400, 'Datos inválidos');
  if (code.startsWith('PGRST3') || status === 401) return new HttpError(401, 'Sesión inválida o expirada');
  if (status === 0 || status === undefined || status >= 500) return new HttpError(502, 'No se pudo consultar la base de datos');
  return new HttpError(status, mensaje);
}
