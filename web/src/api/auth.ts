import { request } from './client';

export interface Usuario {
  id: number;
  email: string;
  nombre: string;
  rol: 'superadmin' | 'usuario';
  estado: 'pendiente' | 'aprobado' | 'rechazado';
}

export interface ResultadoRegistro {
  user: Usuario;
  mensaje: string;
}

export interface Sesion {
  user: Usuario;
  token: string;
}

export const login = (email: string, password: string) =>
  request<Sesion>('/auth/login', { method: 'POST', body: { email, password } });

export const register = (nombre: string, email: string, password: string) =>
  request<ResultadoRegistro>('/auth/register', { method: 'POST', body: { nombre, email, password } });
