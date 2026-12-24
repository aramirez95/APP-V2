import { readFileSync } from 'node:fs';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { aplicarEsquema, openPostgres, type Db } from '../src/db/connection.js';
import { errorDeDatos, type ClienteDatos } from '../src/shared/datos.js';
import { HttpError } from '../src/shared/http-error.js';

const SHIM = new URL('./supabase-shim.sql', import.meta.url);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Postgres embebido (PGlite) con lo mínimo de Supabase (auth, roles) y el esquema real de supabase/schema.sql. */
export async function openPglite(): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const pgl = new PGlite({ extensions: { pgcrypto } });
  type Ejecutor = Pick<InstanceType<typeof PGlite>, 'query' | 'exec'>;
  const sobre = (c: Ejecutor, enTx: boolean): Db => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await c.query<T>(sql, params);
      return { rows: r.rows, rowCount: r.affectedRows ?? 0 };
    },
    async exec(sql) {
      await c.exec(sql);
    },
    async transaction(fn) {
      if (enTx) return fn(this);
      return pgl.transaction((tx) => fn(sobre(tx, true)));
    },
    async close() {
      if (!enTx) await pgl.close();
    },
  });
  const db = sobre(pgl, false);
  await prepararEsquema(db);
  return db;
}

async function prepararEsquema(db: Db): Promise<void> {
  // Contra un Supabase local (TEST_DATABASE_URL) el esquema auth ya existe y no se toca.
  const { rows } = await db.query<{ existe: boolean }>("SELECT to_regclass('auth.users') IS NOT NULL AS existe");
  if (!rows[0]!.existe) await db.exec(readFileSync(SHIM, 'utf8'));
  await aplicarEsquema(db);
}

let compartida: Promise<Db> | undefined;

async function abrirPostgresDePrueba(url: string): Promise<Db> {
  // Pool de 1 conexión: una consulta que se salga de su transacción se bloquearía y la prueba lo detectaría.
  const db = openPostgres({ url, max: 1 });
  await prepararEsquema(db);
  return db;
}

/**
 * Base de pruebas vacía. Por defecto PGlite, una por archivo de pruebas. Con TEST_DATABASE_URL se usa ese
 * Postgres (p. ej. `npx supabase start`) a través de `pg`. ¡Se BORRAN sus datos: nunca apuntes a producción!
 */
export async function dbDePrueba(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  compartida ??= url ? abrirPostgresDePrueba(url) : openPglite();
  const db = await compartida;
  await db.exec(`TRUNCATE public.procesos, public.proceso_civil, public.proceso_penal, public.partes RESTART IDENTITY CASCADE;
                 DELETE FROM auth.users;`);
  return db;
}

/** Crea una cuenta como lo haría Supabase Auth (el trigger crea el perfil) y le fija rol y estado. Devuelve su uuid. */
export async function crearUsuario(
  db: Db,
  email: string,
  { estado = 'aprobado', rol = 'funcionario', nombre = 'Test' }: { estado?: string; rol?: string; nombre?: string } = {},
): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    "INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (gen_random_uuid(), $1, jsonb_build_object('nombre', $2::text)) RETURNING id",
    [email, nombre],
  );
  const id = rows[0]!.id;
  await db.query('UPDATE public.profiles SET estado = $1, rol = $2 WHERE id = $3', [estado, rol, id]);
  return id;
}

interface Firma {
  nombres: string[];
  tipos: string[];
  conjunto: boolean;
}
const firmas = new WeakMap<Db, Map<string, Firma>>();

async function firmaDe(db: Db, funcion: string): Promise<Firma> {
  let cache = firmas.get(db);
  if (!cache) firmas.set(db, (cache = new Map()));
  const guardada = cache.get(funcion);
  if (guardada) return guardada;
  const { rows } = await db.query<Firma>(
    `SELECT coalesce(p.proargnames, '{}') AS nombres,
            array(SELECT format_type(t, NULL) FROM unnest(p.proargtypes::oid[]) AS t) AS tipos,
            p.proretset AS conjunto
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = $1`,
    [funcion],
  );
  if (!rows[0]) throw new Error(`No existe la función public.${funcion}`);
  cache.set(funcion, rows[0]);
  return rows[0];
}

/** Ejecuta `fn` como lo hace PostgREST: rol authenticated (o anon sin usuario) con el JWT en request.jwt.claims. */
async function conRol<T>(db: Db, uid: string | null, fn: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    if (uid) {
      await tx.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: 'authenticated' })]);
    }
    await tx.exec(`SET LOCAL ROLE ${uid ? 'authenticated' : 'anon'}`);
    return fn(tx);
  });
}

