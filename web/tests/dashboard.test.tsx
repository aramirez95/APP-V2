import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import { SESION, instalarApi, procesoEjemplo, type Llamada } from './mockApi';

function montar(ruta = '/tablero') {
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const rutaDe = (l: Llamada) => new URL(l.url);
const listados = (llamadas: Llamada[]) => llamadas.filter((l) => /^\/procesos\/(civil|penal|tutela)$/.test(rutaDe(l).pathname));

beforeEach(() => {
  localStorage.setItem('lbs.sesion', JSON.stringify(SESION));
});

describe('autenticación', () => {
  it('sin token redirige a /ingresar y no llama a la API de datos', async () => {
    localStorage.clear();
    const { llamadas } = instalarApi();
    montar('/tablero');
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(llamadas).toHaveLength(0);
  });

  it('envía el token en cada petición', async () => {
    const { llamadas } = instalarApi();
    montar();
    await screen.findByRole('heading', { name: 'Tablero' });
    await waitFor(() => expect(listados(llamadas)).toHaveLength(3));
    for (const l of llamadas) expect(l.headers.Authorization).toBe('Bearer jwt-123');
  });

  it('si la API responde 401 (token expirado) cierra la sesión y vuelve a /ingresar', async () => {
    instalarApi((l) => (rutaDe(l).pathname === '/dashboard' ? { status: 401, body: { error: 'Token inválido o expirado' } } : undefined));
    montar();
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(localStorage.getItem('lbs.sesion')).toBeNull();
  });
});

describe('listado y tipos de proceso', () => {
  it('muestra los tres tipos con sus resultados y los totales', async () => {
    instalarApi(
      (l) =>
        rutaDe(l).pathname === '/dashboard'
          ? { status: 200, body: { alcance: 'todos', total: 7, mios: 2, porTipo: { civil: 5, penal: 1, tutela: 1 } } }
          : undefined,
      (l) =>
        rutaDe(l).pathname === '/procesos/civil'
          ? { status: 200, body: { tipo: 'civil', total: 1, items: [procesoEjemplo('2587540890012005 00025')], limit: 20, offset: 0 } }
          : undefined,
    );
    montar();
    expect(await screen.findByText('2587540890012005 00025')).toBeInTheDocument();
    expect(screen.getByText('Bancolombia SA')).toBeInTheDocument();
    expect(await screen.findByText('7')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Civil' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Penal' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Tutelas' })).toBeInTheDocument();
  });

  it('permite elegir qué tipos proyectar', async () => {
    const { llamadas } = instalarApi();
    montar();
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
    montar('/tablero?tipos=penal&nombre=Rosa&mios=1');
    await screen.findByRole('heading', { name: 'Penal' });
    expect(screen.queryByRole('heading', { name: 'Civil' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Rosa');
    await waitFor(() => expect(listados(llamadas)).toHaveLength(1));
    const q = rutaDe(listados(llamadas)[0]!).searchParams;
    expect(q.get('nombre')).toBe('Rosa');
    expect(q.get('mios')).toBe('true');
  });
});

describe('filtros', () => {
  it('envía los filtros como parámetros de búsqueda a cada tipo seleccionado', async () => {
    const { llamadas } = instalarApi((l) =>
      rutaDe(l).pathname === '/catalogos'
        ? {
            status: 200,
            body: { estados: ['Despacho', 'Secretaria'], jurisdicciones: ['Civil'], clasificaciones: ['Ejecutivo', 'Verbal'] },
          }
        : undefined,
    );
    montar();
    await screen.findByRole('option', { name: 'Verbal' });
    const antes = listados(llamadas).length;

    fireEvent.change(screen.getByLabelText('Número de proceso'), { target: { value: '2587 00025' } });
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Bancolombia' } });
    fireEvent.change(screen.getByLabelText('Número de identificación'), { target: { value: '8909039388' } });
    fireEvent.change(screen.getByLabelText('Jurisdicción'), { target: { value: 'Civil' } });
    fireEvent.change(screen.getByLabelText('Clasificación'), { target: { value: 'Verbal' } });
    fireEvent.change(screen.getByLabelText('Estado'), { target: { value: 'Despacho' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Solo mis procesos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }));

    await waitFor(() => expect(listados(llamadas).length).toBe(antes + 3));
    for (const l of listados(llamadas).slice(antes)) {
      const q = rutaDe(l).searchParams;
      expect(Object.fromEntries(q)).toMatchObject({
        radicado: '2587 00025',
        nombre: 'Bancolombia',
        identificacion: '8909039388',
        jurisdiccion: 'Civil',
        clasificacion: 'Verbal',
        estado: 'Despacho',
        mios: 'true',
        limit: '20',
        offset: '0',
      });
    }
  });

  it('limpiar quita los filtros', async () => {
    const { llamadas } = instalarApi();
    montar('/tablero?radicado=123');
    await screen.findByRole('heading', { name: 'Civil' });
    expect(screen.getByLabelText('Número de proceso')).toHaveValue('123');

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    await waitFor(() => expect(screen.getByLabelText('Número de proceso')).toHaveValue(''));
    const ultimo = listados(llamadas).at(-1)!;
    expect(rutaDe(ultimo).searchParams.has('radicado')).toBe(false);
  });

  it('muestra un mensaje cuando no hay resultados', async () => {
    instalarApi();
    montar('/tablero?tipos=civil');
    expect(await screen.findByText(/No hay procesos civil con estos filtros/)).toBeInTheDocument();
  });

  it('muestra el error de carga con opción de reintentar', async () => {
    let falla = true;
    instalarApi((l) => {
      if (rutaDe(l).pathname === '/procesos/civil' && falla) {
        falla = false;
        return { status: 500, body: { error: 'Error interno' } };
      }
      return undefined;
    });
    montar('/tablero?tipos=civil');
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar los procesos');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText(/No hay procesos civil/)).toBeInTheDocument();
  });
});

describe('creación de registros', () => {
  it('ofrece un acceso de creación por cada tipo y navega al formulario', async () => {
    instalarApi();
    montar('/tablero?tipos=civil');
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
    montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Carga masiva (Excel)' }));
  };
  const archivo = () =>
    new File(['x'], 'registros.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const elegir = () =>
    fireEvent.change(screen.getByLabelText('Archivo Excel (.xlsx)'), { target: { files: [archivo()] } });

  it('envía el archivo como multipart con el modo y muestra el resumen', async () => {
    const { llamadas } = instalarApi((l) =>
      rutaDe(l).pathname === '/procesos/importar'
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

    const imp = llamadas.find((l) => rutaDe(l).pathname === '/procesos/importar')!;
    expect(imp.metodo).toBe('POST');
    expect(rutaDe(imp).searchParams.get('modo')).toBe('upsert');
    expect(imp.body).toBeInstanceOf(FormData);
    expect((imp.body as FormData).get('archivo')).toBeInstanceOf(File);
    expect(imp.headers['Content-Type']).toBeUndefined();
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
    instalarApi((l) =>
      rutaDe(l).pathname === '/procesos/importar'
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
    const { llamadas } = instalarApi((l) =>
      rutaDe(l).pathname === '/procesos/importar'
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
    montar();
    await screen.findByRole('heading', { name: 'Tablero' });
    expect(localStorage.getItem('lbs.sesion')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));

    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(localStorage.getItem('lbs.sesion')).toBeNull();

    // Tras cerrar sesión no se hacen más peticiones autenticadas.
    const tras = llamadas.length;
    await new Promise((r) => setTimeout(r, 50));
    expect(llamadas.length).toBe(tras);
  });

  it('un token expirado (401) también limpia el token guardado', async () => {
    instalarApi((l) => (rutaDe(l).pathname === '/procesos/civil' ? { status: 401, body: { error: 'Token inválido o expirado' } } : undefined));
    montar();
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(localStorage.getItem('lbs.sesion')).toBeNull();
  });
});

describe('errores visibles para el usuario', () => {
  it('avisa si no se puede cargar el resumen y permite reintentar', async () => {
    let falla = true;
    instalarApi((l) => {
      if (rutaDe(l).pathname === '/dashboard' && falla) {
        falla = false;
        return { status: 500, body: { error: 'Error interno' } };
      }
      return undefined;
    });
    montar('/tablero?tipos=civil');
    const alerta = await screen.findByText(/No se pudo cargar el resumen/);
    expect(alerta).toHaveTextContent('El servidor tuvo un problema');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByText(/No se pudo cargar el resumen/)).not.toBeInTheDocument());
  });

  it('avisa si no se pueden cargar las opciones de los filtros', async () => {
    instalarApi((l) => (rutaDe(l).pathname === '/catalogos' ? { status: 500, body: { error: 'Error interno' } } : undefined));
    montar('/tablero?tipos=civil');
    expect(await screen.findByText(/No se pudieron cargar las opciones de los filtros/)).toBeInTheDocument();
  });

  it('indica cuando el servidor no responde', async () => {
    const { fetchMock } = instalarApi();
    fetchMock.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    montar('/tablero?tipos=civil');
    const alertas = await screen.findAllByRole('alert');
    expect(alertas.some((a) => /No se pudo conectar con el servidor/.test(a.textContent ?? ''))).toBe(true);
  });

  it('muestra el aviso de archivo demasiado grande al importar', async () => {
    instalarApi((l) =>
      rutaDe(l).pathname === '/procesos/importar'
        ? { status: 413, body: { error: 'El archivo supera el máximo de 20 MB' } }
        : undefined,
    );
    montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Carga masiva (Excel)' }));
    fireEvent.change(screen.getByLabelText('Archivo Excel (.xlsx)'), {
      target: { files: [new File(['x'], 'grande.xlsx')] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Importar archivo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('demasiado grande');
  });

  it('un error de red durante la importación se explica sin mostrar éxito', async () => {
    const { fetchMock } = instalarApi();
    montar();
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
