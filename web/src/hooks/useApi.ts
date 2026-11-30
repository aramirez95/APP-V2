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
 * Carga datos (de Supabase) para el usuario con sesión; se repite si cambian `deps` o el usuario.
 * Un 401 (sesión expirada o inválida) cierra la sesión y la guarda de rutas lleva a /ingresar.
 */
export function useApi<T>(cargar: (signal: AbortSignal) => Promise<T>, deps: unknown[]): Estado<T> {
  const { user, cerrarSesion } = useAuth();
  const usuario = user?.id ?? null;
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [cargando, setCargando] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!usuario) return;
    const ctrl = new AbortController();
    setCargando(true);
    setError(null);
    cargar(ctrl.signal)
      .then((d) => {
        if (ctrl.signal.aborted) return;
        setData(d);
        setCargando(false);
      })
      .catch((err: unknown) => {
        // Una carga cancelada (cambio de filtros, desmontaje) no es un error que mostrar.
        if (ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
        if (err instanceof ApiError && err.status === 401) {
          cerrarSesion();
          return;
        }
        setError(err instanceof Error ? err : new Error('Error desconocido'));
        setCargando(false);
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuario, version, ...deps]);

  const recargar = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, cargando, recargar };
}
