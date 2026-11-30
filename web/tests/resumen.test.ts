import { describe, expect, it } from 'vitest';
import { construirResumen, type FilaAgrupada } from '../src/lib/resumen';

// construirResumen recibe las filas de la RPC resumen_procesos (agrupadas por tipo, estado,
// jurisdicción y propiedad) y deriva el tablero y los catálogos.

const fila = (estado: string | null, total: number, extra: Partial<FilaAgrupada> = {}): FilaAgrupada => ({
  tipo: 'civil',
  estado,
  jurisdiccion: 'Civil',
  propio: false,
  total,
  ...extra,
});

describe('construirResumen: totales', () => {
  // Ana: C1 Secretaria, C2 Despacho, T1 sin estado; Luis: C3 "Secretaria" (con espacio, ya recortado por SQL), P1.
  const filas: FilaAgrupada[] = [
    fila('Secretaria', 1, { propio: true }),
    fila('Despacho', 1, { propio: true }),
    fila('Secretaria', 1),
    fila('Secretaria', 1, { tipo: 'penal', jurisdiccion: 'Penal' }),
    fila(null, 1, { tipo: 'tutela', jurisdiccion: 'CONSTITUCIONAL', propio: true }),
  ];

  it('cuenta por tipo, estado y jurisdicción, y los totales cuadran', () => {
    const r = construirResumen(filas, 'todos');
    expect(r.total).toBe(5);
    expect(r.mios).toBe(3);
    expect(r.porTipo).toEqual({ civil: 3, penal: 1, tutela: 1 });
    expect(r.porEstado).toEqual([
      { estado: 'Secretaria', total: 3 },
      { estado: 'Despacho', total: 1 },
      { estado: 'Sin estado', total: 1 },
    ]);
    expect(r.porJurisdiccion).toEqual([
      { jurisdiccion: 'Civil', total: 3 },
      { jurisdiccion: 'CONSTITUCIONAL', total: 1 },
      { jurisdiccion: 'Penal', total: 1 },
    ]);
    expect(r.estadoPorTipo.civil).toEqual([
      { estado: 'Secretaria', total: 2 },
      { estado: 'Despacho', total: 1 },
    ]);
    expect(r.estadoPorTipo.tutela).toEqual([{ estado: 'Sin estado', total: 1 }]);
  });

  it('alcance "mios" filtra todos los desgloses por los procesos propios', () => {
    const r = construirResumen(filas, 'mios');
    expect(r).toMatchObject({ alcance: 'mios', total: 3, mios: 3, porTipo: { civil: 2, penal: 0, tutela: 1 } });
  });

  it('sin filas devuelve ceros y la estructura completa', () => {
    expect(construirResumen([], 'todos')).toEqual({
      alcance: 'todos',
      total: 0,
      mios: 0,
      porTipo: { civil: 0, penal: 0, tutela: 0 },
      porJurisdiccion: [],
      porEstado: [],
      estadoPorTipo: { civil: [], penal: [], tutela: [] },
    });
  });
});

describe('construirResumen: normalización', () => {
  it('une variantes con mayúsculas y tildes, y usa la más frecuente como etiqueta', () => {
    const r = construirResumen(
      [fila('DESPACHO', 1), fila('Despacho', 5), fila('despacho', 2), fila('Tránsito', 1), fila('TRÁNSITO', 2)],
      'todos',
    );
    expect(r.porEstado).toEqual([
      { estado: 'Despacho', total: 8 },
      { estado: 'TRÁNSITO', total: 3 },
    ]);
  });

  it('agrupa nulos y vacíos como "Sin estado"', () => {
    const r = construirResumen([fila(null, 2), fila('', 3)], 'todos');
    expect(r.porEstado).toEqual([{ estado: 'Sin estado', total: 5 }]);
  });
});
