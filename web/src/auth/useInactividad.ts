import { useEffect, useRef, useState } from 'react';
import { AVISO_MS, LIMITE_MS, inactivoDemasiado, registrarActividad, ultimaActividad } from './inactividad';

const EVENTOS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const;
/** Guardar en localStorage en cada movimiento del ratón sería excesivo: como mucho cada 5 s. */
const GUARDAR_CADA_MS = 5_000;

/**
 * Vigila la actividad (ratón, teclado, rueda, toque, desplazamiento) de esta y de las demás pestañas.
 * Devuelve los milisegundos que faltan para el cierre cuando queda menos que AVISO_MS (si no, null),
 * y llama a onExpirar al llegar al límite. Se comprueba cada segundo comparando relojes, de modo que
 * también funciona tras suspender el equipo o con la pestaña en segundo plano.
 */
export function useInactividad(onExpirar: () => void): { restante: number | null; seguir: () => void } {
  const [restante, setRestante] = useState<number | null>(null);
  const expirar = useRef(onExpirar);
  expirar.current = onExpirar;
  const guardado = useRef(0);

  const seguir = () => {
    guardado.current = Date.now();
    registrarActividad(guardado.current);
    setRestante(null);
  };

  useEffect(() => {
    if (ultimaActividad() === null || !inactivoDemasiado()) registrarActividad();
    guardado.current = Date.now();

    const actividad = () => {
      const ahora = Date.now();
      if (ahora - guardado.current < GUARDAR_CADA_MS) return;
      guardado.current = ahora;
      registrarActividad(ahora);
    };
    for (const e of EVENTOS) window.addEventListener(e, actividad, { passive: true, capture: true });

    let terminado = false;
    const revisar = () => {
      if (terminado) return;
      const falta = LIMITE_MS - (Date.now() - (ultimaActividad() ?? Date.now()));
      if (falta <= 0) {
        terminado = true;
        setRestante(null);
        expirar.current();
      } else setRestante(falta <= AVISO_MS ? falta : null);
    };
    const intervalo = window.setInterval(revisar, 1_000);
    return () => {
      window.clearInterval(intervalo);
      for (const e of EVENTOS) window.removeEventListener(e, actividad, { capture: true });
    };
  }, []);

  return { restante, seguir };
}
