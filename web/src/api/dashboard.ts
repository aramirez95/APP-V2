import { request } from './client';
import type { Catalogos, ResumenDashboard } from './types';

export const obtenerResumen = (token: string, signal?: AbortSignal) =>
  request<ResumenDashboard>('/dashboard', { token, signal });

export const obtenerCatalogos = (token: string, signal?: AbortSignal) =>
  request<Catalogos>('/catalogos', { token, signal });
