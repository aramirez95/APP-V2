import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import { USUARIO, args, conSesion, errorPg, esRpc, instalarApi, procesoEjemplo, type Handler, type Llamada } from './mockApi';

/** Monta la app y espera a que termine de recuperar la sesión guardada. */
async function montar(ruta: string) {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument());
}

const ruta = (l: Llamada) => new URL(l.url).pathname;
const escribir = (nombre: string | RegExp, valor: string) =>
  fireEvent.change(screen.getByLabelText(nombre), { target: { value: valor } });
/** Escrituras: guardar/eliminar en Supabase y peticiones POST a la API Express (oficio, importar). */
const escrituras = (llamadas: Llamada[]) =>
  llamadas.filter((l) => l.rpc === 'guardar_proceso' || l.rpc === 'eliminar_procesos' || (l.api && l.metodo !== 'GET'));
const OTRO = '22222222-2222-4222-8222-222222222222';

/** Responde a guardar_proceso: 'crear' sin p_radicado, 'actualizar' con él. */
const responder = (accion: 'crear' | 'actualizar', status: number, body: unknown): Handler => (l) =>
  esRpc(l, 'guardar_proceso') && (accion === 'actualizar') === (args(l).p_radicado !== undefined)
    ? status < 300
      ? { status, body }
      : errorPg(status, (body as { error: string }).error)
    : undefined;
/** Responde a buscar_procesos de un tipo. */
const lista = (tipo: string, items: unknown[]): Handler => (l) =>
  esRpc(l, 'buscar_procesos') && args(l).p_tipo === tipo ? { status: 200, body: { total: items.length, items } } : undefined;

beforeEach(() => {
  conSesion();
});

describe('creación: solo desde los botones del tablero', () => {
  it('cada tipo tiene su botón "Nuevo …" y ninguna otra vía de creación en el listado', async () => {
    instalarApi();
    await montar('/tablero');
    await screen.findByRole('heading', { name: 'Tablero' });
    for (const [tipo, nombre] of [['civil', /Nuevo civil/], ['penal', /Nuevo penal/], ['tutela', /Nuevo tutelas/]] as const) {
      const botones = screen.getAllByRole('link', { name: nombre });
      expect(botones.length).toBeGreaterThan(0);
      for (const b of botones) expect(b).toHaveAttribute('href', `/registros/${tipo}/nuevo`);
    }
  });

  it('el botón abre el formulario del tipo', async () => {
    instalarApi();
    await montar('/tablero');
    fireEvent.click((await screen.findAllByRole('link', { name: /Nuevo civil/ }))[0]!);
    expect(await screen.findByRole('heading', { name: 'Nuevo registro civil' })).toBeInTheDocument();
  });

  it('el menú lateral pasa de un formulario a otro sin quedarse en blanco', async () => {
    instalarApi();
    await montar('/registros/civil/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro civil' });
    const menu = screen.getByRole('navigation', { name: 'Principal' });
    for (const [nombre, titulo] of [
      [/Nuevo penal/, 'Nuevo registro penal'],
      [/Nuevo tutelas/, 'Nuevo registro tutelas'],
      [/Nuevo civil/, 'Nuevo registro civil'],
    ] as const) {
      fireEvent.click(within(menu).getByRole('link', { name: nombre }));
      expect(await screen.findByRole('heading', { name: titulo })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Crear registro' })).toBeInTheDocument();
    }
  });

  it('una ruta de tipo desconocido vuelve al tablero', async () => {
    instalarApi();
    await montar('/registros/otro/nuevo');
    expect(await screen.findByRole('heading', { name: 'Tablero' })).toBeInTheDocument();
  });
});