/**
 * Lo que hacen el navegador (supabase-js) o la API con el token de un usuario, contra la base de pruebas:
 * `rpc` llama a una función como PostgREST (argumentos por nombre, resultado en JSON) y `sql` ejecuta SQL
 * arbitrario con sus permisos (para probar que RLS bloquea lo que la interfaz no ofrece).
 */
export function comoUsuario(db: Db, uid: string | null) {
  return {
    async rpc<T>(funcion: string, args: Record<string, unknown> = {}): Promise<T> {
      if (uid !== null && !UUID_RE.test(uid)) throw new HttpError(401, 'Sesión inválida o expirada');
      const firma = await firmaDe(db, funcion);
      const params: unknown[] = [];
      const argumentos = Object.entries(args).map(([nombre, valor]) => {
        const tipo = firma.tipos[firma.nombres.indexOf(nombre)];
        if (!tipo) throw new HttpError(404, `La función ${funcion} no tiene el argumento ${nombre}`);
        params.push(valor == null ? null : tipo.startsWith('json') ? JSON.stringify(valor) : valor);
        return `${nombre} => $${params.length}::${tipo}`;
      });
      const llamada = `public.${funcion}(${argumentos.join(', ')})`;
      const sql = firma.conjunto
        ? `SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS r FROM ${llamada} t`
        : `SELECT to_jsonb(${llamada}) AS r`;
      try {
        return await conRol(db, uid, async (tx) => (await tx.query<{ r: T }>(sql, params)).rows[0]!.r);
      } catch (err) {
        const http = errorDeDatos(err as { code?: string; message?: string }, 500);
        if (http.status === 502) throw err; // error inesperado: que la prueba muestre el original
        throw http;
      }
    },
    sql<T = Record<string, unknown>>(consulta: string, params: unknown[] = []) {
      return conRol(db, uid, async (tx) => (await tx.query<T>(consulta, params)).rows);
    },
  } satisfies ClienteDatos & Record<string, unknown>;
}

export interface Respuesta {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
}

/**
 * Las operaciones de procesos que hace el frontend con supabase-js, con códigos HTTP equivalentes
 * (201 creado, 204 eliminado, 404 no encontrado) para que las pruebas se lean como antes.
 */
export function navegador(db: Db, uid: string | null) {
  const datos = comoUsuario(db, uid);
  const llamar = async (funcion: string, args: Record<string, unknown>, ok = 200): Promise<Respuesta> => {
    try {
      return { status: ok, body: await datos.rpc(funcion, args) };
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      throw err;
    }
  };
  const noEncontrado = { status: 404, body: { error: 'Proceso no encontrado' } };
  return {
    ...datos,
    crear: (tipo: string, body: object) => llamar('guardar_proceso', { p_tipo: tipo, p_proceso: body }, 201),
    actualizar: (tipo: string, radicado: string, body: object) =>
      llamar('guardar_proceso', { p_tipo: tipo, p_proceso: body, p_radicado: radicado }),
    obtener: async (tipo: string, radicado: string) => {
      const r = await llamar('obtener_proceso', { p_tipo: tipo, p_radicado: radicado });
      return r.status === 200 && r.body === null ? noEncontrado : r;
    },
    listar: (tipo: string, filtros: Record<string, unknown> = {}, limit: number | null = 50, offset = 0) =>
      llamar('buscar_procesos', { p_tipo: tipo, p_filtros: filtros, p_limit: limit, p_offset: offset }),
    eliminar: async (tipo: string, radicado: string) => {
      const r = await llamar('eliminar_procesos', { p_tipo: tipo, p_radicados: [radicado] });
      if (r.status !== 200) return r;
      return r.body === 0 ? noEncontrado : { status: 204, body: null };
    },
    eliminarVarios: async (tipo: string, radicados: string[]) => {
      const r = await llamar('eliminar_procesos', { p_tipo: tipo, p_radicados: radicados });
      return r.status === 200 ? { status: 200, body: { eliminados: r.body } } : r;
    },
  };
}
export type Navegador = ReturnType<typeof navegador>;

/** API Express de pruebas: el "token" de cada petición es el uuid del usuario. */
export function appDePrueba(db: Db, opciones: Partial<Parameters<typeof createApp>[0]> = {}): Express {
  return createApp({ datos: (token) => comoUsuario(db, token), ...opciones });
}

/** Cliente HTTP que envía el token en cada petición. */
export function clienteAutenticado(app: Express, token: string) {
  const auth = `Bearer ${token}`;
  return {
    get: (url: string) => request(app).get(url).set('Authorization', auth),
    post: (url: string) => request(app).post(url).set('Authorization', auth),
    put: (url: string) => request(app).put(url).set('Authorization', auth),
    delete: (url: string) => request(app).delete(url).set('Authorization', auth),
  };
}
