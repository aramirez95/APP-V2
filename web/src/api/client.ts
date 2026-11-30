import { supabase } from '../lib/supabase';

// API Express (solo Excel y Word). Vacío = mismo origen (la API sirve también el frontend).
const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Error de red: el servidor no respondió (caído, CORS, sin conexión). */
export class NetworkError extends Error {
  constructor() {
    super('No se pudo conectar con el servidor');
  }
}

export async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; token?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  const esFormData = init.body instanceof FormData;
  // Con FormData el navegador fija el Content-Type (multipart) con su boundary.
  if (init.body !== undefined && !esFormData) headers['Content-Type'] = 'application/json';
  if (init.token) headers.Authorization = `Bearer ${init.token}`;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? 'GET',
      headers,
      signal: init.signal,
      body: init.body === undefined ? undefined : esFormData ? (init.body as FormData) : JSON.stringify(init.body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new NetworkError();
  }

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const mensaje =
      typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Error ${res.status}`;
    throw new ApiError(res.status, mensaje);
  }
  return data as T;
}

/** Descarga un archivo (p. ej. un .docx) y lo entrega al navegador con el nombre indicado. */
export async function descargar(
  path: string,
  token: string,
  nombre: string,
  init: { method?: string; body?: unknown } = {},
): Promise<void> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new NetworkError();
  }
  if (!res.ok) {
    const data: unknown = await res.json().catch(() => null);
    const mensaje =
      typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string'
        ? data.error
        : `Error ${res.status}`;
    throw new ApiError(res.status, mensaje);
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Traduce un error de Supabase (PostgREST) a los errores de la app. Las funciones SQL usan códigos PT4xx = estado HTTP. */
export function errorDeSupabase(error: { message: string; code?: string }, status: number): Error {
  if (status === 0 || /failed to fetch|networkerror|fetch failed|load failed/i.test(error.message)) return new NetworkError();
  if (error.code === '42501') return new ApiError(403, 'No tienes permiso para esta operación');
  if (error.code === '23505') return new ApiError(409, 'El registro ya existe');
  if (error.code?.startsWith('PGRST3')) return new ApiError(401, 'Sesión inválida o expirada');
  return new ApiError(status || 500, error.message);
}

/** Llama a una función SQL de supabase/schema.sql con la sesión del usuario (RLS decide qué puede hacer). */
export async function rpc<T>(funcion: string, args: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  let consulta = supabase.rpc(funcion, args);
  if (signal) consulta = consulta.abortSignal(signal);
  const { data, error, status } = await consulta;
  if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
  if (error) throw errorDeSupabase(error, status);
  return data as T;
}
