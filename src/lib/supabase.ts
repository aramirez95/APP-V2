import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { errorDeDatos, type FabricaDatos } from '../shared/datos.js';

/**
 * Cliente de Supabase que actúa en nombre del usuario: envía su JWT, así que PostgREST aplica RLS
 * como si la consulta la hiciera el navegador. Solo usa la clave pública (anon/publishable): la API
 * nunca tiene la service_role key ni conexión directa a la base.
 */
export function clienteDeUsuario(url: string, anonKey: string, token: string): SupabaseClient {
  return createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export function fabricaSupabase(url: string, anonKey: string): FabricaDatos {
  return (token) => {
    const cliente = clienteDeUsuario(url, anonKey, token);
    return {
      async rpc<T>(funcion: string, args: Record<string, unknown>): Promise<T> {
        const { data, error, status } = await cliente.rpc(funcion, args);
        if (error) throw errorDeDatos(error, status);
        return data as T;
      },
    };
  };
}
