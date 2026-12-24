import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import { USUARIO, args, conSesion, esRpc, instalarApi, procesoEjemplo } from './mockApi';

const OTRO = '22222222-2222-4222-8222-222222222222';
const existente = procesoEjemplo('2587 0001', {
  observaciones: 'Texto de observaciones',
  detalle: { al_despacho: 'SI' },
  partes: [
    { rol: 'demandante', orden: 1, nombre: 'Bancolombia SA', identificacion: '890', tipo_identificacion: 'NIT', telefono: null, email: null, tarjeta_profesional: null },
  ],
});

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

describe('consulta de un proceso', () => {
  beforeEach(() => conSesion());

  it('muestra los datos en solo lectura y no escribe nada', async () => {
    const { llamadas } = instalarApi((l) =>
      esRpc(l, 'obtener_proceso') && args(l).p_radicado === '2587 0001' ? { status: 200, body: existente } : undefined,
    );
    await montar('/registros/civil/2587%200001');
    expect(await screen.findByText('Bancolombia SA')).toBeInTheDocument();
    expect(screen.getByText('Texto de observaciones')).toBeInTheDocument();
    expect(screen.getByText('SI')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Guardar|Crear/ })).not.toBeInTheDocument();
    expect(llamadas.some((l) => l.rpc === 'guardar_proceso' || l.rpc === 'eliminar_procesos')).toBe(false);
  });

  it('quien solo consulta (rol usuario) no ve el enlace a Modificar', async () => {
    conSesion({ ...USUARIO, rol: 'usuario' });
    instalarApi((l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: { ...existente, user_id: OTRO } } : undefined));
    await montar('/registros/civil/2587%200001');
    await screen.findByText('Bancolombia SA');
    expect(screen.queryByRole('link', { name: 'Modificar' })).not.toBeInTheDocument();
  });

  it('un funcionario ve Modificar también en procesos de otro', async () => {
    instalarApi((l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: { ...existente, user_id: OTRO } } : undefined));
    await montar('/registros/civil/2587%200001');
    expect(await screen.findByRole('link', { name: 'Modificar' })).toBeInTheDocument();
  });

  it('informa si el proceso no existe', async () => {
    instalarApi((l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: null } : undefined));
    await montar('/registros/civil/NOEXISTE');
    expect(await screen.findByRole('alert')).toHaveTextContent('El proceso no existe o ya fue eliminado.');
  });

  it('el administrador ve el enlace a Modificar en procesos ajenos y puede abrir el formulario', async () => {
    conSesion({ ...USUARIO, rol: 'superadmin' });
    instalarApi((l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: { ...existente, user_id: OTRO } } : undefined));
    await montar('/registros/civil/2587%200001');
    expect(await screen.findByRole('link', { name: 'Modificar' })).toBeInTheDocument();
  });

  it('el administrador abre el formulario de edición de un proceso ajeno', async () => {
    conSesion({ ...USUARIO, rol: 'superadmin' });
    instalarApi((l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: { ...existente, user_id: OTRO } } : undefined));
    await montar('/registros/civil/2587%200001/editar');
    expect(await screen.findByRole('button', { name: 'Guardar cambios' })).toBeInTheDocument();
  });
});
