import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Sesion, Usuario } from '../api/auth';

const CLAVE = 'lbs.sesion';

function leerSesion(): Sesion | null {
  try {
    const raw = localStorage.getItem(CLAVE);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<Sesion>;
    return s.token && s.user ? (s as Sesion) : null;
  } catch {
    return null;
  }
}

function guardarSesion(s: Sesion | null): void {
  try {
    if (s) localStorage.setItem(CLAVE, JSON.stringify(s));
    else localStorage.removeItem(CLAVE);
  } catch {
    /* almacenamiento no disponible: la sesión vive solo en memoria */
  }
}

interface AuthValue {
  user: Usuario | null;
  token: string | null;
  iniciarSesion: (s: Sesion) => void;
  cerrarSesion: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Sesion | null>(leerSesion);

  const iniciarSesion = useCallback((s: Sesion) => {
    guardarSesion(s);
    setSesion(s);
  }, []);
  const cerrarSesion = useCallback(() => {
    guardarSesion(null);
    setSesion(null);
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ user: sesion?.user ?? null, token: sesion?.token ?? null, iniciarSesion, cerrarSesion }),
    [sesion, iniciarSesion, cerrarSesion],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