describe('formulario de creación: campos de la plantilla', () => {
  it('civil: 6 campos de detalle y 3 demandantes + 3 demandados', async () => {
    instalarApi();
    await montar('/registros/civil/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro civil' });
    for (const e of [
      'Radicado', 'Estado', 'Jurisdicción', 'Clasificación', 'Subclasificación',
      'Auto de seguir adelante con la ejecución', 'Sin acta de audiencia', 'Para entrar al despacho',
      'Actuación pendiente por secretaría', 'Posible desistimiento tácito', 'Al despacho',
    ]) expect(screen.getByLabelText(e)).toBeInTheDocument();
    for (const g of ['Demandante 1', 'Demandante 2', 'Demandante 3', 'Demandado 1', 'Demandado 2', 'Demandado 3']) {
      const grupo = screen.getByRole('group', { name: g });
      for (const c of ['Tipo de identificación', 'Número de identificación', 'Nombre completo', 'Teléfono', 'Email']) {
        expect(within(grupo).getByLabelText(new RegExp(c))).toBeInTheDocument();
      }
      expect(within(grupo).queryByLabelText(/Tarjeta profesional/)).not.toBeInTheDocument();
    }
  });

  it('penal: detalle propio, partes y tarjeta profesional solo en los apoderados', async () => {
    instalarApi();
    await montar('/registros/penal/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro penal' });
    for (const e of ['Radicado de la noticia criminal', 'Delito', 'Denunciado', 'Actas pendientes (sí / no)', 'Audiencia pendiente de programar']) {
      expect(screen.getByLabelText(e)).toBeInTheDocument();
    }
    for (const g of ['Denunciante', 'Víctima', 'Procesado']) {
      expect(within(screen.getByRole('group', { name: g })).queryByLabelText(/Tarjeta profesional/)).not.toBeInTheDocument();
    }
    for (const g of ['Apoderado de la víctima', 'Apoderado del procesado']) {
      expect(within(screen.getByRole('group', { name: g })).getByLabelText(/Tarjeta profesional/)).toBeInTheDocument();
    }
  });

  it('tutela: accionante y accionado, sin campos de detalle', async () => {
    instalarApi();
    await montar('/registros/tutela/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro tutelas' });
    expect(screen.getByLabelText('Subclasificación / derechos')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Accionante' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Accionado' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Demandante 1' })).not.toBeInTheDocument();
  });
});

