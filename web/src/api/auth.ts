import type { AuthError, Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { ApiError, NetworkError, errorDeSupabase } from './client';

export interface Usuario {
  /** uuid de Supabase Auth. */
  id: string;
  email: string;
  nombre: string;
  rol: 'superadmin' | 'funcionario' | 'usuario';
  estado: 'pendiente' | 'aprobado' | 'rechazado' | 'bloqueado';
}

/** Sesión de la app: perfil aprobado + token de Supabase (se envía a la API para Excel y Word). */
export interface Sesion {
  user: Usuario;
  token: string;
}

export interface ResultadoRegistro {
  /** true si Supabase exige confirmar el email antes de poder ingresar. */
  requiereConfirmacion: boolean;
}

const MENSAJE_ESTADO = {
  pendiente: 'Tu cuenta está pendiente de autorización por un administrador',
  rechazado: 'Tu acceso fue denegado por un administrador',
  bloqueado: 'Tu cuenta está bloqueada. Si crees que es un error, habla con un administrador',
} as const;

function errorDeAuth(error: AuthError): Error {
  if (error.name === 'AuthRetryableFetchError' || error.status === 0) return new NetworkError();
  switch (error.code) {
    case 'invalid_credentials':
      return new ApiError(401, 'Credenciales inválidas');
    case 'email_not_confirmed':
      return new ApiError(403, 'Confirma tu email antes de ingresar: revisa tu bandeja de entrada');
    case 'user_already_exists':
    case 'email_exists':
      return new ApiError(409, 'El email ya está registrado');
    case 'same_password':
      return new ApiError(400, 'La contraseña nueva debe ser distinta de la actual');
    case 'weak_password':
      return new ApiError(400, 'La contraseña es demasiado débil; usa una más larga o variada');
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return new ApiError(429, 'Demasiados intentos; inténtalo de nuevo más tarde');
  }
  return new ApiError(error.status ?? 500, error.message);
}

export async function obtenerPerfil(id: string): Promise<Usuario> {
  const { data, error, status } = await supabase
    .from('profiles')
    .select('id, email, nombre, rol, estado')
    .eq('id', id)
    .single();
  if (error) throw errorDeSupabase(error, status);
  return data as Usuario;
}

/**
 * Supabase Auth no sabe de la aprobación de cuentas: comprueba el perfil y, si no está aprobado,
 * cierra la sesión de Supabase y explica por qué. (Aunque no lo hiciera, RLS no le mostraría datos.)
 */
export async function sesionAprobada(session: Session): Promise<Sesion> {
  const user = await obtenerPerfil(session.user.id);
  if (user.estado !== 'aprobado') {
    await supabase.auth.signOut({ scope: 'local' });
    throw new ApiError(403, MENSAJE_ESTADO[user.estado]);
  }
  return { user, token: session.access_token };
}

export async function login(email: string, password: string): Promise<Sesion> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw errorDeAuth(error);
  return sesionAprobada(data.session);
}

export async function register(nombre: string, email: string, password: string): Promise<ResultadoRegistro> {
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { nombre } } });
  if (error) throw errorDeAuth(error);
  // La cuenta nace pendiente: si Supabase abre sesión (confirmación de email desactivada), se cierra.
  if (data.session) await supabase.auth.signOut({ scope: 'local' });
  return { requiereConfirmacion: !data.session };
}

export async function cerrarSesionSupabase(): Promise<void> {
  await supabase.auth.signOut({ scope: 'local' });
}

/**
 * Cambia la contraseña de la cuenta con sesión abierta. Pide la actual: se comprueba iniciando sesión de nuevo
 * (así también cuenta como "reciente" si Supabase exige un inicio de sesión reciente para cambiarla).
 */
export async function cambiarContrasena(email: string, actual: string, nueva: string): Promise<void> {
  const { error: errorActual } = await supabase.auth.signInWithPassword({ email, password: actual });
  if (errorActual) {
    const e = errorDeAuth(errorActual);
    throw e instanceof ApiError && e.status === 401 ? new ApiError(400, 'La contraseña actual no es correcta') : e;
  }
  const { error } = await supabase.auth.updateUser({ password: nueva });
  if (error) throw errorDeAuth(error);
}
