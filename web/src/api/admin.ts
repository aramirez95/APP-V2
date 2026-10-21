import { request } from './client';
import type { Usuario } from './auth';

export interface UsuarioAdmin extends Usuario {
  created_at: string;
}

export const listarUsuarios = (token: string, signal?: AbortSignal) =>
  request<{ items: UsuarioAdmin[] }>('/admin/usuarios', { token, signal });

export const cambiarEstadoUsuario = (token: string, id: number, accion: 'aprobar' | 'rechazar') =>
  request<UsuarioAdmin>(`/admin/usuarios/${id}/${accion}`, { method: 'POST', token });
