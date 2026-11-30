import { cloneElement, useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';

const ANCHO = 260;
const MARGEN = 12;
const RETRASO_MS = 250;

/** Al hacer clic también llega el foco: la ayuda solo se abre con el foco del teclado. */
function focoDeTeclado(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return true; // navegadores (o entornos de prueba) sin :focus-visible
  }
}

interface Posicion {
  left: number;
  top: number;
  abajo: boolean;
}

/**
 * Texto de ayuda al pasar el ratón o al llegar con el teclado. Se dibuja en <body> con posición fija,
 * de modo que las tablas con desplazamiento no lo recortan. Para lectores de pantalla el mismo texto
 * queda enlazado al control con aria-describedby. Esc lo oculta.
 */
export function ConAyuda({ texto, children }: { texto: string; children: ReactElement<{ 'aria-describedby'?: string }> }) {
  const id = useId();
  const caja = useRef<HTMLSpanElement>(null);
  const espera = useRef<number | undefined>(undefined);
  const [pos, setPos] = useState<Posicion | null>(null);

  const mostrar = (retraso: number) => {
    window.clearTimeout(espera.current);
    espera.current = window.setTimeout(() => {
      const r = caja.current?.getBoundingClientRect();
      if (!r) return;
      const centro = r.left + r.width / 2;
      const left = Math.min(Math.max(centro, ANCHO / 2 + MARGEN), window.innerWidth - ANCHO / 2 - MARGEN);
      // Encima del botón salvo que no quepa (primera fila bajo la barra superior).
      const abajo = r.top < 110;
      setPos({ left, top: abajo ? r.bottom + 8 : r.top - 8, abajo });
    }, retraso);
  };
  const ocultar = () => {
    window.clearTimeout(espera.current);
    setPos(null);
  };

  useEffect(() => {
    if (!pos) return;
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && ocultar();
    window.addEventListener('keydown', tecla);
    window.addEventListener('scroll', ocultar, true);
    return () => {
      window.removeEventListener('keydown', tecla);
      window.removeEventListener('scroll', ocultar, true);
    };
  }, [pos]);
  useEffect(() => () => window.clearTimeout(espera.current), []);

  return (
    <span
      ref={caja}
      className="con-ayuda"
      onMouseEnter={() => mostrar(RETRASO_MS)}
      onMouseLeave={ocultar}
      onFocus={(e) => focoDeTeclado(e.target) && mostrar(0)}
      onBlur={ocultar}
    >
      {cloneElement(children, { 'aria-describedby': id })}
      <span id={id} className="solo-lector">
        {texto}
      </span>
      {pos &&
        createPortal(
          <span
            className={`ayuda-flotante${pos.abajo ? ' ayuda-abajo' : ''}`}
            style={{ left: pos.left, top: pos.top, maxWidth: ANCHO }}
            aria-hidden="true"
          >
            {texto}
          </span>,
          document.body,
        )}
    </span>
  );
}
