import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import JSZip from 'jszip';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { validarEstado } from '../src/api/estados';
import { AuthProvider } from '../src/auth/AuthContext';
import { generarEstadoCivil } from '../src/lib/documentos/estados';
import { agregarObservacion, fechaDMA, lineaObservacion, radicadoEstado } from '../src/lib/documentos/texto-estados';
import { USUARIO, args, conSesion, esRpc, instalarApi, procesoEjemplo, type Handler, type Llamada } from './mockApi';

const plantilla = () => new Uint8Array(readFileSync(join(import.meta.dirname, '../public/plantillas/estado-civil.docx')));
async function textoDocx(bytes: Uint8Array, parte = 'word/document.xml'): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file(parte)!.async('string');
  return xml.replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
}

const RAD = '258754089001202100212 00';
const proceso = (radicado: string, extra: Record<string, unknown> = {}) =>
  procesoEjemplo(radicado, {
    clasificacion: 'Ejecutivo',
    subclasificacion: 'Singular',
    observaciones: null,
    partes: [
      { rol: 'demandante', orden: 1, nombre: 'Ana Actora' },
      { rol: 'demandado', orden: 1, nombre: 'Pedro Pérez' },
      { rol: 'demandado', orden: 2, nombre: 'Luis Gómez' },
    ],
    ...extra,
  });

