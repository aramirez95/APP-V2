import { vi } from 'vitest';

// Simula, interceptando fetch, lo que responden Supabase (Auth, PostgREST y RPC) y la API Express.
// La URL del proyecto de pruebas es http://supabase.test (ver vite.config.ts).

/** Clave con la que supabase-js guarda la sesión en localStorage para ese proyecto. */
export const CLAVE_SESION = 'sb-supabase-auth-token';
export const TOKEN = 'jwt-123';

export const USUARIO = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'ana@example.com',
  nombre: 'Ana',
  rol: 'funcionario',
  estado: 'aprobado',
};
export type Perfil = typeof USUARIO;

let perfilActual: Perfil = USUARIO;

/** Sesión de Supabase Auth tal como la devuelve /auth/v1/token. */
export function sesionSupabase(perfil: Perfil = USUARIO) {
  return {
    access_token: TOKEN,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'refresh-1',
    user: {
      id: perfil.id,
      aud: 'authenticated',
      role: 'authenticated',
      email: perfil.email,
      app_metadata: { provider: 'email' },
      user_metadata: {},
      created_at: '2026-01-01T00:00:00Z',
    },
  };
}

/** Deja una sesión guardada, como si la persona ya hubiera iniciado sesión antes. */
export function conSesion(perfil: Perfil = USUARIO) {
  perfilActual = perfil;
  localStorage.setItem(CLAVE_SESION, JSON.stringify(sesionSupabase(perfil)));
}

/** Perfil que devolverá /rest/v1/profiles (p. ej. una cuenta pendiente al iniciar sesión). */
export function usarPerfil(perfil: Perfil) {
  perfilActual = perfil;
}

export interface Llamada {
  url: string;
  /** Ruta sin dominio: /auth/v1/token, /rest/v1/rpc/buscar_procesos, /procesos/importar… */
  ruta: string;
  metodo: string;
  /** Cabeceras en minúsculas. */
  headers: Record<string, string>;
  body: unknown;
  /** Nombre de la función si es una llamada RPC de Supabase. */
  rpc?: string;
  /** true si va a la API Express (Excel y Word) y no a Supabase. */
  api: boolean;
}

/** `binario`: respuesta con bytes (p. ej. una plantilla .docx) en vez de JSON. */
export type Resultado = { status: number; body: unknown; binario?: Uint8Array };
export type Handler = (llamada: Llamada) => Resultado | undefined;

/** Error de una función SQL tal como lo devuelve PostgREST (PT403 → 403…). */
export const errorPg = (status: number, message: string, code = `PT${status}`): Resultado => ({
  status,
  body: { code, message, details: null, hint: null },
});

/** Error de Supabase Auth (p. ej. invalid_credentials). */
export const errorAuth = (status: number, codigo: string, msg: string): Resultado => ({
  status,
  body: { error_code: codigo, msg },
});

export const esRpc = (l: Llamada, funcion: string) => l.rpc === funcion;
/** Argumentos de una llamada RPC. */
export const args = (l: Llamada) => l.body as Record<string, unknown>;

/** Respuestas por defecto; los tests pueden anteponer sus propios handlers. */
function porDefecto(l: Llamada): Resultado {
  if (l.ruta === '/auth/v1/token') return { status: 200, body: sesionSupabase(perfilActual) };
  if (l.ruta === '/auth/v1/signup') return { status: 200, body: sesionSupabase(perfilActual).user };
  if (l.ruta === '/auth/v1/logout') return { status: 204, body: undefined };
  if (l.ruta === '/rest/v1/profiles') {
    return l.headers.accept?.includes('vnd.pgrst.object') ? { status: 200, body: perfilActual } : { status: 200, body: [perfilActual] };
  }
  if (esRpc(l, 'resumen_procesos') || esRpc(l, 'clasificaciones_procesos') || esRpc(l, 'subclasificaciones_procesos') || esRpc(l, 'combinaciones_procesos') || esRpc(l, 'autos_seguir_adelante_procesos')) return { status: 200, body: [] };
  if (esRpc(l, 'buscar_procesos')) return { status: 200, body: { total: 0, items: [] } };
  if (esRpc(l, 'procesos_por_anio')) return { status: 200, body: [] };
  if (esRpc(l, 'procesos_por_propietario')) return { status: 200, body: [] };
  return { status: 404, body: { error: 'No encontrado' } };
}

function leerCuerpo(body: unknown): unknown {
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}

export function instalarApi(...handlers: Handler[]) {
  const llamadas: Llamada[] = [];
  const fetchMock = vi.fn(async (entrada: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    // Las rutas relativas (p. ej. /plantillas/…, servidas junto a la app) se resuelven contra el origen de la app.
    const u = new URL(url, 'http://localhost');
    const headers = Object.fromEntries([...new Headers(init.headers).entries()]);
    const rpc = u.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1];
    const llamada: Llamada = {
      url,
      ruta: u.pathname,
      metodo: init.method ?? 'GET',
      headers,
      body: leerCuerpo(init.body),
      rpc,
      api: u.origin !== 'http://supabase.test',
    };
    llamadas.push(llamada);
    const r = handlers.map((h) => h(llamada)).find((x) => x !== undefined) ?? porDefecto(llamada);
    if (r.binario) return new Response(r.binario as BodyInit, { status: r.status });
    const cuerpo = r.status === 204 || r.body === undefined ? null : JSON.stringify(r.body);
    return new Response(cuerpo, { status: r.status, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { llamadas, fetchMock };
}

export const procesoEjemplo = (radicado: string, extra: Record<string, unknown> = {}) => ({
  id: 1,
  tipo: 'civil',
  radicado,
  estado: 'Despacho',
  jurisdiccion: 'Civil',
  clasificacion: 'Ejecutivo',
  subclasificacion: null,
  observaciones: null,
  user_id: USUARIO.id,
  detalle: {},
  partes: [{ rol: 'demandante', orden: 1, nombre: 'Bancolombia SA', identificacion: '8909039388' }],
  created_at: '2026-10-13T10:00:00+00:00',
  updated_at: '2026-10-13T10:00:00+00:00',
  ...extra,
});
