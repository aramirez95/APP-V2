import { useId, useState } from 'react';

export interface Punto {
  etiqueta: string;
  valor: number;
}

const ANCHO = 640;
const ALTO = 230;
const M = { izq: 44, der: 16, arr: 16, aba: 30 };
const AREA_X = ANCHO - M.izq - M.der;
const AREA_Y = ALTO - M.arr - M.aba;

/** Máximo "redondo" y 4 divisiones limpias para el eje Y. */
function escala(max: number): number[] {
  if (max <= 0) return [0, 1];
  const paso0 = max / 4;
  const mag = 10 ** Math.floor(Math.log10(paso0));
  const paso = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((p) => p >= paso0)!;
  const ticks: number[] = [];
  for (let v = 0; v <= max + paso * 0.001; v += paso) ticks.push(Math.round(v));
  if (ticks[ticks.length - 1]! < max) ticks.push(Math.round(ticks[ticks.length - 1]! + paso));
  return ticks;
}

const numero = (n: number) => n.toLocaleString('es-CO');

function Ejes({ ticks, y }: { ticks: number[]; y: (v: number) => number }) {
  return (
    <g className="eje">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={M.izq} x2={ANCHO - M.der} y1={y(t)} y2={y(t)} className="rejilla-linea" />
          <text x={M.izq - 8} y={y(t)} dy="0.32em" textAnchor="end" className="eje-texto">
            {numero(t)}
          </text>
        </g>
      ))}
    </g>
  );
}

