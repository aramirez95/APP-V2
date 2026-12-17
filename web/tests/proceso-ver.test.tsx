import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import { args, conSesion, esRpc, instalarApi, procesoEjemplo } from './mockApi';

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

  it('en un proceso ajeno no ofrece el enlace a modificar', async () => {
    instalarApi((l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: { ...existente, user_id: OTRO } } : undefined));
    await montar('/registros/civil/2587%200001');
    await screen.findByText('Bancolombia SA');
    expect(screen.queryByRole('link', { name: 'Modificar' })).not.toBeInTheDocument();
  });

  it('informa si el proceso no existe', async () => {
    instalarApi((l) => (esRpc(l, 'obtener_proceso') ? { status: 200, body: null } : undefined));
    await montar('/registros/civil/NOEXISTE');
    expect(await screen.findByRole('alert')).toHaveTextContent('El proceso no existe o ya fue eliminado.');
  });
});
