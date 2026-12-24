import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import { validarBanco } from '../src/api/bancos';
import { USUARIO, conSesion, instalarApi, type Handler } from './mockApi';

async function montar() {
  render(
    <MemoryRouter initialEntries={['/bancos']}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument());
}

const BANCOS = [
  { id: 1, nombre: 'Bancolombia', tipo: 'Banco', correo_judicial: 'juridico@banco.test', correo_embargos: 'embargos@banco.test', activo: true, observaciones: null },
  { id: 2, nombre: 'Banco Ejemplo', tipo: 'Banco', correo_judicial: null, correo_embargos: null, activo: true, observaciones: null },
  { id: 3, nombre: 'Banco Cerrado', tipo: 'Banco', correo_judicial: null, correo_embargos: null, activo: false, observaciones: 'Liquidado' },
];
BANCOS.push({ id: 4, nombre: 'Cooperativa Ejemplo', tipo: 'Cooperativa financiera', correo_judicial: null, correo_embargos: null, activo: true, observaciones: null });
const lista: Handler = (l) => (l.ruta === '/rest/v1/bancos' && l.metodo === 'GET' ? { status: 200, body: BANCOS } : undefined);

beforeEach(() => conSesion());

describe('validarBanco', () => {
  const base = { nombre: ' Banco X ', tipo: 'Banco' as const, correo_judicial: ' a@b.co ', correo_embargos: '', activo: true, observaciones: ' ' };
  it('normaliza y exige nombre y correos con formato válido', () => {
    expect(validarBanco(base)).toEqual({ nombre: 'Banco X', tipo: 'Banco', correo_judicial: 'a@b.co', correo_embargos: null, activo: true, observaciones: null });
    expect(() => validarBanco({ ...base, nombre: ' ' })).toThrow('obligatorio');
    expect(() => validarBanco({ ...base, correo_embargos: 'no-es-correo' })).toThrow('embargos no es válido');
    expect(() => validarBanco({ ...base, tipo: 'Otro' as never })).toThrow('tipo de entidad');
  });
});

describe('página de bancos', () => {
  it('lista los bancos activos con sus correos, busca y puede mostrar los inactivos', async () => {
    instalarApi(lista);
    await montar();
    expect(await screen.findByText('Bancolombia')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'embargos@banco.test' })).toHaveAttribute('href', 'mailto:embargos@banco.test');
    expect(screen.queryByText('Banco Cerrado')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Solo bancos activos'));
    expect(screen.getByText('Banco Cerrado')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Buscar banco o correo'), { target: { value: 'juridico' } });
    expect(screen.queryByText('Banco Ejemplo')).not.toBeInTheDocument();
    expect(screen.getByText('Bancolombia')).toBeInTheDocument();
  });

  it('filtra por tipo de entidad', async () => {
    instalarApi(lista);
    await montar();
    expect(await screen.findByText('Cooperativa Ejemplo')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tipo de entidad', { selector: '#b-tipo-filtro' }), { target: { value: 'Cooperativa financiera' } });
    expect(screen.getByText('Cooperativa Ejemplo')).toBeInTheDocument();
    expect(screen.queryByText('Bancolombia')).not.toBeInTheDocument();
  });

  it('el funcionario agrega un banco', async () => {
    const { llamadas } = instalarApi(lista, (l) =>
      l.ruta === '/rest/v1/bancos' && l.metodo === 'POST' ? { status: 201, body: { id: 9, ...(l.body as object) } } : undefined,
    );
    await montar();
    fireEvent.click(await screen.findByRole('button', { name: 'Agregar banco' }));
    fireEvent.change(screen.getByLabelText('Nombre del banco'), { target: { value: 'Banco Nuevo' } });
    fireEvent.change(screen.getByLabelText('Correo de embargos'), { target: { value: 'x@nuevo.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(llamadas.some((l) => l.metodo === 'POST' && l.ruta === '/rest/v1/bancos')).toBe(true));
    const post = llamadas.find((l) => l.metodo === 'POST' && l.ruta === '/rest/v1/bancos')!;
    expect(post.body).toMatchObject({ nombre: 'Banco Nuevo', tipo: 'Banco', correo_embargos: 'x@nuevo.test', correo_judicial: null, activo: true });
  });

  it('el rol usuario solo consulta: no ve agregar, editar ni eliminar', async () => {
    conSesion({ ...USUARIO, rol: 'usuario' });
    instalarApi(lista);
    await montar();
    expect(await screen.findByText('Bancolombia')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Agregar banco' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Editar / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Eliminar / })).not.toBeInTheDocument();
  });
});
