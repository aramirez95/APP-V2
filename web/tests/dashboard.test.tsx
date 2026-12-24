import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import { CLAVE_SESION, USUARIO, args, conSesion, errorPg, esRpc, instalarApi, procesoEjemplo, type Llamada } from './mockApi';

/** Monta la app y espera a que termine de recuperar la sesión guardada. */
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

const rutaDe = (l: Llamada) => new URL(l.url);
const listados = (llamadas: Llamada[]) => llamadas.filter((l) => esRpc(l, 'buscar_procesos'));
const esListado = (l: Llamada, tipo: string) => esRpc(l, 'buscar_procesos') && args(l).p_tipo === tipo;
const sesionGuardada = () => localStorage.getItem(CLAVE_SESION);

beforeEach(() => {
  conSesion();
});

describe('autenticación', () => {
  it('sin sesión redirige a /ingresar y no pide datos', async () => {
    localStorage.clear();
    const { llamadas } = instalarApi();
    await montar('/tablero');
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(llamadas).toHaveLength(0);
  });

  it('envía el token de Supabase en cada petición', async () => {
    const { llamadas } = instalarApi();
    await montar();
    await screen.findByRole('heading', { name: 'Tablero' });
    await waitFor(() => expect(listados(llamadas)).toHaveLength(3));
    for (const l of llamadas) expect(l.headers.authorization).toBe('Bearer jwt-123');
  });

  it('si Supabase responde 401 (sesión expirada) cierra la sesión y vuelve a /ingresar', async () => {
    instalarApi((l) => (esRpc(l, 'resumen_procesos') ? errorPg(401, 'JWT expired', 'PGRST303') : undefined));
    await montar();
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    await waitFor(() => expect(sesionGuardada()).toBeNull());
  });
});

describe('listado y tipos de proceso', () => {
  it('muestra los tres tipos con sus resultados y los totales', async () => {
    instalarApi(
      (l) =>
        esRpc(l, 'resumen_procesos')
          ? {
              status: 200,
              body: [
                { tipo: 'civil', estado: 'Despacho', jurisdiccion: 'Civil', propio: true, total: 2 },
                { tipo: 'civil', estado: 'Secretaria', jurisdiccion: 'Civil', propio: false, total: 3 },
                { tipo: 'penal', estado: null, jurisdiccion: null, propio: false, total: 1 },
                { tipo: 'tutela', estado: 'Despacho', jurisdiccion: null, propio: false, total: 1 },
              ],
            }
          : undefined,
      (l) =>
        esListado(l, 'civil')
          ? { status: 200, body: { total: 1, items: [procesoEjemplo('2587540890012005 00025')] } }
          : undefined,
    );
    await montar();
    expect(await screen.findByText('2587540890012005 00025')).toBeInTheDocument();
    expect(screen.getByText('Bancolombia SA')).toBeInTheDocument();
    expect(await screen.findByText('7')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Civil' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Penal' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tutelas' })).toBeInTheDocument();
  });

  it('permite elegir qué tipos proyectar', async () => {
    const { llamadas } = instalarApi();
    await montar();
    await screen.findByRole('heading', { name: 'Tutelas' });

    fireEvent.click(screen.getByRole('checkbox', { name: /Penal/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Tutelas/ }));

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Penal' })).not.toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'Tutelas' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Civil' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: /Civil/ }));
    expect(await screen.findByText(/Selecciona al menos un tipo/)).toBeInTheDocument();
    expect(llamadas.length).toBeGreaterThan(0);
  });

  it('restaura los tipos y filtros desde la URL', async () => {
    const { llamadas } = instalarApi();
    await montar('/tablero?tipos=penal&nombre=Rosa&mios=1');
    await screen.findByRole('heading', { name: 'Penal' });
    expect(screen.queryByRole('heading', { name: 'Civil' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Rosa');
    await waitFor(() => expect(listados(llamadas)).toHaveLength(1));
    expect(args(listados(llamadas)[0]!)).toMatchObject({ p_tipo: 'penal', p_filtros: { nombre: 'Rosa', mios: true } });
  });
});

describe('ayuda de las acciones', () => {
  it('cada acción explica qué hace al pasar el ratón, y Esc la oculta', async () => {
    instalarApi((l) =>
      esListado(l, 'civil') ? { status: 200, body: { total: 1, items: [procesoEjemplo('2587540890012005 00025')] } } : undefined,
    );
    await montar();
    const seccion = await screen.findByRole('region', { name: 'Civil' });
    const informe = await within(seccion).findByRole('button', { name: 'Informe secretarial 2587540890012005 00025' });
    // Para lectores de pantalla, la ayuda es la descripción del botón.
    expect(informe).toHaveAccessibleDescription(/informe secretarial de este proceso/);
    expect(within(seccion).getByRole('link', { name: /^Modificar/ })).toHaveAccessibleDescription(/corregir los datos/);
    expect(within(seccion).getByRole('button', { name: /^Eliminar/ })).toHaveAccessibleDescription(/no se puede deshacer/);

    fireEvent.mouseEnter(informe.parentElement!);
    const flotante = await waitFor(() => {
      const el = document.querySelector('.ayuda-flotante');
      expect(el).not.toBeNull();
      return el!;
    }, { timeout: 3000 });
    expect(flotante).toHaveTextContent('Abre el informe secretarial');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.querySelector('.ayuda-flotante')).toBeNull();
  });
});

