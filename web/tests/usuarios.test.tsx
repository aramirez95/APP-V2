import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import { SESION, instalarApi } from './mockApi';

const ADMIN = { ...SESION, user: { ...SESION.user, rol: 'superadmin' } };
const pendiente = { id: 5, email: 'luis@example.com', nombre: 'Luis', rol: 'usuario', estado: 'pendiente', created_at: '' };

function montar(ruta: string, sesion: unknown) {
  localStorage.setItem('lbs.sesion', JSON.stringify(sesion));
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => localStorage.clear());

describe('usuarios (superadmin)', () => {
  it('el superadmin ve los pendientes y puede aprobarlos', async () => {
    const { llamadas } = instalarApi((l) => {
      const ruta = new URL(l.url).pathname;
      if (ruta === '/admin/usuarios') return { status: 200, body: { items: [pendiente] } };
      if (ruta === '/admin/usuarios/5/aprobar') return { status: 200, body: { ...pendiente, estado: 'aprobado' } };
    });
    montar('/usuarios', ADMIN);
    expect(await screen.findByText('luis@example.com')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }));
    await screen.findByText('luis@example.com');
    expect(llamadas.some((l) => l.metodo === 'POST' && l.url.endsWith('/admin/usuarios/5/aprobar'))).toBe(true);
  });

  it('un usuario normal no accede a /usuarios ni ve el enlace', async () => {
    instalarApi();
    montar('/usuarios', SESION);
    expect(await screen.findByRole('heading', { name: 'Tablero' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Usuarios' })).toBeNull();
  });
});
