import { ApiError, NetworkError } from '../api/client';

/** Mensaje claro para errores al cargar datos (no para formularios de acceso). */
export function mensajeDeCarga(err: Error): string {
  if (err instanceof NetworkError) return 'No se pudo conectar con el servidor.';
  if (err instanceof ApiError && err.status >= 500) return 'El servidor tuvo un problema. Inténtalo de nuevo.';
  if (err instanceof ApiError && err.status === 403) return 'No tienes permiso para ver esta información.';
  return err.message;
}