describe('filtros', () => {
  it('en cascada: la clasificación y la subclasificación solo ofrecen lo de la jurisdicción y clasificación elegidas', async () => {
    instalarApi(
      (l) =>
        esRpc(l, 'resumen_procesos')
          ? { status: 200, body: [{ tipo: 'civil', estado: 'Despacho', jurisdiccion: 'Civil', propio: true, total: 3 }, { tipo: 'tutela', estado: 'Despacho', jurisdiccion: 'Constitucional', propio: true, total: 1 }] }
          : undefined,
      (l) =>
        esRpc(l, 'clasificaciones_procesos')
          ? { status: 200, body: [{ valor: 'Ejecutivo', total: 2 }, { valor: 'Verbal', total: 1 }, { valor: 'Tutela', total: 1 }] }
          : undefined,
      (l) =>
        esRpc(l, 'subclasificaciones_procesos')
          ? { status: 200, body: [{ valor: 'Singular', total: 1 }, { valor: 'Pertenencia', total: 1 }, { valor: 'Amparo', total: 1 }] }
          : undefined,
      (l) =>
        esRpc(l, 'combinaciones_procesos')
          ? {
              status: 200,
              body: [
                { jurisdiccion: 'Civil', clasificacion: 'Ejecutivo', subclasificacion: 'Singular', total: 1 },
                { jurisdiccion: 'Civil', clasificacion: 'Verbal', subclasificacion: 'Pertenencia', total: 1 },
                { jurisdiccion: 'Constitucional', clasificacion: 'Tutela', subclasificacion: 'Amparo', total: 1 },
              ],
            }
          : undefined,
    );
    await montar();
    await screen.findByRole('option', { name: 'Tutela' });
    const nombres = (etiqueta: string) =>
      within(screen.getByLabelText(etiqueta)).getAllByRole('option').map((o) => o.textContent);
    expect(nombres('Clasificación')).toEqual(expect.arrayContaining(['Ejecutivo', 'Verbal', 'Tutela']));

    fireEvent.change(screen.getByLabelText('Jurisdicción'), { target: { value: 'Civil' } });
    expect(nombres('Clasificación')).toEqual(['Todas', 'Ejecutivo', 'Verbal']);
    expect(nombres('Subclasificación')).toEqual(['Todas', 'Pertenencia', 'Singular']);

    fireEvent.change(screen.getByLabelText('Clasificación'), { target: { value: 'Verbal' } });
    expect(nombres('Subclasificación')).toEqual(['Todas', 'Pertenencia']);
    fireEvent.change(screen.getByLabelText('Subclasificación'), { target: { value: 'Pertenencia' } });

    // Cambiar de jurisdicción descarta lo elegido que ya no le pertenece.
    fireEvent.change(screen.getByLabelText('Jurisdicción'), { target: { value: 'Constitucional' } });
    expect((screen.getByLabelText('Clasificación') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Subclasificación') as HTMLSelectElement).value).toBe('');
    expect(nombres('Clasificación')).toEqual(['Todas', 'Tutela']);

    fireEvent.change(screen.getByLabelText('Jurisdicción'), { target: { value: '' } });
    expect(nombres('Clasificación')).toEqual(expect.arrayContaining(['Ejecutivo', 'Verbal', 'Tutela']));
  });

  it('envía los filtros como parámetros de búsqueda a cada tipo seleccionado', async () => {
    const { llamadas } = instalarApi(
      (l) =>
        esRpc(l, 'resumen_procesos')
          ? {
              status: 200,
              body: [
                { tipo: 'civil', estado: 'Despacho', jurisdiccion: 'Civil', propio: true, total: 1 },
                { tipo: 'civil', estado: 'Secretaria', jurisdiccion: 'Civil', propio: true, total: 1 },
              ],
            }
          : undefined,
      (l) =>
        esRpc(l, 'clasificaciones_procesos')
          ? { status: 200, body: [{ valor: 'Ejecutivo', total: 2 }, { valor: 'Verbal', total: 1 }] }
          : undefined,
      (l) =>
        esRpc(l, 'subclasificaciones_procesos')
          ? { status: 200, body: [{ valor: 'Singular', total: 2 }, { valor: null, total: 1 }] }
          : undefined,
      (l) =>
        esRpc(l, 'autos_seguir_adelante_procesos')
          ? { status: 200, body: [{ valor: 'SI', total: 2 }, { valor: 'NO', total: 1 }] }
          : undefined,
    );
    await montar();
    await screen.findByRole('option', { name: 'Verbal' });
    expect(await screen.findByRole('option', { name: 'Sin subclasificación' })).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'SI' })).toBeInTheDocument();
    const antes = listados(llamadas).length;

    fireEvent.change(screen.getByLabelText('Número de proceso'), { target: { value: '2587 00025' } });
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Bancolombia' } });
    fireEvent.change(screen.getByLabelText('Número de identificación'), { target: { value: '8909039388' } });
    fireEvent.change(screen.getByLabelText('Jurisdicción'), { target: { value: 'Civil' } });
    fireEvent.change(screen.getByLabelText('Clasificación'), { target: { value: 'Verbal' } });
    fireEvent.change(screen.getByLabelText('Subclasificación'), { target: { value: 'Singular' } });
    fireEvent.change(screen.getByLabelText('Auto de seguir adelante con la ejecución'), { target: { value: 'SI' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'Despacho' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Solo mis procesos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));

    await waitFor(() => expect(listados(llamadas).length).toBe(antes + 3));
    for (const l of listados(llamadas).slice(antes)) {
      expect(args(l)).toMatchObject({
        p_filtros: {
          radicado: '2587 00025',
          nombre: 'Bancolombia',
          identificacion: '8909039388',
          jurisdiccion: 'Civil',
          clasificacion: 'Verbal',
          subclasificacion: 'Singular',
          auto_seguir_adelante: 'SI',
          estado: 'Despacho',
          mios: true,
        },
        p_limit: 20,
        p_offset: 0,
      });
    }
  });

  it('limpiar quita los filtros', async () => {
    const { llamadas } = instalarApi();
    await montar('/tablero?radicado=123');
    await screen.findByRole('heading', { name: 'Civil' });
    expect(screen.getByLabelText('Número de proceso')).toHaveValue('123');

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    await waitFor(() => expect(screen.getByLabelText('Número de proceso')).toHaveValue(''));
    const ultimo = listados(llamadas).at(-1)!;
    expect(args(ultimo).p_filtros).not.toHaveProperty('radicado');
  });

  it('muestra un mensaje cuando no hay resultados', async () => {
    instalarApi();
    await montar('/tablero?tipos=civil');
    expect(await screen.findByText(/No hay procesos civil con estos filtros/)).toBeInTheDocument();
  });

  it('muestra el error de carga con opción de reintentar', async () => {
    let falla = true;
    instalarApi((l) => {
      if (esListado(l, 'civil') && falla) {
        falla = false;
        return errorPg(500, 'Error interno', 'XX000');
      }
      return undefined;
    });
    await montar('/tablero?tipos=civil');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar los procesos');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/No hay procesos civil/)).toBeInTheDocument();
  });
});

