import { supabase } from '../lib/supabase';
import { errorDeSupabase } from './client';

export const TIPOS_ENTIDAD = ['Banco', 'Entidad digital', 'Compañía de financiamiento', 'Cooperativa financiera'] as const;
export type TipoEntidad = (typeof TIPOS_ENTIDAD)[number];

export interface Banco {
  id: number;
  nombre: string;
  tipo: TipoEntidad;
  correo_judicial: string | null;
  correo_embargos: string | null;
  activo: boolean;
  observaciones: string | null;
}
export type DatosBanco = Omit<Banco, 'id'>;

const COLUMNAS = 'id, nombre, tipo, correo_judicial, correo_embargos, activo, observaciones';
const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Valida y normaliza lo que escribe la persona (la base repite las mismas reglas). */
export function validarBanco(d: DatosBanco): DatosBanco {
  const nombre = d.nombre.trim();
  if (nombre === '') throw new Error('El nombre del banco es obligatorio');
  if (nombre.length > 150) throw new Error('El nombre no puede superar 150 caracteres');
  const correo = (v: string | null, campo: string) => {
    const t = (v ?? '').trim();
    if (t === '') return null;
    if (t.length > 200 || !CORREO.test(t)) throw new Error(`El correo de ${campo} no es válido`);
    return t;
  };
  if (!(TIPOS_ENTIDAD as readonly string[]).includes(d.tipo)) throw new Error('El tipo de entidad no es válido');
  const obs = (d.observaciones ?? '').trim();
  if (obs.length > 1000) throw new Error('Las observaciones no pueden superar 1000 caracteres');
  return {
    nombre,
    tipo: d.tipo,
    correo_judicial: correo(d.correo_judicial, 'notificaciones judiciales'),
    correo_embargos: correo(d.correo_embargos, 'embargos'),
    activo: d.activo,
    observaciones: obs === '' ? null : obs,
  };
}

/** Todos los bancos, por nombre. Los puede leer cualquier cuenta aprobada. */
export async function listarBancos(signal?: AbortSignal): Promise<Banco[]> {
  let consulta = supabase.from('bancos').select(COLUMNAS).order('nombre', { ascending: true });
  if (signal) consulta = consulta.abortSignal(signal);
  const { data, error, status } = await consulta;
  if (signal?.aborted) throw new DOMException('Cancelado', 'AbortError');
  if (error) throw errorDeSupabase(error, status);
  return data as Banco[];
}

function errorBanco(error: { message: string; code?: string }, status: number): Error {
  if (error.code === '23505') return new Error('Ya existe un banco con ese nombre');
  return errorDeSupabase(error, status);
}

export async function crearBanco(d: DatosBanco): Promise<Banco> {
  const { data, error, status } = await supabase.from('bancos').insert(validarBanco(d)).select(COLUMNAS).single();
  if (error) throw errorBanco(error, status);
  return data as Banco;
}

export async function actualizarBanco(id: number, d: DatosBanco): Promise<Banco> {
  const { data, error, status } = await supabase.from('bancos').update(validarBanco(d)).eq('id', id).select(COLUMNAS).single();
  if (error) throw errorBanco(error, status);
  return data as Banco;
}

export async function eliminarBanco(id: number): Promise<void> {
  const { error, status } = await supabase.from('bancos').delete().eq('id', id);
  if (error) throw errorBanco(error, status);
}
