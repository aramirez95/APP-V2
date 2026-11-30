import { render, screen, waitFor } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { supabase } from '../src/lib/supabase';
import { AuthProvider } from '../src/auth/AuthContext';
import {
  CLAVE_SESION,
  USUARIO,
  conSesion,
  errorAuth,
  instalarApi,
  usarPerfil,
  type Llamada,
  type Resultado,
} from './mockApi';

let api: ReturnType<typeof instalarApi>;
let respuestasAuth: Resultado[] = [];

/** Encola la respuesta de la siguiente petición a Supabase Auth; el resto usa las respuestas por defecto. */
function responder(r: Resultado) {
  respuestasAuth.push(r);
}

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

function escribir(etiqueta: string, valor: string) {
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });
}

beforeEach(() => {
  respuestasAuth = [];
  api = instalarApi((l: Llamada) =>
    ['/auth/v1/token', '/auth/v1/signup'].includes(l.ruta) ? respuestasAuth.shift() : undefined,
  );
});

const llamadasAuth = () => api.llamadas.filter((l) => l.ruta === '/auth/v1/token' || l.ruta === '/auth/v1/signup');
const sesionGuardada = () => localStorage.getItem(CLAVE_SESION);

describe('login', () => {
  it('inicia sesión con Supabase Auth, lee el perfil y redirige al tablero', async () => {
    await montar('/ingresar');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('heading', { name: 'Tablero' })).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(sesionGuardada()).not.toBeNull();

    const [login] = llamadasAuth();
    expect(login!.url).toMatch(/\/auth\/v1\/token\?grant_type=password$/);
    expect(login!.body).toMatchObject({ email: 'ana@example.com', password: 'clave-segura-1' });
    const perfil = api.llamadas.find((l) => l.ruta === '/rest/v1/profiles')!;
    expect(perfil.url).toContain(`id=eq.${USUARIO.id}`);
    expect(perfil.headers.authorization).toBe('Bearer jwt-123');
  });

  it('muestra un error claro con credenciales incorrectas y no guarda sesión', async () => {
    responder(errorAuth(400, 'invalid_credentials', 'Invalid login credentials'));
    await montar('/ingresar');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'mala-clave-123');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.');
    expect(sesionGuardada()).toBeNull();
  });

  it('si la cuenta está pendiente de autorización, lo explica y cierra la sesión de Supabase', async () => {
    usarPerfil({ ...USUARIO, estado: 'pendiente' });
    await montar('/ingresar');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('pendiente de autorización');
    await waitFor(() => expect(sesionGuardada()).toBeNull());
    expect(screen.queryByRole('heading', { name: 'Tablero' })).not.toBeInTheDocument();
  });

  it('pide confirmar el email si Supabase lo exige', async () => {
    responder(errorAuth(400, 'email_not_confirmed', 'Email not confirmed'));
    await montar('/ingresar');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Confirma tu email');
  });

  it('valida en el cliente sin llamar a Supabase', async () => {
    await montar('/ingresar');
    fireEvent.click(await screen.findByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText(/email válido/)).toBeInTheDocument();
    expect(screen.getByText('Escribe tu contraseña')).toBeInTheDocument();
    expect(llamadasAuth()).toHaveLength(0);
  });

  it('avisa cuando el servidor no responde', async () => {
    await montar('/ingresar');
    await screen.findByRole('button', { name: 'Entrar' });
    api.fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor');
  });
});

describe('registro', () => {
  it('crea la cuenta pendiente con signUp: muestra el aviso, pide confirmar el email y no inicia sesión', async () => {
    await montar('/registro');
    escribir('Nombre', ' Ana ');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    const aviso = await screen.findByRole('status');
    expect(aviso).toHaveTextContent('pendiente de autorización');
    expect(aviso).toHaveTextContent('confirmar tu dirección');
    expect(sesionGuardada()).toBeNull();
    const [registro] = llamadasAuth();
    expect(registro!.ruta).toBe('/auth/v1/signup');
    expect(registro!.body).toMatchObject({ email: 'ana@example.com', password: 'clave-segura-1', data: { nombre: 'Ana' } });
  });

  it('si Supabase abre sesión al registrarse (sin confirmación de email), la cierra: la cuenta está pendiente', async () => {
    responder({ status: 200, body: { access_token: 'jwt-123', token_type: 'bearer', expires_in: 3600, refresh_token: 'r', user: { id: USUARIO.id, email: USUARIO.email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } } });
    await montar('/registro');
    escribir('Nombre', 'Ana');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    const aviso = await screen.findByRole('status');
    expect(aviso).not.toHaveTextContent('confirmar tu dirección');
    await waitFor(() => expect(sesionGuardada()).toBeNull());
  });

  it('rechaza contraseñas cortas en el cliente', async () => {
    await montar('/registro');
    escribir('Nombre', 'Ana');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'corta');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByText('La contraseña debe tener al menos 8 caracteres')).toBeInTheDocument();
    expect(llamadasAuth()).toHaveLength(0);
  });

  it('explica el error de email ya registrado', async () => {
    responder(errorAuth(422, 'user_already_exists', 'User already registered'));
    await montar('/registro');
    escribir('Nombre', 'Ana');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe una cuenta con ese email');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeEnabled());
  });
});

describe('rutas y sesión guardada', () => {
  it('sin sesión, /tablero redirige a /ingresar', async () => {
    await montar('/tablero');
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  });

  it('con sesión, /ingresar redirige al tablero y se puede cerrar sesión', async () => {
    conSesion();
    await montar('/ingresar');
    expect(await screen.findByRole('heading', { name: 'Tablero' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    await waitFor(() => expect(sesionGuardada()).toBeNull());
  });

  it('al abrir la app relee el perfil: un ascenso a superadmin se ve sin volver a iniciar sesión', async () => {
    conSesion({ ...USUARIO, rol: 'superadmin' });
    await montar('/usuarios');
    expect(await screen.findByRole('heading', { name: 'Usuarios' })).toBeInTheDocument();
  });

  it('si otra persona inicia sesión (p. ej. en otra pestaña), se valida su perfil y no queda el anterior', async () => {
    conSesion({ ...USUARIO, rol: 'superadmin' });
    await montar('/tablero');
    expect(await screen.findByRole('link', { name: 'Usuarios' })).toBeInTheDocument();

    usarPerfil({ ...USUARIO, id: '33333333-3333-4333-8333-333333333333', nombre: 'Beto', email: 'beto@example.com' });
    await supabase.auth.signInWithPassword({ email: 'beto@example.com', password: 'clave-segura-1' });

    expect(await screen.findByText('Beto')).toBeInTheDocument();
    expect(screen.queryByText('Ana')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Usuarios' })).not.toBeInTheDocument();
  });

  it('una sesión guardada de una cuenta que ya no está aprobada no entra', async () => {
    conSesion({ ...USUARIO, estado: 'rechazado' });
    await montar('/tablero');
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    await waitFor(() => expect(sesionGuardada()).toBeNull());
  });
});