describe('indicadores y gráficos', () => {
  const resumen = (l: Llamada) =>
    esRpc(l, 'resumen_procesos')
      ? {
          status: 200,
          body: [
            { tipo: 'civil', estado: 'Despacho', jurisdiccion: 'Civil', propio: true, total: 4 },
            { tipo: 'civil', estado: 'Secretaría', jurisdiccion: 'Civil', propio: false, total: 2 },
            { tipo: 'penal', estado: 'Archivado', jurisdiccion: null, propio: false, total: 2 },
          ],
        }
      : esRpc(l, 'procesos_por_anio')
        ? { status: 200, body: [{ anio: 2005, total: 3 }, { anio: 2019, total: 5 }] }
        : undefined;

  it('muestra los totales por tipo, lo que está al despacho o en secretaría y los dos gráficos', async () => {
    instalarApi(resumen);
    await montar();
    const kpis = await screen.findByRole('region', { name: 'Resumen' });
    expect(await within(kpis).findByText('8')).toBeInTheDocument();
    expect(within(kpis).getByText('75%')).toBeInTheDocument(); // civil: 6 de 8
    const indicadores = screen.getByRole('region', { name: 'Indicadores' });
    expect(within(indicadores).getByText('Al despacho').parentElement).toHaveTextContent('4');
    expect(within(indicadores).getByText('En secretaría').parentElement).toHaveTextContent('2');

    // Cada gráfico tiene su tabla de datos para lectores de pantalla.
    expect(screen.getByRole('img', { name: 'Procesos por año de radicación' })).toBeInTheDocument();
    const anios = screen.getByRole('table', { name: 'Procesos por año de radicación' });
    expect(within(anios).getByRole('rowheader', { name: '2019' }).nextSibling).toHaveTextContent('5');
    const estados = screen.getByRole('table', { name: 'Procesos por estado' });
    expect(within(estados).getAllByRole('rowheader').map((c) => c.textContent)).toEqual(['Despacho', 'Archivado', 'Secretaría']);
  });

  it('las pestañas y los filtros actualizan indicadores y gráficos; los catálogos no se filtran', async () => {
    const filas = [
      { tipo: 'civil', estado: 'Despacho', jurisdiccion: 'Civil', propio: true, total: 4 },
      { tipo: 'civil', estado: 'Secretaría', jurisdiccion: 'Civil', propio: false, total: 2 },
      { tipo: 'penal', estado: 'Despacho', jurisdiccion: null, propio: false, total: 2 },
    ];
    const { llamadas } = instalarApi((l) => {
      if (esRpc(l, 'resumen_procesos')) {
        const estado = (args(l).p_filtros as { estado?: string } | undefined)?.estado;
        return { status: 200, body: estado ? filas.filter((f) => f.estado === estado) : filas };
      }
      if (esRpc(l, 'procesos_por_anio')) return { status: 200, body: [{ anio: 2019, total: 1 }] };
    });
    await montar();
    const kpis = await screen.findByRole('region', { name: 'Resumen' });
    expect(await within(kpis).findByText('8')).toBeInTheDocument();
    expect(screen.queryByText('Tablero filtrado:')).not.toBeInTheDocument();

    // Filtro de búsqueda: los indicadores cuentan solo lo que coincide.
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'Despacho' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));
    expect(await within(kpis).findByText('6')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Tablero filtrado: 6 procesos coinciden');
    const enSecretaria = screen.getByText('En secretaría').parentElement!;
    expect(enSecretaria).toHaveTextContent('0');
    const ultimoAnio = llamadas.filter((l) => esRpc(l, 'procesos_por_anio')).at(-1)!;
    expect(args(ultimoAnio)).toEqual({ p_tipos: ['civil', 'penal', 'tutela'], p_filtros: { estado: 'Despacho' } });
    // Las opciones de los filtros siguen saliendo de todos los procesos.
    expect(screen.getByRole('option', { name: 'Secretaría' })).toBeInTheDocument();

    // Pestaña: penal fuera del tablero; su tarjeta queda atenuada y conserva su número.
    fireEvent.click(screen.getByRole('checkbox', { name: /Penal/ }));
    const total = within(kpis).getByText('Total procesos').closest('article')!;
    await waitFor(() => expect(total.querySelector('.tarjeta-valor')).toHaveTextContent(/^4$/));
    const penal = within(kpis).getByText('Penal').closest('article')!;
    expect(penal).toHaveClass('kpi-inactivo');
    expect(penal).toHaveTextContent('Pestaña desactivada');
    await waitFor(() =>
      expect(args(llamadas.filter((l) => esRpc(l, 'procesos_por_anio')).at(-1)!).p_tipos).toEqual(['civil', 'tutela']),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }));
    expect(await within(kpis).findByText('8')).toBeInTheDocument();
    expect(screen.queryByText('Tablero filtrado:')).not.toBeInTheDocument();
  });

  it('el tooltip muestra el valor del punto enfocado', async () => {
    instalarApi(resumen);
    await montar();
    const punto = await screen.findByLabelText('2019: 5 procesos');
    fireEvent.focus(punto);
    expect(document.querySelector('.tooltip')).toHaveTextContent('5 procesos2019');
  });

  it('exporta a Excel con los filtros y el tipo elegidos', async () => {
    vi.stubEnv('VITE_DOCUMENTOS', 'api'); // modo API (rollback): ver tests/documentos-navegador.test.tsx para el modo por defecto
    URL.createObjectURL = () => 'blob:excel';
    URL.revokeObjectURL = () => {};
    const { llamadas } = instalarApi((l) => (l.ruta === '/procesos/exportar' ? { status: 200, body: {} } : undefined));
    await montar('/tablero?tipos=civil&nombre=Rosa');
    fireEvent.click(await screen.findByRole('button', { name: /Exportar Excel/ }));
    await waitFor(() => expect(llamadas.some((l) => l.ruta === '/procesos/exportar')).toBe(true));
    const exp = llamadas.find((l) => l.ruta === '/procesos/exportar')!;
    expect(Object.fromEntries(rutaDe(exp).searchParams)).toEqual({ nombre: 'Rosa', tipo: 'civil' });
    expect(exp.headers.authorization).toBe('Bearer jwt-123');
  });

  it('la búsqueda de la barra superior filtra por radicado', async () => {
    const { llamadas } = instalarApi();
    await montar();
    fireEvent.change(await screen.findByLabelText('Buscar por radicado'), { target: { value: '2005 00025' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buscar radicado' }));
    await waitFor(() =>
      expect(listados(llamadas).some((l) => (args(l).p_filtros as { radicado?: string }).radicado === '2005 00025')).toBe(true),
    );
    expect(screen.getByLabelText('Número de proceso')).toHaveValue('2005 00025');
  });
});

describe('creación de registros', () => {
  it('ofrece un acceso de creación por cada tipo y navega al formulario', async () => {
    instalarApi();
    await montar('/tablero?tipos=civil');
    const acciones = screen.getByText('Crear registro').parentElement!;
    for (const nombre of ['Nuevo civil', 'Nuevo penal', 'Nuevo tutelas']) {
      expect(within(acciones).getByRole('link', { name: nombre })).toBeInTheDocument();
    }
    fireEvent.click(within(acciones).getByRole('link', { name: 'Nuevo penal' }));
    expect(await screen.findByRole('heading', { name: 'Nuevo registro penal' })).toBeInTheDocument();
  });
});

describe('carga masiva', () => {
  const abrir = async () => {
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Carga masiva (Excel)' }));
  };
  const archivo = () =>
    new File(['x'], 'registros.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const elegir = () =>
    fireEvent.change(screen.getByLabelText('Archivo Excel (.xlsx)'), { target: { files: [archivo()] } });

  it('envía el archivo como multipart con el modo y muestra el resumen', async () => {
    vi.stubEnv('VITE_DOCUMENTOS', 'api'); // modo API (rollback): ver tests/documentos-navegador.test.tsx para el modo por defecto
    const { llamadas } = instalarApi((l) =>
      l.ruta === '/procesos/importar'
        ? {
            status: 200,
            body: {
              modo: 'upsert',
              hojas: ['civil'],
              creados: 4,
              actualizados: 2,
              eliminados: 0,
              errores: [{ hoja: 'CIVIL', fila: 9, mensaje: 'Fila sin radicado' }],
            },
          }
        : undefined,
    );
    await abrir();
    expect(screen.getByRole('button', { name: 'Importar archivo' })).toBeDisabled();
    elegir();
    fireEvent.click(screen.getByRole('button', { name: 'Importar archivo' }));

    const estado = await screen.findByRole('status');
    expect(within(estado).getByText('4')).toBeInTheDocument();
    expect(within(estado).getByText('Fila sin radicado')).toBeInTheDocument();

    const imp = llamadas.find((l) => l.ruta === '/procesos/importar')!;
    expect(imp.metodo).toBe('POST');
    expect(rutaDe(imp).searchParams.get('modo')).toBe('upsert');
    expect(imp.body).toBeInstanceOf(FormData);
    expect((imp.body as FormData).get('archivo')).toBeInstanceOf(File);
    expect(imp.headers['content-type']).toBeUndefined();
    expect(imp.headers.authorization).toBe('Bearer jwt-123');
  });

  it('exige confirmación explícita para los modos que eliminan', async () => {
    instalarApi();
    await abrir();
    elegir();
    fireEvent.click(screen.getByRole('radio', { name: /Sincronizar/ }));
    expect(screen.getByRole('button', { name: 'Importar archivo' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /elimina procesos/ }));
    expect(screen.getByRole('button', { name: 'Importar archivo' })).toBeEnabled();
  });

  it('muestra el error del servidor (403) sin mostrar resumen', async () => {
    vi.stubEnv('VITE_DOCUMENTOS', 'api'); // modo API (rollback): ver tests/documentos-navegador.test.tsx para el modo por defecto
    instalarApi((l) =>
      l.ruta === '/procesos/importar'
        ? { status: 403, body: { error: 'No puedes modificar el proceso X: pertenece a otro usuario' } }
        : undefined,
    );
    await abrir();
    elegir();
    fireEvent.click(screen.getByRole('button', { name: 'Importar archivo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('pertenece a otro usuario');
    expect(screen.getByRole('alert')).toHaveTextContent('No se aplicó ningún cambio');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('recarga los listados tras importar', async () => {
    vi.stubEnv('VITE_DOCUMENTOS', 'api'); // modo API (rollback): ver tests/documentos-navegador.test.tsx para el modo por defecto
    const { llamadas } = instalarApi((l) =>
      l.ruta === '/procesos/importar'
        ? { status: 200, body: { modo: 'upsert', hojas: ['civil'], creados: 1, actualizados: 0, eliminados: 0, errores: [] } }
        : undefined,
    );
    await abrir();
    await waitFor(() => expect(listados(llamadas)).toHaveLength(3));
    elegir();
    fireEvent.click(screen.getByRole('button', { name: 'Importar archivo' }));
    await screen.findByRole('status');
    await waitFor(() => expect(listados(llamadas)).toHaveLength(6));
  });
});

describe('cierre de sesión', () => {
  it('limpia el token, vuelve al login y la ruta protegida deja de ser accesible', async () => {
    const { llamadas } = instalarApi();
    await montar();
    await screen.findByRole('heading', { name: 'Tablero' });
    expect(sesionGuardada()).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    await waitFor(() => expect(sesionGuardada()).toBeNull());

    // Tras cerrar sesión no se hacen más peticiones de datos.
    const datos = () => llamadas.filter((l) => l.ruta !== '/auth/v1/logout').length;
    const tras = datos();
    await new Promise((r) => setTimeout(r, 50));
    expect(datos()).toBe(tras);
  });

  it('una sesión expirada (401) también limpia la sesión guardada', async () => {
    instalarApi((l) => (esListado(l, 'civil') ? errorPg(401, 'JWT expired', 'PGRST303') : undefined));
    await montar();
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    await waitFor(() => expect(sesionGuardada()).toBeNull());
  });
});

describe('cierre por inactividad', () => {
  const MIN = 60_000;
  const actividadHace = (ms: number) => localStorage.setItem('lbs-ultima-actividad', String(Date.now() - ms));
  const espera = { timeout: 3000 };

  it('avisa antes del cierre y "Seguir conectado" mantiene la sesión', async () => {
    instalarApi();
    await montar();
    await screen.findByRole('heading', { name: 'Tablero' });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    actividadHace(4.5 * MIN);
    const aviso = await screen.findByRole('alertdialog', { name: '¿Sigues ahí?' }, espera);
    expect(aviso).toHaveTextContent(/se cerrará en 0:[0-3]\d tras 5 minutos sin actividad/);
    await waitFor(() => expect(within(aviso).getByRole('button', { name: 'Seguir conectado' })).toHaveFocus());

    fireEvent.click(within(aviso).getByRole('button', { name: 'Seguir conectado' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(Date.now() - Number(localStorage.getItem('lbs-ultima-actividad'))).toBeLessThan(1000);
    expect(sesionGuardada()).not.toBeNull();
  });

  it('a los 5 minutos sin actividad cierra la sesión y lo explica al ingresar', async () => {
    const { llamadas } = instalarApi();
    await montar();
    await screen.findByRole('heading', { name: 'Tablero' });
    actividadHace(5 * MIN + 1000);

    expect(await screen.findByRole('button', { name: 'Entrar' }, espera)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Tu sesión se cerró tras 5 minutos sin actividad.');
    await waitFor(() => expect(sesionGuardada()).toBeNull());
    expect(llamadas.some((l) => l.ruta === '/auth/v1/logout')).toBe(true);
  });

  it('la actividad (en esta u otra pestaña) reinicia la cuenta', async () => {
    instalarApi();
    await montar();
    await screen.findByRole('heading', { name: 'Tablero' });
    actividadHace(4.5 * MIN);
    await screen.findByRole('alertdialog', {}, espera);
    // Otra pestaña registra actividad: el aviso desaparece aquí también.
    actividadHace(0);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(), espera);
  });

  it('al volver con una sesión guardada tras más de 5 minutos, pide entrar de nuevo sin cargar datos', async () => {
    actividadHace(20 * MIN);
    const { llamadas } = instalarApi();
    await montar();
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Tu sesión se cerró tras 5 minutos sin actividad.');
    await waitFor(() => expect(sesionGuardada()).toBeNull());
    expect(llamadas.filter((l) => l.rpc || l.ruta === '/rest/v1/profiles')).toEqual([]);
  });

  it('cerrar sesión a mano no muestra el aviso de inactividad', async () => {
    localStorage.setItem('lbs-motivo-cierre', 'inactividad');
    instalarApi();
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar sesión' }));
    await screen.findByRole('button', { name: 'Entrar' });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('errores visibles para el usuario', () => {
  it('avisa si no se puede cargar el resumen y permite reintentar', async () => {
    let falla = true;
    instalarApi((l) => {
      if (esRpc(l, 'resumen_procesos') && falla) {
        falla = false;
        return errorPg(500, 'Error interno', 'XX000');
      }
      return undefined;
    });
    await montar('/tablero?tipos=civil');
    const alerta = await screen.findByText(/No se pudo cargar el resumen/);
    expect(alerta).toHaveTextContent('El servidor tuvo un problema');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByText(/No se pudo cargar el resumen/)).not.toBeInTheDocument());
  });

  it('avisa si no se pueden cargar las opciones de los filtros', async () => {
    instalarApi((l) => (esRpc(l, 'clasificaciones_procesos') ? errorPg(500, 'Error interno', 'XX000') : undefined));
    await montar('/tablero?tipos=civil');
    expect(await screen.findByText(/No se pudieron cargar las opciones de los filtros/)).toBeInTheDocument();
  });

  it('indica cuando el servidor no responde, conserva la sesión y permite reintentar', async () => {
    const { fetchMock } = instalarApi();
    fetchMock.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    await montar('/tablero?tipos=civil');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor');
    expect(sesionGuardada()).not.toBeNull();

    instalarApi();
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: 'Tablero' })).toBeInTheDocument();
  });

  it('muestra el aviso de archivo demasiado grande al importar', async () => {
    vi.stubEnv('VITE_DOCUMENTOS', 'api'); // modo API (rollback): ver tests/documentos-navegador.test.tsx para el modo por defecto
    instalarApi((l) =>
      l.ruta === '/procesos/importar'
        ? { status: 413, body: { error: 'El archivo supera el máximo de 20 MB' } }
        : undefined,
    );
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Carga masiva (Excel)' }));
    fireEvent.change(screen.getByLabelText('Archivo Excel (.xlsx)'), {
      target: { files: [new File(['x'], 'grande.xlsx')] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Importar archivo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('demasiado grande');
  });

  it('un error de red durante la importación se explica sin mostrar éxito', async () => {
    vi.stubEnv('VITE_DOCUMENTOS', 'api'); // modo API (rollback): ver tests/documentos-navegador.test.tsx para el modo por defecto
    const { fetchMock } = instalarApi();
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Carga masiva (Excel)' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fetchMock.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    fireEvent.change(screen.getByLabelText('Archivo Excel (.xlsx)'), {
      target: { files: [new File(['x'], 'a.xlsx')] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Importar archivo' }));
    const alertas = await screen.findAllByRole('alert');
    expect(alertas.some((a) => a.textContent === 'No se pudo conectar con el servidor.')).toBe(true);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('reasignación de procesos (superadmin)', () => {
  const ADMIN = { ...USUARIO, rol: 'superadmin' };
  const LUIS = { id: '55555555-5555-4555-8555-555555555555', email: 'luis@example.com', nombre: 'Luis', rol: 'usuario', estado: 'aprobado', created_at: '' };
  const BLOQ = { ...LUIS, id: '77777777-7777-4777-8777-777777777777', email: 'b@example.com', nombre: 'Bea', estado: 'bloqueado' };
  const civiles = [
    procesoEjemplo('11001 2005 00001', { id: 1, user_id: BLOQ.id }),
    procesoEjemplo('11001 2005 00002', { id: 2, user_id: LUIS.id }),
    procesoEjemplo('11001 2005 00003', { id: 3, user_id: null }),
  ];
  const api = () =>
    instalarApi((l) => {
      if (l.ruta === '/rest/v1/profiles' && !l.url.includes('id=eq.')) return { status: 200, body: [{ ...ADMIN, created_at: '' }, LUIS, BLOQ] };
      if (esListado(l, 'civil')) return { status: 200, body: { total: civiles.length, items: civiles } };
      if (esRpc(l, 'reasignar_procesos')) return { status: 200, body: (args(l).p_radicados as string[]).length - 1 };
    });

  it('muestra el responsable y reasigna varios seleccionados a una cuenta aprobada', async () => {
    conSesion(ADMIN);
    const { llamadas } = api();
    await montar();
    const seccion = await screen.findByRole('region', { name: 'Civil' });
    const tabla = within(seccion).getByRole('table');
    await within(tabla).findByText('Bea');
    expect(within(tabla).getByText('Sin asignar')).toBeInTheDocument();

    fireEvent.click(within(tabla).getByLabelText('Seleccionar todos los procesos civil de esta página'));
    const barra = within(seccion).getByRole('region', { name: 'Selección Civil' });
    expect(barra).toHaveTextContent('3 seleccionados');
    fireEvent.click(within(barra).getByRole('button', { name: 'Reasignar seleccionados' }));
    const destino = within(barra).getByLabelText('Reasignar 3 procesos a');
    // La cuenta bloqueada no es un destino posible.
    expect(within(destino).queryByText(/Bea/)).not.toBeInTheDocument();
    fireEvent.change(destino, { target: { value: LUIS.id } });
    fireEvent.click(within(barra).getByRole('button', { name: 'Reasignar' }));

    expect(await within(seccion).findByRole('status')).toHaveTextContent(
      '2 procesos reasignados a Luis; 1 proceso ya estaba a su cargo.',
    );
    const r = llamadas.find((l) => esRpc(l, 'reasignar_procesos'));
    expect(r && args(r)).toEqual({ p_tipo: 'civil', p_radicados: civiles.map((p) => p.radicado), p_destino: LUIS.id });
    expect(within(seccion).queryByRole('region', { name: 'Selección Civil' })).not.toBeInTheDocument();
  });

  it('reasigna un proceso desde su fila', async () => {
    conSesion(ADMIN);
    const { llamadas } = api();
    await montar();
    const seccion = await screen.findByRole('region', { name: 'Civil' });
    fireEvent.click(await within(seccion).findByRole('button', { name: 'Reasignar 11001 2005 00001' }));
    const destino = within(seccion).getByLabelText('Reasignar el proceso 11001 2005 00001 a');
    fireEvent.change(destino, { target: { value: LUIS.id } });
    fireEvent.click(within(seccion).getByRole('button', { name: 'Reasignar' }));
    await within(seccion).findByRole('status');
    const r = llamadas.find((l) => esRpc(l, 'reasignar_procesos'));
    expect(r && args(r).p_radicados).toEqual(['11001 2005 00001']);
  });

  it('un usuario normal no ve selección, responsable ni reasignación', async () => {
    instalarApi((l) => (esListado(l, 'civil') ? { status: 200, body: { total: 1, items: [civiles[0]] } } : undefined));
    await montar();
    const seccion = await screen.findByRole('region', { name: 'Civil' });
    await within(seccion).findByText(/1 resultado/);
    expect(within(seccion).queryByRole('columnheader', { name: 'Responsable' })).not.toBeInTheDocument();
    expect(within(seccion).queryByRole('button', { name: /^Reasignar/ })).not.toBeInTheDocument();
    expect(within(seccion).queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
