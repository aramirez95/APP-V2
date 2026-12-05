import { supabase } from '../lib/supabase';
import { errorDeSupabase, rpc } from './client';
import type { Usuario } from './auth';
import type { Tipo } from '../lib/tipos';

export interface UsuarioAdmin extends Usuario {
  created_at: string;
}

/** RLS solo devuelve todos los perfiles a un superadmin (al resto, solo el suyo). */
export async function listarUsuarios(signal?: AbortSignal): Promise<{ items: UsuarioAdmin[] }> {
  let consulta = supabase
    .from('profiles')
    .select('id, email, nombre, rol, estado, created_at')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (signal) consulta = consulta.abortSignal(signal);
  const { data, error, status } = await consulta;
  if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
  if (error) throw errorDeSupabase(error, status);
  return { items: data as UsuarioAdmin[] };
}

export type AccionCuenta = 'aprobar' | 'rechazar' | 'bloquear' | 'desbloquear';
const ESTADO_DE: Record<AccionCuenta, UsuarioAdmin['estado']> = {
  aprobar: 'aprobado',
  rechazar: 'rechazado',
  bloquear: 'bloqueado',
  desbloquear: 'aprobado',
};

/** Bloquear corta el acceso al instante; desbloquear devuelve la cuenta a "aprobado". */
export const cambiarEstadoUsuario = (id: string, accion: AccionCuenta) =>
  rpc<UsuarioAdmin>('cambiar_estado_usuario', { p_id: id, p_estado: ESTADO_DE[accion] });

/** Solo superadmin: fija una contraseña nueva a una cuenta (no administradora) y cierra sus sesiones. */
export const restablecerContrasena = (id: string, clave: string) =>
  rpc<null>('restablecer_contrasena', { p_id: id, p_clave: clave });

/** Solo superadmin: elimina una cuenta (no administradora) y pasa sus procesos al administrador. Devuelve cuántos. */
export const eliminarUsuario = (id: string) => rpc<number>('eliminar_usuario', { p_id: id });

/** Solo superadmin: pasa a otra cuenta (aprobada) uno o varios procesos de un tipo. Devuelve cuántos cambiaron. */
export const reasignarProcesos = (tipo: Tipo, radicados: string[], destino: string) =>
  rpc<number>('reasignar_procesos', { p_tipo: tipo, p_radicados: radicados, p_destino: destino });

/** Solo superadmin: pasa todos los procesos de una cuenta a otra. Devuelve cuántos cambiaron. */
export const reasignarProcesosDeUsuario = (origen: string, destino: string) =>
  rpc<number>('reasignar_procesos_de_usuario', { p_origen: origen, p_destino: destino });

/** Procesos a cargo de cada cuenta: id → total. */
export async function procesosPorPropietario(signal?: AbortSignal): Promise<Map<string, number>> {
  const filas = await rpc<{ user_id: string; total: number }[]>('procesos_por_propietario', {}, signal);
  return new Map(filas.map((f) => [f.user_id, f.total]));
}

export type Rol = UsuarioAdmin['rol'];

/** Solo superadmin: nombre y/o rol de una cuenta (lo que no se pasa no cambia). */
export const actualizarPerfil = (id: string, cambios: { nombre?: string; rol?: Rol }) =>
  rpc<UsuarioAdmin>('actualizar_perfil_usuario', {
    p_id: id,
    p_nombre: cambios.nombre ?? null,
    p_rol: cambios.rol ?? null,
  });

/** Cuántas cuentas esperan aprobación (para el aviso de la barra superior). */
export async function contarPendientes(signal?: AbortSignal): Promise<number> {
  let consulta = supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('estado', 'pendiente');
  if (signal) consulta = consulta.abortSignal(signal);
  const { count, error, status } = await consulta;
  if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
  if (error) throw errorDeSupabase(error, status);
  return count ?? 0;
}
