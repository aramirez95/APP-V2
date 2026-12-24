import { TIPOS, type Tipo } from './tipos';

/** Etiquetas con las que se muestran los valores vacíos (los filtros de buscar_procesos las reconocen). */
export const SIN_ESTADO = 'Sin estado';
export const SIN_JURISDICCION = 'Sin jurisdicción';
export const SIN_CLASIFICACION = 'Sin clasificación';
export const SIN_SUBCLASIFICACION = 'Sin subclasificación';
export const SIN_DATO = 'Sin dato';

export type Alcance = 'todos' | 'mios';

export interface Conteo {
  total: number;
}
export interface PorEstado extends Conteo {
  estado: string;
}
export interface PorJurisdiccion extends Conteo {
  jurisdiccion: string;
}

export interface ResumenDashboard {
  alcance: Alcance;
  total: number;
  mios: number;
  porTipo: Record<Tipo, number>;
  porJurisdiccion: PorJurisdiccion[];
  porEstado: PorEstado[];
  estadoPorTipo: Record<Tipo, PorEstado[]>;
}

export interface FilaAgrupada {
  tipo: Tipo;
  estado: string | null;
  jurisdiccion: string | null;
  propio: boolean;
  total: number;
}

/**
 * Cuenta por clave normalizada (sin distinguir mayúsculas/tildes de capitalización).
 * La etiqueta mostrada es la variante más frecuente; en empate, la primera alfabéticamente.
 */
export class Contador {
  private grupos = new Map<string, { total: number; variantes: Map<string, number> }>();

  constructor(private readonly vacio: string) {}

  sumar(valor: string | null, n: number): void {
    const texto = (valor ?? '').trim();
    const etiqueta = texto === '' ? this.vacio : texto;
    const clave = etiqueta.toLocaleLowerCase('es');
    const g = this.grupos.get(clave) ?? { total: 0, variantes: new Map() };
    g.total += n;
    g.variantes.set(etiqueta, (g.variantes.get(etiqueta) ?? 0) + n);
    this.grupos.set(clave, g);
  }

  lista(): { etiqueta: string; total: number }[] {
    return [...this.grupos.values()]
      .map((g) => {
        const [etiqueta] = [...g.variantes.entries()].sort(
          (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'),
        )[0]!;
        return { etiqueta, total: g.total };
      })
      .sort((a, b) => b.total - a.total || a.etiqueta.localeCompare(b.etiqueta, 'es'));
  }
}

/** Deriva todo el resumen (de las filas de la RPC resumen_procesos) de las filas agrupadas, de modo que los totales siempre cuadran. */
export function construirResumen(filas: FilaAgrupada[], alcance: Alcance): ResumenDashboard {
  const mios = filas.reduce((acc, f) => acc + (f.propio ? f.total : 0), 0);
  const visibles = alcance === 'mios' ? filas.filter((f) => f.propio) : filas;

  const porTipo = Object.fromEntries(TIPOS.map((t) => [t, 0])) as Record<Tipo, number>;
  const estados = new Contador(SIN_ESTADO);
  const jurisdicciones = new Contador(SIN_JURISDICCION);
  const estadosPorTipo = Object.fromEntries(TIPOS.map((t) => [t, new Contador(SIN_ESTADO)])) as Record<
    Tipo,
    Contador
  >;
  let total = 0;

  for (const f of visibles) {
    total += f.total;
    porTipo[f.tipo] += f.total;
    estados.sumar(f.estado, f.total);
    jurisdicciones.sumar(f.jurisdiccion, f.total);
    estadosPorTipo[f.tipo].sumar(f.estado, f.total);
  }

  const aEstados = (c: Contador): PorEstado[] => c.lista().map((x) => ({ estado: x.etiqueta, total: x.total }));

  return {
    alcance,
    total,
    mios,
    porTipo,
    porJurisdiccion: jurisdicciones.lista().map((x) => ({ jurisdiccion: x.etiqueta, total: x.total })),
    porEstado: aEstados(estados),
    estadoPorTipo: Object.fromEntries(TIPOS.map((t) => [t, aEstados(estadosPorTipo[t])])) as Record<
      Tipo,
      PorEstado[]
    >,
  };
}