function TablaDatos({ titulo, datos, columna }: { titulo: string; datos: Punto[]; columna: string }) {
  return (
    <table className="solo-lector">
      <caption>{titulo}</caption>
      <thead>
        <tr>
          <th scope="col">{columna}</th>
          <th scope="col">Procesos</th>
        </tr>
      </thead>
      <tbody>
        {datos.map((d) => (
          <tr key={d.etiqueta}>
            <th scope="row">{d.etiqueta}</th>
            <td>{d.valor}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Tooltip({ punto, x, y }: { punto: Punto | null; x: number; y: number }) {
  if (!punto) return null;
  return (
    <div className="tooltip" style={{ left: `${(x / ANCHO) * 100}%`, top: `${(y / ALTO) * 100}%` }} role="presentation">
      <strong>{numero(punto.valor)}</strong> procesos
      <span>{punto.etiqueta}</span>
    </div>
  );
}

/** Serie única en el tiempo: línea de 2 px con marcadores, cruz al pasar el cursor y tooltip. */
export function GraficoLineas({ titulo, datos, columna }: { titulo: string; datos: Punto[]; columna: string }) {
  const [activo, setActivo] = useState<number | null>(null);
  const id = useId();
  const ticks = escala(Math.max(0, ...datos.map((d) => d.valor)));
  const tope = ticks[ticks.length - 1]!;
  const y = (v: number) => M.arr + AREA_Y - (v / tope) * AREA_Y;
  const paso = datos.length > 1 ? AREA_X / (datos.length - 1) : 0;
  const x = (i: number) => (datos.length > 1 ? M.izq + i * paso : M.izq + AREA_X / 2);
  const cadaCuanto = Math.max(1, Math.ceil(datos.length / 10));
  const p = activo === null ? null : datos[activo]!;

  return (
    <div className="grafico">
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-labelledby={id} onMouseLeave={() => setActivo(null)}>
        <title id={id}>{titulo}</title>
        <Ejes ticks={ticks} y={y} />
        {activo !== null && <line x1={x(activo)} x2={x(activo)} y1={M.arr} y2={M.arr + AREA_Y} className="cruz" />}
        <polyline className="serie-linea" points={datos.map((d, i) => `${x(i)},${y(d.valor)}`).join(' ')} />
        {datos.map((d, i) => (
          <circle key={d.etiqueta} cx={x(i)} cy={y(d.valor)} r={activo === i ? 6 : 4} className="serie-punto" />
        ))}
        {datos.map((d, i) =>
          i % cadaCuanto === 0 || i === datos.length - 1 ? (
            <text key={d.etiqueta} x={x(i)} y={ALTO - 8} textAnchor="middle" className="eje-texto">
              {d.etiqueta}
            </text>
          ) : null,
        )}
        {/* Zonas de contacto más anchas que el punto, una por dato; también enfocables con teclado. */}
        {datos.map((d, i) => (
          <rect
            key={d.etiqueta}
            x={x(i) - Math.max(paso, 24) / 2}
            y={M.arr}
            width={Math.max(paso, 24)}
            height={AREA_Y}
            className="zona"
            tabIndex={0}
            aria-label={`${d.etiqueta}: ${d.valor} procesos`}
            onMouseEnter={() => setActivo(i)}
            onFocus={() => setActivo(i)}
            onBlur={() => setActivo(null)}
          />
        ))}
      </svg>
      <Tooltip punto={p} x={activo === null ? 0 : x(activo)} y={p ? y(p.valor) : 0} />
      <TablaDatos titulo={titulo} datos={datos} columna={columna} />
    </div>
  );
}

/** Columnas de una sola serie: ≤ 24 px, extremo redondeado arriba, valor sobre cada columna. */
export function GraficoBarras({ titulo, datos, columna }: { titulo: string; datos: Punto[]; columna: string }) {
  const [activo, setActivo] = useState<number | null>(null);
  const id = useId();
  const ticks = escala(Math.max(0, ...datos.map((d) => d.valor)));
  const tope = ticks[ticks.length - 1]!;
  const y = (v: number) => M.arr + AREA_Y - (v / tope) * AREA_Y;
  const banda = datos.length > 0 ? AREA_X / datos.length : AREA_X;
  const grosor = Math.min(24, banda * 0.5);
  const centro = (i: number) => M.izq + banda * i + banda / 2;
  const base = M.arr + AREA_Y;
  const maxCar = Math.max(4, Math.floor(banda / 7));
  const corto = (s: string) => (s.length > maxCar ? `${s.slice(0, maxCar - 1)}…` : s);
  const p = activo === null ? null : datos[activo]!;

  return (
    <div className="grafico">
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-labelledby={id} onMouseLeave={() => setActivo(null)}>
        <title id={id}>{titulo}</title>
        <Ejes ticks={ticks} y={y} />
        {datos.map((d, i) => {
          const alto = Math.max(0, base - y(d.valor));
          const r = Math.min(4, alto, grosor / 2);
          const x0 = centro(i) - grosor / 2;
          // Extremo de datos redondeado (4 px), cuadrado en la línea base.
          const ruta = `M${x0},${base} V${base - alto + r} Q${x0},${base - alto} ${x0 + r},${base - alto} H${x0 + grosor - r} Q${x0 + grosor},${base - alto} ${x0 + grosor},${base - alto + r} V${base} Z`;
          return (
            <g key={d.etiqueta}>
              <path d={ruta} className={activo === i ? 'serie-barra activa' : 'serie-barra'} />
              <text x={centro(i)} y={base - alto - 6} textAnchor="middle" className="valor-texto">
                {numero(d.valor)}
              </text>
              <text x={centro(i)} y={ALTO - 8} textAnchor="middle" className="eje-texto">
                {corto(d.etiqueta)}
              </text>
              <rect
                x={centro(i) - banda / 2}
                y={M.arr}
                width={banda}
                height={AREA_Y + M.aba}
                className="zona"
                tabIndex={0}
                aria-label={`${d.etiqueta}: ${d.valor} procesos`}
                onMouseEnter={() => setActivo(i)}
                onFocus={() => setActivo(i)}
                onBlur={() => setActivo(null)}
              />
            </g>
          );
        })}
      </svg>
      <Tooltip punto={p} x={activo === null ? 0 : centro(activo)} y={p ? y(p.valor) : 0} />
      <TablaDatos titulo={titulo} datos={datos} columna={columna} />
    </div>
  );
}
