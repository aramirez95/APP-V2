import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import JSZip from 'jszip';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import * as archivo from '../src/lib/documentos/archivo';
import { generarExcel, leerExcel } from '../src/lib/documentos/excel';
import type { Proceso } from '../src/lib/documentos/modelo';
import { args, conSesion, errorPg, esRpc, instalarApi, procesoEjemplo, type Handler, type Llamada } from './mockApi';

// Modo por defecto: Excel y Word se generan en el navegador; solo se habla con Supabase (nunca con la API Express).
// El modo API (rollback) lo cubren las pruebas de tablero y formularios con VITE_DOCUMENTOS=api.

vi.mock('../src/lib/documentos/archivo', async (original) => ({
  ...(await original<typeof import('../src/lib/documentos/archivo')>()),
  guardarArchivo: vi.fn(),
}));

async function montar(ruta = '/tablero') {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument());
}

/** Sirve las plantillas reales desde public/plantillas, como lo haría el servidor web. */
const plantillas: Handler = (l) => {
  const m = l.ruta.match(/^\/plantillas\/(.+\.docx)$/);
  return m
    ? { status: 200, body: null, binario: new Uint8Array(readFileSync(join(import.meta.dirname, '../public/plantillas', m[1]!))) }
    : undefined;
};
const lista = (tipo: string, items: unknown[], total = items.length): Handler => (l) =>
  esRpc(l, 'buscar_procesos') && args(l).p_tipo === tipo ? { status: 200, body: { total, items } } : undefined;