describe('creación de un registro', () => {
  it('envía POST con el token, los campos escritos y solo las partes con datos', async () => {
    const { llamadas } = instalarApi(responder('crear', 201, procesoEjemplo('2587 0001')));
    await montar('/registros/civil/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro civil' });

    escribir('Radicado', ' 2587 0001 ');
    escribir('Estado', 'Secretaria');
    escribir('Auto de seguir adelante con la ejecución', 'Si');
    const dte = screen.getByRole('group', { name: 'Demandante 1' });
    fireEvent.change(within(dte).getByLabelText(/Nombre completo/), { target: { value: 'Bancolombia SA' } });
    fireEvent.change(within(dte).getByLabelText(/Tipo de identificación/), { target: { value: 'NIT' } });
    const ddo = screen.getByRole('group', { name: 'Demandado 2' });
    fireEvent.change(within(ddo).getByLabelText(/Número de identificación/), { target: { value: '21114102' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear registro' }));

    await screen.findByRole('heading', { name: 'Tablero' });
    const [post, ...otras] = escrituras(llamadas);
    expect(otras).toHaveLength(0);
    expect(post).toMatchObject({ rpc: 'guardar_proceso', headers: { authorization: 'Bearer jwt-123' } });
    expect(args(post!)).not.toHaveProperty('p_radicado');
    expect(args(post!).p_tipo).toBe('civil');
    expect(args(post!).p_proceso).toMatchObject({
      radicado: '2587 0001',
      estado: 'Secretaria',
      detalle: { auto_seguir_adelante: 'Si', al_despacho: '' },
      partes: [
        { rol: 'demandante', orden: 1, nombre: 'Bancolombia SA', tipo_identificacion: 'NIT' },
        { rol: 'demandado', orden: 2, identificacion: '21114102' },
      ],
    });
    expect((args(post!).p_proceso as { partes: unknown[] }).partes).toHaveLength(2);
  });

  it('penal: envía el detalle y la tarjeta profesional del apoderado', async () => {
    const { llamadas } = instalarApi(responder('crear', 201, procesoEjemplo('P1', { tipo: 'penal' })));
    await montar('/registros/penal/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro penal' });
    escribir('Radicado', 'P1');
    escribir('Delito', 'Fraude');
    escribir('Radicado de la noticia criminal', '25 875 60 00698');
    const apo = screen.getByRole('group', { name: 'Apoderado del procesado' });
    fireEvent.change(within(apo).getByLabelText(/Tarjeta profesional/), { target: { value: 'TP-123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear registro' }));

    await screen.findByRole('heading', { name: 'Tablero' });
    const post = escrituras(llamadas)[0]!;
    expect(args(post).p_tipo).toBe('penal');
    expect(args(post).p_proceso).toMatchObject({
      detalle: { delito: 'Fraude', radicado_noticia: '25 875 60 00698' },
      partes: [{ rol: 'apoderado_procesado', orden: 1, tarjeta_profesional: 'TP-123' }],
    });
  });

  it('tutela: se crea sin campos de detalle', async () => {
    const { llamadas } = instalarApi(responder('crear', 201, procesoEjemplo('T1', { tipo: 'tutela' })));
    await montar('/registros/tutela/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro tutelas' });
    escribir('Radicado', 'T1');
    escribir('Subclasificación / derechos', 'Petición');
    fireEvent.click(screen.getByRole('button', { name: 'Crear registro' }));
    await screen.findByRole('heading', { name: 'Tablero' });
    const post = escrituras(llamadas)[0]!;
    expect(args(post).p_tipo).toBe('tutela');
    expect(args(post).p_proceso).toMatchObject({ radicado: 'T1', subclasificacion: 'Petición', detalle: {}, partes: [] });
  });

  it('exige el radicado y valida el email sin llamar a la API', async () => {
    const { llamadas } = instalarApi();
    await montar('/registros/tutela/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro tutelas' });
    const ante = screen.getByRole('group', { name: 'Accionante' });
    fireEvent.change(within(ante).getByLabelText(/Email/), { target: { value: 'no-es-email' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear registro' }));
    expect(await screen.findByText('Escribe el número de radicado')).toBeInTheDocument();
    expect(screen.getByText('Escribe un email válido')).toBeInTheDocument();
    expect(escrituras(llamadas)).toHaveLength(0);
  });

  it('muestra el error 409 si el radicado ya existe y permanece en el formulario', async () => {
    instalarApi(responder('crear', 409, { error: 'Ya existe el proceso X' }));
    await montar('/registros/civil/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro civil' });
    escribir('Radicado', 'X');
    fireEvent.click(screen.getByRole('button', { name: 'Crear registro' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un proceso con ese radicado.');
    expect(screen.getByRole('button', { name: 'Crear registro' })).toBeEnabled();
  });
});

describe('modificación', () => {
  const existente = procesoEjemplo('2587 0001', {
    observaciones: 'Antiguo',
    detalle: { al_despacho: 'SI', auto_seguir_adelante: null },
    partes: [
      { rol: 'demandante', orden: 1, nombre: 'Bancolombia SA', identificacion: '890', tipo_identificacion: 'NIT', telefono: null, email: null, tarjeta_profesional: null },
    ],
  });
  const cargar: Handler = (l) =>
    esRpc(l, 'obtener_proceso') && args(l).p_radicado === '2587 0001' ? { status: 200, body: existente } : undefined;
  const URL_EDITAR = '/registros/civil/2587%200001/editar';

  it('carga los datos, bloquea el radicado y envía PUT con los cambios', async () => {
    const { llamadas } = instalarApi(cargar, responder('actualizar', 200, existente));
    await montar(URL_EDITAR);
    expect(await screen.findByDisplayValue('Bancolombia SA')).toBeInTheDocument();
    expect(screen.getByLabelText('Radicado')).toHaveAttribute('readonly');
    expect(screen.getByLabelText('Radicado')).toHaveValue('2587 0001');
    expect(screen.getByLabelText('Al despacho')).toHaveValue('SI');

    escribir('Observaciones / número de archivos PDF y de qué se trata el último auto', 'Nuevo texto');
    fireEvent.change(within(screen.getByRole('group', { name: 'Demandado 1' })).getByLabelText(/Nombre completo/), {
      target: { value: 'Luis' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await screen.findByRole('heading', { name: 'Tablero' });
    const [put, ...otras] = escrituras(llamadas);
    expect(otras).toHaveLength(0);
    expect(put).toMatchObject({ rpc: 'guardar_proceso', headers: { authorization: 'Bearer jwt-123' } });
    expect(args(put!)).toMatchObject({ p_tipo: 'civil', p_radicado: '2587 0001' });
    expect(args(put!).p_proceso).toMatchObject({
      radicado: '2587 0001',
      observaciones: 'Nuevo texto',
      detalle: { al_despacho: 'SI' },
      partes: [
        { rol: 'demandante', orden: 1, nombre: 'Bancolombia SA' },
        { rol: 'demandado', orden: 1, nombre: 'Luis' },
      ],
    });
  });

  it('si el proceso no existe informa y no ofrece el formulario (no crea nada)', async () => {
    const { llamadas } = instalarApi((l) =>
      esRpc(l, 'obtener_proceso') ? { status: 200, body: null } : undefined,
    );
    await montar('/registros/civil/NOEXISTE/editar');
    expect(await screen.findByRole('alert')).toHaveTextContent('El proceso no existe o ya fue eliminado.');
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Crear registro' })).not.toBeInTheDocument();
    expect(escrituras(llamadas)).toHaveLength(0);
  });

  it('un funcionario puede abrir el formulario de un proceso de otro usuario', async () => {
    instalarApi((l) =>
      esRpc(l, 'obtener_proceso') ? { status: 200, body: { ...existente, user_id: OTRO } } : undefined,
    );
    await montar(URL_EDITAR);
    expect(await screen.findByRole('button', { name: 'Guardar cambios' })).toBeInTheDocument();
  });

  it('quien solo consulta (rol usuario) no accede al formulario de edición ni al de creación', async () => {
    conSesion({ ...USUARIO, rol: 'usuario' });
    instalarApi(cargar, lista('civil', []));
    await montar(URL_EDITAR);
    expect(await screen.findByRole('heading', { name: 'Tablero' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();
  });

  it('muestra el 403 del servidor si el guardado es rechazado', async () => {
    instalarApi(cargar, responder('actualizar', 403, { error: 'No puedes modificar' }));
    await montar(URL_EDITAR);
    await screen.findByDisplayValue('Bancolombia SA');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('pertenece a otro usuario');
  });

  it('el listado enlaza a la modificación con el radicado codificado', async () => {
    instalarApi(lista('civil', [existente]),
    );
    await montar('/tablero');
    const enlace = await screen.findByRole('link', { name: 'Modificar 2587 0001' });
    expect(enlace).toHaveAttribute('href', URL_EDITAR);
  });
});

describe('informe secretarial', () => {
  it('descarga el .docx del proceso desde el listado, también si es de otro usuario', async () => {
    vi.stubEnv('VITE_DOCUMENTOS', 'api'); // modo API (rollback): ver tests/documentos-navegador.test.tsx para el modo por defecto
    URL.createObjectURL = () => 'blob:informe';
    URL.revokeObjectURL = () => {};
    const { llamadas } = instalarApi(lista('civil', [procesoEjemplo('2587 0001', { user_id: OTRO })]),
    );
    await montar('/tablero');
    fireEvent.click(await screen.findByRole('button', { name: 'Informe secretarial 2587 0001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    await waitFor(() =>
      expect(llamadas.some((l) => ruta(l) === '/procesos/civil/2587%200001/informe-secretarial')).toBe(true),
    );
    // Sin editar el texto propuesto se pide el informe por GET, como siempre.
    expect(llamadas.find((l) => ruta(l).endsWith('/informe-secretarial'))!.metodo).toBe('GET');
  });

  it('con el texto editado lo envía a la API (POST con "cuerpo")', async () => {
    vi.stubEnv('VITE_DOCUMENTOS', 'api');
    URL.createObjectURL = () => 'blob:informe';
    URL.revokeObjectURL = () => {};
    const { llamadas } = instalarApi(lista('civil', [procesoEjemplo('2587 0001')]));
    await montar('/tablero');
    fireEvent.click(await screen.findByRole('button', { name: 'Informe secretarial 2587 0001' }));
    escribir('Texto del informe', 'Texto corregido.');
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    await waitFor(() => expect(llamadas.some((l) => ruta(l).endsWith('/informe-secretarial'))).toBe(true));
    const l = llamadas.find((x) => ruta(x).endsWith('/informe-secretarial'))!;
    expect(l.metodo).toBe('POST');
    expect(l.body).toEqual({ cuerpo: 'Texto corregido.' });
  });

  it('muestra el error si la generación falla', async () => {
    instalarApi(
      (l) => (ruta(l).endsWith('/informe-secretarial') ? { status: 404, body: { error: 'Proceso no encontrado' } } : undefined),
      lista('civil', [procesoEjemplo('2587 0001')]),
    );
    await montar('/tablero');
    fireEvent.click(await screen.findByRole('button', { name: 'Informe secretarial 2587 0001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo generar el informe de 2587 0001');
  });
});

describe('oficio', () => {
  const listaCivil: Handler = lista('civil', [procesoEjemplo('2587 0001')]);

  it('pide asunto y contenido y no genera nada hasta tenerlos', async () => {
    vi.stubEnv('VITE_DOCUMENTOS', 'api'); // modo API (rollback): ver tests/documentos-navegador.test.tsx para el modo por defecto
    URL.createObjectURL = () => 'blob:oficio';
    URL.revokeObjectURL = () => {};
    const { llamadas } = instalarApi((l) => (ruta(l).endsWith('/oficio') ? { status: 200, body: {} } : undefined), listaCivil);
    await montar('/tablero');
    fireEvent.click(await screen.findByRole('button', { name: 'Oficio 2587 0001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    expect(screen.getByText('El asunto es obligatorio.')).toBeInTheDocument();
    expect(screen.getByText('El contenido es obligatorio.')).toBeInTheDocument();
    expect(escrituras(llamadas)).toHaveLength(0);

    escribir('Número de oficio (opcional)', '0019');
    escribir('Cargo del destinatario', 'Gerente');
    escribir('Entidad', 'Policía Nacional de Colombia');
    escribir('Ciudad', 'Bogotá D.C.');
    escribir('Asunto', 'Comunica terminación proceso por pago total');
    escribir('Contenido', 'Primer párrafo.\n\nSegundo párrafo.');
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    await waitFor(() => expect(escrituras(llamadas)).toHaveLength(1));
    const llamada = escrituras(llamadas)[0]!;
    expect(llamada.metodo).toBe('POST');
    expect(ruta(llamada)).toBe('/procesos/civil/2587%200001/oficio');
    expect(llamada.body).toEqual({
      numero: '0019',
      asunto: 'Comunica terminación proceso por pago total',
      contenido: 'Primer párrafo.\n\nSegundo párrafo.',
      cargo: 'Gerente',
      entidad: 'Policía Nacional de Colombia',
      dependencia: '',
      correo: '',
      ciudad: 'Bogotá D.C.',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('muestra el error del servidor y conserva lo escrito', async () => {
    instalarApi(
      (l) => (ruta(l).endsWith('/oficio') ? { status: 404, body: { error: 'Proceso no encontrado' } } : undefined),
      listaCivil,
    );
    await montar('/tablero');
    fireEvent.click(await screen.findByRole('button', { name: 'Oficio 2587 0001' }));
    escribir('Cargo del destinatario', 'Gerente');
    escribir('Entidad', 'PN');
    escribir('Ciudad', 'Bogotá');
    escribir('Asunto', 'A');
    escribir('Contenido', 'B');
    fireEvent.click(screen.getByRole('button', { name: 'Generar y descargar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo generar el oficio');
    expect(screen.getByLabelText('Contenido')).toHaveValue('B');
  });
});

describe('eliminación', () => {
  const listado = (items: unknown[]): Handler => lista('civil', items);

  it('pide confirmación, envía DELETE y recarga el listado', async () => {
    let eliminado = false;
    const { llamadas } = instalarApi(
      (l) => (esRpc(l, 'eliminar_procesos') ? ((eliminado = true), { status: 200, body: 1 }) : undefined),
      (l) => (eliminado ? undefined : listado([procesoEjemplo('2587 0001')])(l)),
    );
    await montar('/tablero');
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar 2587 0001' }));
    expect(escrituras(llamadas)).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
    await waitFor(() => expect(screen.queryByText('2587 0001')).not.toBeInTheDocument());
    const [del, ...otras] = escrituras(llamadas);
    expect(otras).toHaveLength(0);
    expect(del).toMatchObject({ rpc: 'eliminar_procesos', headers: { authorization: 'Bearer jwt-123' } });
    expect(args(del!)).toEqual({ p_tipo: 'civil', p_radicados: ['2587 0001'] });
  });

  it('"No" cancela sin llamar a la API', async () => {
    const { llamadas } = instalarApi(listado([procesoEjemplo('2587 0001')]));
    await montar('/tablero');
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar 2587 0001' }));
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(screen.getByRole('button', { name: 'Eliminar 2587 0001' })).toBeInTheDocument();
    expect(escrituras(llamadas)).toHaveLength(0);
  });

  it('un funcionario puede modificar y eliminar procesos de otro usuario', async () => {
    instalarApi(listado([procesoEjemplo('AJENO', { id: 2, user_id: OTRO }), procesoEjemplo('LIBRE', { id: 3, user_id: null })]));
    await montar('/tablero');
    await screen.findByText('AJENO');
    expect(screen.getByRole('link', { name: 'Modificar AJENO' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Eliminar AJENO' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver AJENO' })).toHaveAttribute('href', '/registros/civil/AJENO');
    expect(screen.queryByText('Solo lectura')).not.toBeInTheDocument();
  });

  it('con el rol usuario solo se puede consultar: Ver sí, Modificar, Eliminar, Nuevo y carga masiva no', async () => {
    conSesion({ ...USUARIO, rol: 'usuario' });
    instalarApi(listado([procesoEjemplo('2587 0001')]));
    await montar('/tablero?radicado=2587');
    await screen.findByText('2587 0001');
    expect(screen.getAllByRole('link', { name: 'Ver 2587 0001' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: /^Modificar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Eliminar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Nuevo/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Carga masiva/ })).not.toBeInTheDocument();
  });

  it('con el rol usuario y sin búsqueda se pide buscar', async () => {
    conSesion({ ...USUARIO, rol: 'usuario' });
    instalarApi(listado([]));
    await montar('/tablero');
    expect(await screen.findByRole('status')).toHaveTextContent(/solo ves los procesos que buscas/);
  });

  it('muestra un aviso si el servidor responde 403', async () => {
    instalarApi((l) => (esRpc(l, 'eliminar_procesos') ? errorPg(403, 'ajeno') : undefined), listado([procesoEjemplo('2587 0001')]));
    await montar('/tablero');
    fireEvent.click(await screen.findByRole('button', { name: 'Eliminar 2587 0001' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sí, eliminar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('pertenece a otro usuario');
    expect(screen.getByText('2587 0001')).toBeInTheDocument();
  });
});

describe('secciones de partes colapsables', () => {
  it('al crear todas arrancan abiertas; se pueden contraer una a una y todas a la vez', async () => {
    instalarApi();
    await montar('/registros/civil/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro civil' });
    const dte1 = screen.getByRole('button', { name: /Demandante 1/ });
    expect(dte1).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(dte1);
    expect(dte1).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: /Demandante 2/ })).toHaveAttribute('aria-expanded', 'true');

    const secciones = () => screen.getAllByRole('button', { name: /^(Demandante|Demandado) \d/ });
    // Con una sección cerrada, el botón general ofrece expandir.
    fireEvent.click(screen.getByRole('button', { name: 'Expandir todas' }));
    for (const b of secciones()) expect(b).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Contraer todas' }));
    for (const b of secciones()) expect(b).toHaveAttribute('aria-expanded', 'false');
  });

  it('conserva lo escrito al colapsar, lo resume en la cabecera y lo envía al guardar', async () => {
    const { llamadas } = instalarApi(responder('crear', 201, procesoEjemplo('R1')));
    await montar('/registros/civil/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro civil' });
    escribir('Radicado', 'R1');
    const grupo = screen.getByRole('group', { name: 'Demandante 1' });
    fireEvent.change(within(grupo).getByLabelText(/Nombre completo/), { target: { value: 'Ana Pérez' } });

    fireEvent.click(screen.getByRole('button', { name: /Demandante 1/ }));
    expect(within(grupo).getByLabelText(/Nombre completo/)).not.toBeVisible();
    expect(within(grupo).getByText('Ana Pérez')).toBeVisible();
    expect(within(screen.getByRole('group', { name: 'Demandado 1' })).queryByText('Sin datos')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Crear registro' }));
    await screen.findByRole('heading', { name: 'Tablero' });
    expect(args(escrituras(llamadas)[0]!).p_proceso).toMatchObject({ partes: [{ rol: 'demandante', orden: 1, nombre: 'Ana Pérez' }] });
  });

  it('al modificar, solo están abiertas las partes con datos', async () => {
    instalarApi((l) =>
      esRpc(l, 'obtener_proceso') && args(l).p_radicado === 'R1'
        ? { status: 200, body: procesoEjemplo('R1', { partes: [{ rol: 'demandante', orden: 1, nombre: 'Bancolombia SA' }] }) }
        : undefined,
    );
    await montar('/registros/civil/R1/editar');
    await screen.findByDisplayValue('Bancolombia SA');
    expect(screen.getByRole('button', { name: /Demandante 1/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Demandado 1/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByText('Sin datos').length).toBeGreaterThan(0);
  });

  it('abre la sección colapsada que tiene un error de validación', async () => {
    instalarApi();
    await montar('/registros/tutela/nuevo');
    await screen.findByRole('heading', { name: 'Nuevo registro tutelas' });
    fireEvent.change(within(screen.getByRole('group', { name: 'Accionante' })).getByLabelText(/Email/), { target: { value: 'malo' } });
    fireEvent.click(screen.getByRole('button', { name: /Accionante/ }));
    expect(screen.getByRole('button', { name: /Accionante/ })).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Crear registro' }));
    expect(await screen.findByText('Escribe un email válido')).toBeVisible();
    expect(screen.getByRole('button', { name: /Accionante/ })).toHaveAttribute('aria-expanded', 'true');
  });
});
