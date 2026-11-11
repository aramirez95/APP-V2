import { vi } from 'vitest';

export const SESION = { user: { id: 1, email: 'ana@example.com', nombre: 'Ana', rol: 'usuario', estado: 'aprobado' }, token: 'jwt-123' };

export interface Llamada {
  url: string;
  metodo: string;
  headers: Record<string, string>;
  body: unknown;
}

export type Handler = (llamada: Llamada) => { status: number; body: unknown } | undefined;

const vacio = (tipo: string) => ({ tipo, total: 0, items: [], limit: 20, offset: 0 });

/** Respuestas por defecto de la API; los tests pueden anteponer sus propios handlers. */
function porDefecto(l: Llamada): { status: number; body: unknown } {
  const ruta = new URL(l.url).pathname;
  if (ruta === '/dashboard') {
    return {
      status: 200,
      body: { alcance: 'todos', total: 0, mios: 0, porTipo: { civil: 0, penal: 0, tutela: 0 } },
    };
  }
  if (ruta === '/catalogos') {
    return { status: 200, body: { estados: [], jurisdicciones: [], clasificaciones: [] } };
  }
  const m = ruta.match(/^\/procesos\/(civil|penal|tutela)$/);
  if (m) return { status: 200, body: vacio(m[1]!) };
  return { status: 404, body: { error: 'No encontrado' } };
}

export function instalarApi(...handlers: Handler[]) {
  const llamadas: Llamada[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    const llamada: Llamada = {
      url,
      metodo: init.method ?? 'GET',
      headers: (init.headers ?? {}) as Record<string, string>,
      body,
    };
    llamadas.push(llamada);
    const r = handlers.map((h) => h(llamada)).find((x) => x !== undefined) ?? porDefecto(llamada);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body, blob: async () => new Blob(['docx']) };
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
  user_id: 1,
  detalle: {},
  partes: [{ rol: 'demandante', orden: 1, nombre: 'Bancolombia SA', identificacion: '8909039388' }],
  created_at: '2026-10-13 10:00:00',
  updated_at: '2026-10-13 10:00:00',
  ...extra,
});
