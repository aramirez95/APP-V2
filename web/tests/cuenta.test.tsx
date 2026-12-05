import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import { USUARIO, conSesion, instalarApi, sesionSupabase } from './mockApi';

async function montar() {
  render(
    <MemoryRouter initialEntries={['/cuenta']}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.queryByText('Cargando…')).not.toBeInTheDocument());
  await screen.findByRole('heading', { name: 'Mi cuenta' });
}

const rellenar = (actual: string, nueva: string, repetida = nueva) => {
  fireEvent.change(screen.getByLabelText('Contraseña actual'), { target: { value: actual } });
  fireEvent.change(screen.getByLabelText('Contraseña nueva'), { target: { value: nueva } });
  fireEvent.change(screen.getByLabelText('Repite la contraseña nueva'), { target: { value: repetida } });
  fireEvent.click(screen.getByRole('button', { name: 'Cambiar contraseña' }));
};

describe('mi cuenta', () => {
  it('valida la contraseña actual y luego guarda la nueva', async () => {
    conSesion(USUARIO);
    const { llamadas } = instalarApi((l) => {
      if (l.ruta === '/auth/v1/user' && l.metodo === 'PUT') return { status: 200, body: sesionSupabase().user };
    });
    await montar();
    rellenar('Actual-123', 'Nueva-12345');
    expect(await screen.findByText(/Contraseña actualizada/)).toBeInTheDocument();
    const entrada = llamadas.find((l) => l.ruta === '/auth/v1/token');
    expect(entrada?.body).toMatchObject({ email: USUARIO.email, password: "Actual-123" });
    const cambio = llamadas.find((l) => l.ruta === '/auth/v1/user' && l.metodo === 'PUT');
    expect(cambio?.body).toMatchObject({ password: 'Nueva-12345' });
    expect(screen.getByLabelText('Contraseña actual')).toHaveValue('');
  });

  it('no guarda si la actual es incorrecta', async () => {
    conSesion(USUARIO);
    const { llamadas } = instalarApi((l) => {
      if (l.ruta === '/auth/v1/token') {
        return { status: 400, body: { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' } };
      }
    });
    await montar();
    rellenar('mala', 'Nueva-12345');
    expect(await screen.findByText('La contraseña actual no es correcta')).toBeInTheDocument();
    expect(llamadas.some((l) => l.ruta === '/auth/v1/user')).toBe(false);
  });

  it('valida largo, coincidencia y que sea distinta, sin llamar a Supabase', async () => {
    conSesion(USUARIO);
    const { llamadas } = instalarApi(() => undefined);
    await montar();
    const antes = llamadas.length;
    rellenar('Actual-123', 'corta');
    expect(await screen.findByText(/al menos 8 caracteres/)).toBeInTheDocument();
    rellenar('Actual-123', 'Nueva-12345', 'Otra-123456');
    expect(await screen.findByText('Las contraseñas nuevas no coinciden.')).toBeInTheDocument();
    rellenar('Actual-123', 'Actual-123');
    expect(await screen.findByText(/distinta de la actual/)).toBeInTheDocument();
    expect(llamadas.length).toBe(antes);
  });
});
