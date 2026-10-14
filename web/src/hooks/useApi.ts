import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';

export interface Estado<T> {
  data: T | null;
  error: Error | null;
  cargando: boolean;
  recargar: () => void;
}

/**
 * Carga datos de la API con el token de la sesión.
 * Un 401 (token expirado o inválido) cierra la sesión y la guarda de rutas lleva a /ingresar.
 */
export function useApi<T>(cargar: (token: string, signal: AbortSignal) => Promise<T>, deps: unknown[]): Estado<T> {
  const { token, cerrarSesion } = useAuth();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [cargando, setCargando] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!token) return;
    const ctrl = new AbortController();
    setCargando(true);
    setError(null);
    cargar(token, ctrl.signal)
      .then((d) => {
        setData(d);
        setCargando(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof ApiError && err.status === 401) {
          cerrarSesion();
          return;
        }
        setError(err instanceof Error ? err : new Error('Error desconocido'));
        setCargando(false);
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, version, ...deps]);

  const recargar = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, cargando, recargar };
}
