import { render, screen, waitFor } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/auth/AuthContext';
import { SESION as SESION_BASE, instalarApi, type Llamada } from './mockApi';

let fetchMock: ReturnType<typeof instalarApi>['fetchMock'];
let respuestasAuth: { status: number; body: unknown }[] = [];

/** Encola la respuesta de la siguiente petición a /auth/*; el resto usa las respuestas por defecto. */
function responder(status: number, body: unknown) {
  respuestasAuth.push({ status, body });
}

function montar(ruta: string) {
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

function escribir(etiqueta: string, valor: string) {
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });
}

beforeEach(() => {
  respuestasAuth = [];
  ({ fetchMock } = instalarApi((l: Llamada) =>
    new URL(l.url).pathname.startsWith('/auth/') ? respuestasAuth.shift() : undefined,
  ));
});

const SESION = SESION_BASE;
const llamadasAuth = () => fetchMock.mock.calls.filter(([u]) => new URL(u).pathname.startsWith('/auth/'));

describe('login', () => {
  it('guarda el token y redirige al tablero', async () => {
    responder(200, SESION);
    montar('/ingresar');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('heading', { name: 'Tablero' })).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem('lbs.sesion')!)).toEqual(SESION);

    const [url, init] = llamadasAuth()[0]!;
    expect(url).toMatch(/\/auth\/login$/);
    expect(JSON.parse(init!.body as string)).toEqual({ email: 'ana@example.com', password: 'clave-segura-1' });
  });

  it('muestra un error claro con credenciales incorrectas y no guarda sesión', async () => {
    responder(401, { error: 'Credenciales inválidas' });
    montar('/ingresar');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'mala-clave-123');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos.');
    expect(localStorage.getItem('lbs.sesion')).toBeNull();
  });

  it('muestra el mensaje del servidor si la cuenta está pendiente de autorización', async () => {
    responder(403, { error: 'Tu cuenta está pendiente de autorización por un administrador' });
    montar('/ingresar');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('pendiente de autorización');
    expect(localStorage.getItem('lbs.sesion')).toBeNull();
  });

  it('valida en el cliente sin llamar a la API', async () => {
    montar('/ingresar');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByText(/email válido/)).toBeInTheDocument();
    expect(screen.getByText('Escribe tu contraseña')).toBeInTheDocument();
    expect(llamadasAuth()).toHaveLength(0);
  });

  it('avisa cuando el servidor no responde', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    montar('/ingresar');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor');
  });
});

describe('registro', () => {
  it('crea la cuenta pendiente: muestra el aviso y no inicia sesión', async () => {
    responder(201, { user: { ...SESION.user, rol: 'usuario', estado: 'pendiente' }, mensaje: 'ok' });
    montar('/registro');
    escribir('Nombre', ' Ana ');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(await screen.findByRole('status')).toHaveTextContent('pendiente de autorización');
    expect(localStorage.getItem('lbs.sesion')).toBeNull();
    const [url, init] = llamadasAuth()[0]!;
    expect(url).toMatch(/\/auth\/register$/);
    expect(JSON.parse(init!.body as string)).toEqual({ nombre: 'Ana', email: 'ana@example.com', password: 'clave-segura-1' });
  });

  it('rechaza contraseñas cortas en el cliente', async () => {
    montar('/registro');
    escribir('Nombre', 'Ana');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'corta');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByText('La contraseña debe tener al menos 8 caracteres')).toBeInTheDocument();
    expect(llamadasAuth()).toHaveLength(0);
  });

  it('explica el error 409 de email ya registrado', async () => {
    responder(409, { error: 'El email ya está registrado' });
    montar('/registro');
    escribir('Nombre', 'Ana');
    escribir('Email', 'ana@example.com');
    escribir('Contraseña', 'clave-segura-1');
    fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe una cuenta con ese email');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Crear cuenta' })).toBeEnabled());
  });
});

describe('rutas', () => {
  it('sin sesión, /tablero redirige a /ingresar', async () => {
    montar('/tablero');
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
  });

  it('con sesión, /ingresar redirige al tablero y se puede cerrar sesión', async () => {
    localStorage.setItem('lbs.sesion', JSON.stringify(SESION));
    montar('/ingresar');
    expect(await screen.findByRole('heading', { name: 'Tablero' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }));
    expect(await screen.findByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(localStorage.getItem('lbs.sesion')).toBeNull();
  });
});