describe('texto del estado', () => {
  it('formatea fecha, radicado y observaciones', () => {
    expect(fechaDMA('2026-08-26')).toBe('26/08/2026');
    expect(radicadoEstado('258754089001202100212')).toBe('258754089001 2021 00212 00');
    expect(radicadoEstado('258754089001202100212 00')).toBe('258754089001 2021 00212 00');
    expect(lineaObservacion('2026-08-26', ' Requiere\napoderado ')).toBe('26/08/2026: Requiere apoderado');
    expect(agregarObservacion(null, 'A')).toBe('A');
    expect(agregarObservacion('Previa', 'A')).toBe('Previa\nA');
    expect(agregarObservacion('Previa\nA', 'A')).toBe('Previa\nA');
  });

  it('valida el estado', () => {
    const base = { numero: 24, fechaEstado: '2026-08-26', items: [{ radicado: 'R1', fechaProvidencia: '2026-08-25', descripcion: ' Admite ' }] };
    expect(validarEstado(base).items[0]!.descripcion).toBe('Admite');
    expect(() => validarEstado({ ...base, numero: 0 })).toThrow('"numero"');
    expect(() => validarEstado({ ...base, fechaEstado: '2026-02-31' })).toThrow('"fechaEstado"');
    expect(() => validarEstado({ ...base, items: [] })).toThrow('al menos un proceso');
    expect(() => validarEstado({ ...base, items: [{ ...base.items[0]!, descripcion: ' ' }] })).toThrow('Falta la descripción');
    expect(() => validarEstado({ ...base, items: [base.items[0]!, base.items[0]!] })).toThrow('repetido');
  });

  it('genera el Word con una fila por providencia y el número y la fecha en título y encabezado', async () => {
    const p1 = proceso(RAD, { subclasificacion: 'Pertenencia' }) as never;
    const p2 = proceso('258754089001202500328 00') as never;
    const bytes = await generarEstadoCivil(plantilla(), {
      numero: 24,
      fechaEstado: '2026-08-26',
      providencias: [
        { proceso: p1, fechaProvidencia: '2026-08-25', descripcion: 'Requiere apoderado judicial' },
        { proceso: p2, fechaProvidencia: '2026-08-26', descripcion: 'Admite demanda & ordena' },
      ],
    });
    const t = await textoDocx(bytes);
    expect(t).not.toMatch(/\{\{/);
    expect(t).toContain('Estado 24 del 26/08/2026');
    expect(t).toContain('258754089001 2021 00212 00');
    expect(t).toContain('258754089001 2025 00328 00');
    expect(t).toContain('Pertenencia');
    expect(t).toContain('Pedro Pérez y Luis Gómez');
    expect(t).toContain('25/08/2026');
    expect(t).toContain('Admite demanda & ordena');
    const enc = await textoDocx(bytes, 'word/header1.xml');
    expect(enc).toContain('Estado 024');
    expect(enc).toContain('26/08/2026');
    for (const resto of ['Escorcia', 'Sucesión', '00466']) expect(t).not.toContain(resto);
  });
});

async function montar() {
  render(
    <MemoryRouter initialEntries={['/estados']}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument());
}

describe('página de estados', () => {
  beforeEach(() => conSesion());

  const guardados: Llamada[] = [];
  const handlers = (porRadicado: Record<string, unknown>): Handler[] => [
    (l) => (l.ruta.startsWith('/plantillas/') ? { status: 200, body: null, binario: plantilla() } : undefined),
    (l) => (esRpc(l, 'buscar_procesos') ? { status: 200, body: { total: 1, items: [porRadicado[RAD]] } } : undefined),
    (l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: porRadicado[args(l).p_radicado as string] } : undefined),
    (l) => {
      if (!esRpc(l, 'guardar_proceso')) return undefined;
      guardados.push(l);
      return { status: 200, body: { ...(porRadicado[args(l).p_radicado as string] as object), ...(args(l).p_proceso as object) } };
    },
  ];

  it('agrega la fecha y la descripción a las observaciones y descarga el estado', async () => {
    guardados.length = 0;
    const p = proceso(RAD, { observaciones: 'Nota previa' });
    const guardar = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => (guardar(b), 'blob:x'), revokeObjectURL: () => undefined }));
    instalarApi(...handlers({ [RAD]: p }));
    await montar();

    fireEvent.click(await screen.findByRole('button', { name: 'Guardar observaciones y generar estado (Word)' }));
    expect(screen.getByText('Escribe el número del estado.')).toBeInTheDocument();
    expect(screen.getByText('Indica la fecha del estado.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Número del estado'), { target: { value: '24' } });
    fireEvent.change(screen.getByLabelText('Fecha del estado'), { target: { value: '2026-08-26' } });
    fireEvent.change(screen.getByLabelText('Buscar por radicado o por nombre de una parte'), { target: { value: '2021 00212' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    fireEvent.click(await screen.findByRole('button', { name: `Agregar ${RAD}` }));

    fireEvent.click(screen.getByRole('button', { name: 'Guardar observaciones y generar estado (Word)' }));
    expect(screen.getByText('Describe la providencia.')).toBeInTheDocument();
    expect(guardados).toHaveLength(0);

    const fila = within(screen.getByRole('form', { name: 'Estado civil' })).getByRole('row', { name: /258754089001 2021 00212 00/ });
    fireEvent.change(within(fila).getByLabelText(`Fecha de la providencia ${RAD}`), { target: { value: '2026-08-25' } });
    fireEvent.change(within(fila).getByLabelText(`Descripción de la providencia ${RAD}`), { target: { value: 'Requiere apoderado judicial' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar observaciones y generar estado (Word)' }));

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Estado generado'), { timeout: 8000 });
    expect(guardados).toHaveLength(1);
    expect((args(guardados[0]!).p_proceso as { observaciones: string }).observaciones).toBe('Nota previa\n25/08/2026: Requiere apoderado judicial');
    expect(args(guardados[0]!).p_radicado).toBe(RAD);
    expect(guardar).toHaveBeenCalledTimes(1);
    const bytes = new Uint8Array(await (guardar.mock.calls[0]![0] as Blob).arrayBuffer());
    expect(await textoDocx(bytes)).toContain('Estado 24 del 26/08/2026');
    vi.unstubAllGlobals();
  });

  it('el rol usuario no puede entrar a la página', async () => {
    conSesion({ ...USUARIO, rol: 'usuario' });
    instalarApi();
    await montar();
    expect(screen.queryByRole('heading', { name: 'Estados civiles' })).not.toBeInTheDocument();
  });
});