const descargas = () => vi.mocked(archivo.guardarArchivo).mock.calls;
const textoDocx = async (bytes: Uint8Array) =>
  (await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')).replace(/<[^>]+>/g, '');
/** Peticiones a la API Express: ninguna debería ocurrir en este modo. */
const aLaApi = (llamadas: Llamada[]) => llamadas.filter((l) => l.ruta.startsWith('/procesos/'));

beforeEach(() => {
  conSesion();
  vi.mocked(archivo.guardarArchivo).mockClear();
});

describe('informe secretarial y oficio en el navegador', () => {
  const civil = procesoEjemplo('2587 0001', { user_id: '99999999-9999-4999-8999-999999999999' });

  it('el informe se genera con la plantilla y los datos de Supabase, también si el proceso es de otro usuario', async () => {
    const { llamadas } = instalarApi(
      plantillas,
      lista('civil', [civil]),
      (l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: civil } : undefined),
    );
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Informe secretarial 2587 0001' }));
    // Primero se muestra el texto propuesto para revisarlo; nada se descarga hasta confirmar.
    expect((screen.getByLabelText('Texto del informe') as HTMLTextAreaElement).value).toContain('Bancolombia SA');
    expect(descargas()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));

    await waitFor(() => expect(descargas()).toHaveLength(1));
    const [bytes, nombre, tipo] = descargas()[0]!;
    expect(nombre).toBe('informe-secretarial-2587_0001.docx');
    expect(tipo).toContain('wordprocessingml.document');
    const texto = await textoDocx(bytes);
    expect(texto).toContain('Radicado No: 2587 0001');
    expect(texto).toContain('Bancolombia SA');
    expect(texto).not.toContain('{{');

    const lectura = llamadas.find((l) => esRpc(l, 'obtener_proceso'))!;
    expect(args(lectura)).toEqual({ p_tipo: 'civil', p_radicado: '2587 0001' });
    expect(aLaApi(llamadas)).toHaveLength(0);
  });

  it('si el proceso no existe lo explica y no descarga nada', async () => {
    instalarApi(plantillas, lista('civil', [civil]), (l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: null } : undefined));
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Informe secretarial 2587 0001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo generar el informe de 2587 0001: Proceso no encontrado');
    expect(descargas()).toHaveLength(0);
  });

  it('el informe permite editar el texto antes de generar, restaurar el propuesto y exige que no quede vacío', async () => {
    instalarApi(plantillas, lista('civil', [civil]), (l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: civil } : undefined));
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Informe secretarial 2587 0001' }));
    const caja = screen.getByLabelText('Texto del informe');
    const propuesto = (caja as HTMLTextAreaElement).value;

    fireEvent.change(caja, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    expect(screen.getByText('El texto del informe es obligatorio.')).toBeInTheDocument();
    expect(descargas()).toHaveLength(0);

    fireEvent.change(caja, { target: { value: 'Texto corregido por la secretaria.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Restaurar el texto propuesto' }));
    expect(caja).toHaveValue(propuesto);

    fireEvent.change(caja, { target: { value: 'Texto corregido por la secretaria.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    await waitFor(() => expect(descargas()).toHaveLength(1));
    const texto = await textoDocx(descargas()[0]![0]);
    expect(texto).toContain('Informe secretarial:');
    expect(texto).toContain('Texto corregido por la secretaria.');
    expect(texto).not.toContain('En la fecha ingresa al Despacho');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('el oficio usa los datos escritos, valida lo obligatorio y descarga el .docx', async () => {
    const { llamadas } = instalarApi(
      plantillas,
      lista('civil', [civil]),
      (l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: civil } : undefined),
    );
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Oficio 2587 0001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    expect(screen.getByText('El cargo es obligatorio.')).toBeInTheDocument();
    expect(screen.getByText('La entidad es obligatoria.')).toBeInTheDocument();
    expect(screen.getByText('La ciudad es obligatoria.')).toBeInTheDocument();
    expect(screen.getByText('El asunto es obligatorio.')).toBeInTheDocument();
    expect(descargas()).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Cargo del destinatario'), { target: { value: 'Gerente' } });
    fireEvent.change(screen.getByLabelText('Entidad'), { target: { value: 'Policía Nacional de Colombia' } });
    fireEvent.change(screen.getByLabelText('Dependencia (opcional)'), { target: { value: 'Sección Automotores' } });
    fireEvent.change(screen.getByLabelText('Correo (opcional)'), { target: { value: 'sin-arroba' } });
    fireEvent.change(screen.getByLabelText('Ciudad'), { target: { value: 'Bogotá D.C.' } });

    fireEvent.change(screen.getByLabelText('Número de oficio (opcional)'), { target: { value: '0019' } });
    fireEvent.change(screen.getByLabelText('Asunto'), { target: { value: 'Comunica terminación por pago total' } });
    fireEvent.change(screen.getByLabelText('Contenido'), { target: { value: 'Primer párrafo & más.\n\nSegundo párrafo.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    expect(screen.getByText('Escribe un correo válido.')).toBeInTheDocument();
    expect(descargas()).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Correo (opcional)'), { target: { value: 'decun.sijin-aut@policia.gov.co' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));

    await waitFor(() => expect(descargas()).toHaveLength(1));
    const [bytes, nombre] = descargas()[0]!;
    expect(nombre).toBe('oficio-0019-2587_0001.docx');
    const texto = await textoDocx(bytes);
    expect(texto).toContain('Comunica terminación por pago total');
    expect(texto).toContain('Primer párrafo &amp; más.');
    expect(texto).toContain('Segundo párrafo.');
    expect(texto).toMatch(/OFICIO No\. 0019/);
    expect(texto).toContain('Señor (a) Gerente:Policía Nacional de ColombiaSección AutomotoresCorreo: decun.sijin-aut@policia.gov.coBogotá D.C.');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(args(llamadas.find((l) => esRpc(l, 'obtener_proceso'))!)).toEqual({ p_tipo: 'civil', p_radicado: '2587 0001' });
    expect(aLaApi(llamadas)).toHaveLength(0);
  });
});

describe('oficios de pertenencia en el navegador', () => {
  const pertenencia = procesoEjemplo('2587540890012025 00001', {
    subclasificacion: 'Pertenencia',
    partes: [
      { rol: 'demandante', orden: 1, nombre: 'Luz Mery Vargas Barrera', identificacion: '35.507.065', tipo_identificacion: 'Cédula' },
      { rol: 'demandado', orden: 1, nombre: 'Herederos Indeterminados de Emilio' },
    ],
  });
  const ejecutivo = procesoEjemplo('2587 0002', { id: 2, subclasificacion: 'Ejecutivo' });
  const escribir = (nombre: string, valor: string) => fireEvent.change(screen.getByLabelText(nombre), { target: { value: valor } });

  it('el botón solo aparece en los procesos civiles de pertenencia', async () => {
    instalarApi(plantillas, lista('civil', [pertenencia, ejecutivo]));
    await montar();
    expect(await screen.findByRole('button', { name: 'Registra Admisorio 2587540890012025 00001' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registra Admisorio 2587 0002' })).not.toBeInTheDocument();
  });

  it('pide los datos, valida lo obligatorio y descarga un .zip con los seis oficios', async () => {
    instalarApi(plantillas, lista('civil', [pertenencia]), (l) =>
      esRpc(l, 'obtener_proceso') ? { status: 200, body: pertenencia } : undefined,
    );
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Registra Admisorio 2587540890012025 00001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar (.zip)' }));
    expect(screen.getByText('Escribe el número del primer oficio.')).toBeInTheDocument();
    expect(screen.getByText('Indica la fecha del auto.')).toBeInTheDocument();
    expect(screen.getByText('El folio de matrícula es obligatorio.')).toBeInTheDocument();
    expect(screen.getByText('Elige cómo se redacta.')).toBeInTheDocument();
    expect(descargas()).toHaveLength(0);

    escribir('Número del primer oficio', '387');
    expect(screen.getByText('Se numerarán del 00387 al 00392.')).toBeInTheDocument();
    escribir('Fecha del auto admisorio', '2026-09-03');
    escribir('Folio de matrícula inmobiliaria (FMI)', '156-118914');
    escribir('Redacción de la identificación', 'identificada');
    escribir('Cédula expedida en (opcional)', 'Bogotá');
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar (.zip)' }));

    await waitFor(() => expect(descargas()).toHaveLength(1), { timeout: 5000 });
    const [bytes, nombre, tipo] = descargas()[0]!;
    expect(nombre).toBe('oficios-pertenencia-2587540890012025_00001.zip');
    expect(tipo).toBe('application/zip');
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toHaveLength(6);
    const primero = Object.keys(zip.files).sort()[0]!;
    const texto = await textoDocx(await zip.file(primero)!.async('uint8array'));
    expect(texto).toContain('OFICIO No. 00387');
    expect(texto).toContain('identificada con la C.C 35.507.065 expedida en Bogotá');
    expect(texto).toContain('Rad. 25875 40 89 001 2025 00001 00');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('registro de sentencia (pertenencia)', () => {
  const pertenencia = procesoEjemplo('2587540890012017 00135', {
    id: 1,
    subclasificacion: 'Pertenencia',
    partes: [
      { rol: 'demandante', orden: 1, nombre: 'Luz Mery Vargas Barrera', identificacion: '35.507.065', tipo_identificacion: 'Cédula' },
      { rol: 'demandado', orden: 1, nombre: 'Pedro Pérez' },
    ],
  });
  const ejecutivo = procesoEjemplo('2587 0002', { id: 2, subclasificacion: 'Ejecutivo' });
  const escribir = (nombre: string, valor: string) => fireEvent.change(screen.getByLabelText(nombre), { target: { value: valor } });

  it('en pertenencia el botón Oficio pasa a ser Registro sentencia; en los demás sigue el Oficio', async () => {
    instalarApi(plantillas, lista('civil', [pertenencia, ejecutivo]));
    await montar();
    expect(await screen.findByRole('button', { name: 'Registro sentencia 2587540890012017 00135' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Oficio 2587540890012017 00135' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Oficio 2587 0002' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registro sentencia 2587 0002' })).not.toBeInTheDocument();
  });

  it('pide los datos, valida lo obligatorio y descarga un .zip con cinco oficios y el acta', async () => {
    instalarApi(plantillas, lista('civil', [pertenencia]), (l) =>
      esRpc(l, 'obtener_proceso') ? { status: 200, body: pertenencia } : undefined,
    );
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Registro sentencia 2587540890012017 00135' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar (.zip)' }));
    expect(screen.getByText('Escribe el número del primer oficio.')).toBeInTheDocument();
    expect(screen.getByText('Indica la fecha de la sentencia.')).toBeInTheDocument();
    expect(descargas()).toHaveLength(0);

    escribir('Número del primer oficio', '205');
    expect(screen.getByText('Se numerarán del 00205 al 00209.')).toBeInTheDocument();
    escribir('Fecha de la sentencia', '2026-03-04');
    escribir('Parte resolutiva de la sentencia (se transcribe en los oficios)', 'PRIMERO: Declarar la pertenencia.');
    escribir('FMI del predio de mayor extensión', '156-1234');
    escribir('Descripción del predio de mayor extensión (denominado …, ubicado en …)', 'denominado finca X');
    escribir('Linderos del predio de mayor extensión', 'NORTE: con A');
    escribir('Linderos del predio de menor extensión (el que se usucapió)', 'SUR: con B');
    escribir('Oficio de inscripción de la demanda (número)', '0123');
    escribir('Fecha del oficio de inscripción de la demanda', '2017-09-22');
    escribir('Folios de la demanda', '1 al 40');
    escribir('Folios del certificado de tradición', '41 al 45');
    escribir('Hora de inicio (24 h)', '09:00');
    escribir('Hora de finalización (24 h)', '10:30');
    escribir('Nombre del juez', 'Juez Ejemplo');
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar (.zip)' }));

    await waitFor(() => expect(descargas()).toHaveLength(1), { timeout: 8000 });
    const [bytes, nombre] = descargas()[0]!;
    expect(nombre).toBe('oficios-sentencia-2587540890012017_00135.zip');
    const zip = await JSZip.loadAsync(bytes);
    expect(Object.keys(zip.files)).toHaveLength(6);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('oficio a bancos (ejecutivo singular)', () => {
  const ejecutivo = procesoEjemplo('2587540890012026 00181', {
    id: 1,
    clasificacion: 'Ejecutivo',
    subclasificacion: 'Singular',
    partes: [
      { rol: 'demandante', orden: 1, nombre: 'Banco Ejemplo S.A.', identificacion: '860.000.000-1', tipo_identificacion: 'NIT' },
      { rol: 'demandado', orden: 1, nombre: 'Pedro Pérez', identificacion: '10.000.000', tipo_identificacion: 'Cédula' },
    ],
  });
  const otro = procesoEjemplo('2587 0002', { id: 2, subclasificacion: 'Hipotecario' });
  const bancos = (l: Llamada) =>
    l.ruta === '/rest/v1/bancos' && l.metodo === 'GET'
      ? {
          status: 200,
          body: [
            { id: 1, nombre: 'Banco Uno', tipo: 'Banco', correo_judicial: 'judicial@uno.test', correo_embargos: 'embargos@uno.test', activo: true, observaciones: null },
            { id: 2, nombre: 'Banco Dos', tipo: 'Banco', correo_judicial: null, correo_embargos: null, activo: true, observaciones: null },
            { id: 3, nombre: 'Banco Inactivo', tipo: 'Banco', correo_judicial: 'x@y.test', correo_embargos: null, activo: false, observaciones: null },
          ],
        }
      : undefined;
  const escribir = (nombre: string, valor: string) => fireEvent.change(screen.getByLabelText(nombre), { target: { value: valor } });

  it('el botón solo aparece en los ejecutivos singulares', async () => {
    instalarApi(plantillas, lista('civil', [ejecutivo, otro]));
    await montar();
    expect(await screen.findByRole('button', { name: 'Oficio Bancos 2587540890012026 00181' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Oficio Bancos 2587 0002' })).not.toBeInTheDocument();
  });

  it('elige bancos con su correo (editable) y descarga el oficio', async () => {
    instalarApi(plantillas, bancos, lista('civil', [ejecutivo]), (l) =>
      esRpc(l, 'obtener_proceso') ? { status: 200, body: ejecutivo } : undefined,
    );
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Oficio Bancos 2587540890012026 00181' }));
    expect(await screen.findByText('Banco Uno')).toBeInTheDocument();
    expect(screen.queryByText('Banco Inactivo')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar (Word)' }));
    expect(screen.getByText('Escribe el número del oficio.')).toBeInTheDocument();
    expect(screen.getByText('Elige al menos un banco.')).toBeInTheDocument();

    escribir('Número del oficio', '379');
    escribir('Fecha del auto que decreta la medida', '2026-09-03');
    escribir('Límite de la medida (pesos)', '14500000');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Notificar a Banco Uno' }));
    expect((screen.getByLabelText('Correo de Banco Uno') as HTMLInputElement).value).toBe('embargos@uno.test');
    escribir('Correo de Banco Uno', 'otro@uno.test');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Notificar a Banco Dos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar (Word)' }));
    expect(screen.getByText('Escribe un correo válido.')).toBeInTheDocument();
    expect(descargas()).toHaveLength(0);
    escribir('Correo de Banco Dos', 'dos@banco.test');
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar (Word)' }));

    await waitFor(() => expect(descargas()).toHaveLength(1), { timeout: 8000 });
    const [bytes, nombre] = descargas()[0]!;
    expect(nombre).toBe('oficio-00379-embargo-bancos-2587540890012026_00181.docx');
    const t = await textoDocx(bytes);
    expect(t).toContain('BANCO UNO:');
    expect(t).toContain('otro@uno.test');
    expect(t).toContain('dos@banco.test');
    expect(t).not.toContain('embargos@uno.test');
    expect(t).toContain('$14.500.000');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('plantillas', () => {
  it('avisa si la plantilla no está (p. ej. el servidor devuelve index.html) o no hay red', async () => {
    vi.resetModules();
    const { cargarPlantilla } = await import('../src/lib/documentos/plantillas');
    const { NetworkError } = await import('../src/api/client');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html><html></html>', { status: 200 })));
    await expect(cargarPlantilla('oficio-civil.docx')).rejects.toThrow('No se encontró la plantilla oficio-civil.docx');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(cargarPlantilla('oficio-civil.docx')).rejects.toBeInstanceOf(NetworkError);
  });

  it('se piden una sola vez aunque se genere más de un documento', async () => {
    vi.resetModules();
    const { cargarPlantilla } = await import('../src/lib/documentos/plantillas');
    const { fetchMock } = instalarApi(plantillas);
    const [a, b] = await Promise.all([cargarPlantilla('informe-secretarial.docx'), cargarPlantilla('informe-secretarial.docx')]);
    await cargarPlantilla('informe-secretarial.docx');
    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('exportar a Excel en el navegador', () => {
  const procesos = (n: number, tipo = 'civil') =>
    Array.from({ length: n }, (_, i) => procesoEjemplo(`R ${tipo} ${i}`, { id: i + 1, tipo }));
  const paginas: Handler = (l) => {
    if (!esRpc(l, 'buscar_procesos')) return undefined;
    const { p_tipo: tipo, p_offset: desde, p_limit: limite } = args(l) as { p_tipo: string; p_offset: number; p_limit: number };
    const todos = tipo === 'civil' ? procesos(250) : tipo === 'penal' ? procesos(3, 'penal') : [];
    return { status: 200, body: { total: todos.length, items: todos.slice(desde, desde + limite) } };
  };

  it('pide todas las páginas de cada tipo (de 200 en 200), respeta los filtros y descarga un .xlsx que se puede reimportar', async () => {
    const { llamadas } = instalarApi(paginas);
    await montar('/tablero?estado=Despacho');
    const antes = llamadas.length;
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar Excel' }));

    await waitFor(() => expect(descargas()).toHaveLength(1));
    const [bytes, nombre, tipo] = descargas()[0]!;
    expect(nombre).toBe('procesos-todos.xlsx');
    expect(tipo).toContain('spreadsheetml.sheet');

    const exportacion = llamadas.slice(antes).filter((l) => esRpc(l, 'buscar_procesos'));
    const pedidos = exportacion.map((l) => `${args(l).p_tipo}:${args(l).p_offset}`);
    expect(pedidos).toEqual(['civil:0', 'civil:200', 'penal:0', 'tutela:0']);
    for (const l of exportacion) expect(args(l)).toMatchObject({ p_limit: 200, p_filtros: { estado: 'Despacho' } });

    const leido = await leerExcel(bytes);
    expect(leido.errores).toEqual([]);
    expect(leido.tiposPresentes).toEqual(['civil', 'penal', 'tutela']);
    expect(leido.procesos.filter((p) => p.tipo === 'civil')).toHaveLength(250);
    expect(leido.procesos.filter((p) => p.tipo === 'penal')).toHaveLength(3);
    expect(aLaApi(llamadas)).toHaveLength(0);
  });

  it('con una sola pestaña activa exporta solo ese tipo', async () => {
    const { llamadas } = instalarApi(paginas);
    await montar('/tablero?tipos=penal');
    const antes = llamadas.length;
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar Excel' }));
    await waitFor(() => expect(descargas()).toHaveLength(1));
    expect(descargas()[0]![1]).toBe('procesos-penal.xlsx');
    const tipos = llamadas.slice(antes).filter((l) => esRpc(l, 'buscar_procesos')).map((l) => args(l).p_tipo);
    expect(tipos).toEqual(['penal']);
    expect((await leerExcel(descargas()[0]![0])).tiposPresentes).toEqual(['penal']);
  });

  it('si falla una consulta lo explica y no descarga nada', async () => {
    instalarApi((l) => (esRpc(l, 'buscar_procesos') && args(l).p_offset === 200 ? errorPg(500, 'boom') : undefined), paginas);
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar Excel' }));
    expect(await screen.findByText(/No se pudo exportar/)).toBeInTheDocument();
    expect(descargas()).toHaveLength(0);
  });
});

describe('carga masiva desde Excel en el navegador', () => {
  const proceso = (tipo: 'civil' | 'penal', radicado: string): Proceso => ({ ...procesoEjemplo(radicado, { tipo }), user_id: null } as Proceso);
  const abrir = async () => {
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Carga masiva (Excel)' }));
  };
  const elegir = (f: File) => fireEvent.change(screen.getByLabelText('Archivo Excel (.xlsx)'), { target: { files: [f] } });
  const xlsx = async (...p: Proceso[]) =>
    new File(
      [(await generarExcel({ civil: p.filter((x) => x.tipo === 'civil'), penal: p.filter((x) => x.tipo === 'penal') })) as BlobPart],
      'registros.xlsx',
    );
  const importar = () => fireEvent.click(screen.getByRole('button', { name: 'Importar archivo' }));
  const llamadaImportar = (llamadas: Llamada[]) => llamadas.find((l) => esRpc(l, 'importar_procesos'));

  it('lee el archivo en el navegador, guarda con importar_procesos y muestra el resumen', async () => {
    const { llamadas } = instalarApi((l) =>
      esRpc(l, 'importar_procesos') ? { status: 200, body: { creados: 2, actualizados: 0, eliminados: 0 } } : undefined,
    );
    await abrir();
    elegir(await xlsx(proceso('civil', 'C 1'), proceso('penal', 'P 1')));
    importar();

    const estado = await screen.findByRole('status');
    expect(within(estado).getByText('2')).toBeInTheDocument();
    const r = llamadaImportar(llamadas)!;
    const a = args(r) as { p_modo: string; p_tipos: string[]; p_procesos: { tipo: string; radicado: string }[] };
    expect(a.p_modo).toBe('upsert');
    expect(a.p_tipos).toEqual(['civil', 'penal']);
    expect(a.p_procesos.map((p) => `${p.tipo}:${p.radicado}`)).toEqual(['civil:C 1', 'penal:P 1']);
    expect(aLaApi(llamadas)).toHaveLength(0);
  });

  it('envía el modo elegido (los que eliminan piden confirmación)', async () => {
    const { llamadas } = instalarApi((l) =>
      esRpc(l, 'importar_procesos') ? { status: 200, body: { creados: 0, actualizados: 0, eliminados: 1 } } : undefined,
    );
    await abrir();
    elegir(await xlsx(proceso('civil', 'C 1')));
    fireEvent.click(screen.getByRole('radio', { name: /Eliminar los del archivo/ }));
    expect(screen.getByRole('button', { name: 'Importar archivo' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Entiendo que esta operación elimina/ }));
    importar();
    await screen.findByRole('status');
    expect(args(llamadaImportar(llamadas)!).p_modo).toBe('eliminar');
  });

  it('un archivo que no es Excel, o sin las hojas esperadas, se rechaza sin tocar la base', async () => {
    const { llamadas } = instalarApi();
    await abrir();
    elegir(new File(['esto no es un excel'], 'malo.xlsx'));
    importar();
    expect(await screen.findByRole('alert')).toHaveTextContent('El archivo no es un Excel (.xlsx) válido');

    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Otra');
    elegir(new File([new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer)], 'otra.xlsx'));
    importar();
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('El Excel no contiene hojas reconocibles'));
    expect(llamadaImportar(llamadas)).toBeUndefined();
  });

  it('rechaza archivos de más de 20 MB sin leerlos', async () => {
    const { llamadas } = instalarApi();
    await abrir();
    const grande = new File(['x'], 'grande.xlsx');
    Object.defineProperty(grande, 'size', { value: 21 * 1024 * 1024 });
    elegir(grande);
    importar();
    expect(await screen.findByRole('alert')).toHaveTextContent('El archivo es demasiado grande (máximo 20 MB)');
    expect(llamadaImportar(llamadas)).toBeUndefined();
  });

  it('si la base rechaza la importación (p. ej. procesos ajenos) lo dice y no muestra éxito', async () => {
    instalarApi((l) =>
      esRpc(l, 'importar_procesos') ? errorPg(403, 'No puedes modificar el proceso C 1: pertenece a otro usuario') : undefined,
    );
    await abrir();
    elegir(await xlsx(proceso('civil', 'C 1')));
    importar();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No puedes modificar el proceso C 1: pertenece a otro usuario. No se aplicó ningún cambio.',
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
