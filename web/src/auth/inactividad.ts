// Cierre de sesión por inactividad. La última actividad se guarda en localStorage para que todas las
// pestañas la compartan (trabajar en una mantiene vivas las demás) y sobreviva a cerrar el navegador:
// supabase-js conserva la sesión, así que al volver tras el límite se cierra igualmente.

const minutos = Number(import.meta.env.VITE_INACTIVIDAD_MINUTOS);
/** Tiempo sin actividad tras el que se cierra la sesión (5 minutos salvo VITE_INACTIVIDAD_MINUTOS). */
export const LIMITE_MS = (Number.isFinite(minutos) && minutos > 0 ? minutos : 5) * 60_000;
/** Cuánto antes del cierre se avisa. */
export const AVISO_MS = Math.min(60_000, LIMITE_MS / 2);

const CLAVE_ACTIVIDAD = 'lbs-ultima-actividad';
const CLAVE_MOTIVO = 'lbs-motivo-cierre';

export function ultimaActividad(): number | null {
  const v = Number(localStorage.getItem(CLAVE_ACTIVIDAD));
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function registrarActividad(ahora = Date.now()): void {
  localStorage.setItem(CLAVE_ACTIVIDAD, String(ahora));
}

/** true si hay registro de actividad y es más antiguo que el límite. */
export function inactivoDemasiado(ahora = Date.now()): boolean {
  const u = ultimaActividad();
  return u !== null && ahora - u >= LIMITE_MS;
}

/** El motivo se comparte entre pestañas: las demás también explican por qué se cerró. */
export const marcarCierrePorInactividad = () => localStorage.setItem(CLAVE_MOTIVO, 'inactividad');
export const cerradaPorInactividad = () => localStorage.getItem(CLAVE_MOTIVO) === 'inactividad';
export const limpiarMotivoCierre = () => localStorage.removeItem(CLAVE_MOTIVO);

export const MINUTOS_LIMITE = Math.round(LIMITE_MS / 60_000);
