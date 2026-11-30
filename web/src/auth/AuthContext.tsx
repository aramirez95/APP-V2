import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { cerrarSesionSupabase, sesionAprobada, type Sesion, type Usuario } from '../api/auth';
import { NetworkError } from '../api/client';
import { supabase } from '../lib/supabase';
import { inactivoDemasiado, limpiarMotivoCierre, marcarCierrePorInactividad, registrarActividad } from './inactividad';

interface AuthValue {
  user: Usuario | null;
  /** JWT de Supabase; solo hace falta para la API Express (Excel y Word). */
  token: string | null;
  /** true mientras se recupera la sesión guardada al abrir la app. */
  cargando: boolean;
  /** No se pudo comprobar la sesión guardada por un fallo de red (la sesión se conserva). */
  errorConexion: boolean;
  reintentar: () => void;
  iniciarSesion: (s: Sesion) => void;
  /** Con 'inactividad', la pantalla de ingreso explica por qué se cerró. */
  cerrarSesion: (motivo?: 'inactividad') => void;
}

const AuthContext = createContext<AuthValue | null>(null);

/**
 * La sesión la guarda y renueva supabase-js (localStorage). Al abrir la app se vuelve a leer el perfil
 * desde la base, de modo que rol y estado están siempre al día (p. ej. tras ascender a alguien a superadmin).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Sesion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorConexion, setErrorConexion] = useState(false);
  const actual = useRef<Sesion | null>(null);
  const activo = useRef(true);

  const fijar = useCallback((s: Sesion | null) => {
    actual.current = s;
    setSesion(s);
  }, []);

  /** Comprueba el perfil de una sesión guardada. Un fallo de red no la cierra: se ofrece reintentar. */
  const verificar = useCallback(
    (session: Session) => {
      sesionAprobada(session)
        .then((s) => activo.current && fijar(s))
        .catch((err: unknown) => {
          if (!activo.current) return;
          if (err instanceof NetworkError) setErrorConexion(true);
          else fijar(null);
        })
        .finally(() => activo.current && setCargando(false));
    },
    [fijar],
  );

  const reintentar = useCallback(() => {
    setErrorConexion(false);
    setCargando(true);
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (data.session) verificar(data.session);
        else setCargando(false);
      })
      .catch(() => {
        setErrorConexion(true);
        setCargando(false);
      });
  }, [verificar]);

  useEffect(() => {
    activo.current = true;
    const { data } = supabase.auth.onAuthStateChange((evento, session) => {
      if (!session) {
        fijar(null);
        setCargando(false);
        return;
      }
      if (actual.current?.user.id === session.user.id) {
        // Renovación del token u otro cambio del mismo usuario: solo se actualiza el token.
        fijar({ ...actual.current, token: session.access_token });
        return;
      }
      if (evento === 'INITIAL_SESSION' && inactivoDemasiado()) {
        // Sesión guardada de una visita que terminó por inactividad (p. ej. se cerró el navegador).
        marcarCierrePorInactividad();
        fijar(null);
        setCargando(false);
        setTimeout(() => void cerrarSesionSupabase(), 0);
        return;
      }
      if (evento === 'INITIAL_SESSION' || actual.current) {
        // Al abrir la app, o si en otra pestaña entró otra persona: se valida su perfil antes de mostrar
        // nada (la sesión anterior se retira ya). Fuera del callback: supabase-js no admite esperar
        // otras de sus llamadas aquí dentro.
        fijar(null);
        setCargando(true);
        setTimeout(() => verificar(session), 0);
      }
      // SIGNED_IN de un inicio de sesión en esta pestaña: lo completa iniciarSesion() tras validar el perfil.
    });
    return () => {
      activo.current = false;
      data.subscription.unsubscribe();
    };
  }, [fijar, verificar]);

  // Al volver a la pestaña se revisa el perfil (como mucho cada 30 s): si un administrador bloqueó o
  // rechazó la cuenta mientras estaba abierta, se cierra la sesión; si cambió su nombre o rol, se refleja.
  // (Los datos ya los protege RLS desde el primer momento; esto solo pone la interfaz al día.)
  useEffect(() => {
    let ultima = Date.now();
    const revisar = () => {
      if (document.visibilityState !== 'visible' || !actual.current || Date.now() - ultima < 30_000) return;
      ultima = Date.now();
      supabase.auth
        .getSession()
        .then(({ data }) => (data.session ? sesionAprobada(data.session) : null))
        .then((s) => {
          if (!activo.current || !actual.current) return;
          if (!s) fijar(null);
          else if (JSON.stringify(s.user) !== JSON.stringify(actual.current.user)) fijar(s);
        })
        .catch((err: unknown) => {
          if (activo.current && !(err instanceof NetworkError)) fijar(null);
        });
    };
    document.addEventListener('visibilitychange', revisar);
    window.addEventListener('focus', revisar);
    return () => {
      document.removeEventListener('visibilitychange', revisar);
      window.removeEventListener('focus', revisar);
    };
  }, [fijar]);

  const iniciarSesion = useCallback(
    (s: Sesion) => {
      registrarActividad();
      limpiarMotivoCierre();
      fijar(s);
    },
    [fijar],
  );
  const cerrarSesion = useCallback(
    (motivo?: 'inactividad') => {
      if (motivo === 'inactividad') marcarCierrePorInactividad();
      else limpiarMotivoCierre();
      fijar(null);
      void cerrarSesionSupabase();
    },
    [fijar],
  );

  const value = useMemo<AuthValue>(
    () => ({
      user: sesion?.user ?? null,
      token: sesion?.token ?? null,
      cargando,
      errorConexion,
      reintentar,
      iniciarSesion,
      cerrarSesion,
    }),
    [sesion, cargando, errorConexion, reintentar, iniciarSesion, cerrarSesion],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
