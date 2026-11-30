import { readFileSync } from 'node:fs';
import pg from 'pg';
import { config } from '../config/env.js';

export interface Resultado<T> {
  rows: T[];
  /** Filas afectadas por INSERT/UPDATE/DELETE. */
  rowCount: number;
}

/**
 * Conexión directa a PostgreSQL para los scripts de administración (esquema, migración, respaldos):
 * `pg` contra Supabase, o PGlite en las pruebas. La API no la usa: accede como el usuario vía Supabase.
 * Los parámetros van como $1, $2…
 */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<Resultado<T>>;
  /** Ejecuta varias sentencias sin parámetros (migraciones). */
  exec(sql: string): Promise<void>;
  /** Ejecuta `fn` en una transacción; dentro de otra transacción simplemente reutiliza la actual. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export type ModoSsl = 'disable' | 'require' | 'verify';

export interface OpcionesPostgres {
  url: string;
  /** disable: sin TLS; require: TLS sin verificar el certificado; verify: TLS verificando contra `sslCa`. */
  ssl?: ModoSsl;
  /** Ruta del certificado raíz (en Supabase: Project Settings → Database → SSL Configuration). */
  sslCa?: string;
  max?: number;
}

const esLocal = (url: string) => /@(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(url);

/** Quita los parámetros ssl* de la URL: si quedaran, `pg` los aplicaría por encima de la configuración explícita. */
function sinParametrosSsl(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (k.startsWith('ssl')) u.searchParams.delete(k);
    return u.toString();
  } catch {
    return url;
  }
}

export function openPostgres({ url, ssl, sslCa, max = 10 }: OpcionesPostgres): Db {
  const modo: ModoSsl = ssl ?? (esLocal(url) ? 'disable' : 'require');
  const pool = new pg.Pool({
    connectionString: sinParametrosSsl(url),
    max,
    ssl:
      modo === 'disable'
        ? false
        : modo === 'verify'
          ? { rejectUnauthorized: true, ...(sslCa ? { ca: readFileSync(sslCa, 'utf8') } : {}) }
          : { rejectUnauthorized: false },
  });
  // Un cliente inactivo que pierde la conexión (p. ej. reinicio del pooler) no debe tumbar el proceso.
  pool.on('error', (err) => console.error('Error en conexión inactiva de Postgres:', err.message));

  const sobre = (c: pg.Pool | pg.PoolClient, enTx: boolean): Db => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await c.query(sql, params);
      return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 };
    },
    async exec(sql) {
      await c.query(sql);
    },
    async transaction(fn) {
      if (enTx) return fn(this);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(sobre(client, true));
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async close() {
      if (!enTx) await pool.end();
    },
  });
  return sobre(pool, false);
}

/** Conexión de administración (rol postgres): DATABASE_URL es obligatoria. */
export function abrirAdmin(): Db {
  if (!config.databaseUrl) {
    console.error('Define DATABASE_URL (Supabase → Connect → Session pooler; ver .env.example).');
    process.exit(1);
  }
  return openPostgres({ url: config.databaseUrl, ssl: config.databaseSsl, sslCa: config.databaseSslCa, max: 1 });
}

/** Esquema completo (tablas, RLS, funciones); idempotente. */
export const ESQUEMA = new URL('../../supabase/schema.sql', import.meta.url);

export async function aplicarEsquema(db: Db): Promise<void> {
  await db.exec(readFileSync(ESQUEMA, 'utf8'));
}
