import { randomUUID } from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import type { Db } from './connection.js';

/** Tablas de datos en orden de dependencia (las referenciadas primero). */
const TABLAS = ['procesos', 'proceso_civil', 'proceso_penal', 'partes'] as const;
type Tabla = (typeof TABLAS)[number];

const LOTE = 500;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cuenta de usuario portable: la de la base SQLite anterior (id entero, password_hash bcrypt)
 * o la de un respaldo de Supabase (id uuid, encrypted_password de auth.users, también bcrypt).
 */
export interface UsuarioDatos {
  id: number | string;
  email: string;
  password_hash: string;
  nombre: string;
  rol: string;
  estado: string;
  created_at: string | null;
}

/** Contenido completo de la base: el formato de los respaldos JSON y de la migración desde SQLite. */
export interface Datos {
  users: UsuarioDatos[];
  procesos: Record<string, unknown>[];
  proceso_civil: Record<string, unknown>[];
  proceso_penal: Record<string, unknown>[];
  partes: Record<string, unknown>[];
}

export type ConteoTablas = Record<'users' | Tabla, number>;

export interface Respaldo {
  formato: 'lbs-respaldo';
  version: 2;
  creado: string;
  datos: Datos;
}

/** SQLite guardaba `datetime('now')` en UTC sin zona ("2026-10-21 00:12:55"); Postgres necesita la zona explícita. */
function fechaUtc(v: unknown): string | null {
  if (v == null || v === '') return null;
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s) ? `${s.replace(' ', 'T')}Z` : s;
}

/** Lee todos los datos de una base SQLite de LBS (también de versiones antiguas del esquema). */
export function leerSqlite(sqlite: BetterSqlite3.Database): Datos {
  const columnas = (t: string) =>
    new Set((sqlite.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name));

  // Bases SQLite antiguas pueden no tener rol/estado/user_id: se usan los mismos valores que su migración.
  const colsUsers = columnas('users');
  const colsProcesos = columnas('procesos');
  const users = (sqlite.prepare('SELECT * FROM users ORDER BY id').all() as Record<string, unknown>[]).map(
    (u): UsuarioDatos => ({
      id: Number(u.id),
      email: String(u.email),
      password_hash: String(u.password_hash),
      nombre: String(u.nombre ?? ''),
      rol: colsUsers.has('rol') ? String(u.rol) : 'usuario',
      estado: colsUsers.has('estado') ? String(u.estado) : 'aprobado',
      created_at: fechaUtc(u.created_at),
    }),
  );

  return {
    users,
    procesos: (sqlite.prepare('SELECT * FROM procesos ORDER BY id').all() as Record<string, unknown>[]).map((p) => ({
      ...p,
      user_id: colsProcesos.has('user_id') ? p.user_id : null,
      created_at: fechaUtc(p.created_at),
      updated_at: fechaUtc(p.updated_at),
    })),
    proceso_civil: sqlite.prepare('SELECT * FROM proceso_civil').all() as Record<string, unknown>[],
    proceso_penal: sqlite.prepare('SELECT * FROM proceso_penal').all() as Record<string, unknown>[],
    partes: sqlite.prepare('SELECT * FROM partes ORDER BY id').all() as Record<string, unknown>[],
  };
}

/** Lee todos los datos de Supabase (perfiles con su hash de auth.users) en una instantánea coherente. */
export async function exportarDatos(db: Db): Promise<Datos> {
  return db.transaction(async (tx) => {
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const users = (
      await tx.query<UsuarioDatos>(
        `SELECT p.id, p.email, u.encrypted_password AS password_hash, p.nombre, p.rol, p.estado, p.created_at
         FROM public.profiles p JOIN auth.users u ON u.id = p.id ORDER BY p.created_at, p.id`,
      )
    ).rows;
    const datos = { users } as Datos;
    for (const t of TABLAS) {
      const orden = t === 'proceso_civil' || t === 'proceso_penal' ? 'proceso_id' : 'id';
      datos[t] = (await tx.query<Record<string, unknown>>(`SELECT * FROM public.${t} ORDER BY ${orden}`)).rows;
    }
    return datos;
  });
}

function validarUsuarios(users: UsuarioDatos[]): void {
  // Las bases SQLite migradas no tenían los CHECK de rol/estado: se avisa con detalle en vez de un error genérico.
  const invalidos = users.filter(
    (u) => !['superadmin', 'usuario'].includes(u.rol) || !['pendiente', 'aprobado', 'rechazado'].includes(u.estado),
  );
  if (invalidos.length > 0) {
    const lista = invalidos.map((u) => `id ${u.id} (rol=${u.rol}, estado=${u.estado})`).join('; ');
    throw new Error(`Usuarios con rol o estado no válidos; corrígelos antes de migrar: ${lista}`);
  }
  const sinHash = users.filter((u) => !/^\$2[aby]\$\d{2}\$/.test(u.password_hash));
  if (sinHash.length > 0) {
    throw new Error(`Usuarios sin hash bcrypt válido: ${sinHash.map((u) => u.email).join(', ')}`);
  }
}

/**
 * Carga `datos` en Supabase. Cada usuario se crea en Supabase Auth (auth.users + auth.identities)
 * con su hash bcrypt, que Supabase Auth acepta tal cual: todos conservan su contraseña. Los ids enteros
 * de SQLite pasan a uuid y se actualiza el propietario de cada proceso.
 * Todo en una transacción: si algo falla, el destino queda como estaba. Exige un destino sin datos de LBS.
 */
export async function cargarDatos(db: Db, datos: Datos): Promise<ConteoTablas> {
  for (const t of ['users', ...TABLAS] as const) {
    if (!Array.isArray(datos[t])) throw new Error(`Faltan los datos de la tabla "${t}"`);
  }
  validarUsuarios(datos.users);

  // Los uuid de un respaldo se conservan; los ids enteros de SQLite reciben uno nuevo.
  const uuidDe = new Map<string, string>();
  for (const u of datos.users) {
    uuidDe.set(String(u.id), typeof u.id === 'string' && UUID_RE.test(u.id) ? u.id : randomUUID());
  }
  const procesos = datos.procesos.map((p) => {
    if (p.user_id == null) return p;
    const uuid = uuidDe.get(String(p.user_id));
    if (!uuid) throw new Error(`El proceso ${String(p.radicado)} tiene un propietario inexistente (${String(p.user_id)})`);
    return { ...p, user_id: uuid };
  });

  return db.transaction(async (tx) => {
    for (const t of ['profiles', ...TABLAS]) {
      const { rows } = await tx.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM public.${t}`);
      if (rows[0]!.n > 0) {
        throw new Error(`La tabla "${t}" de destino ya tiene datos; la carga solo se hace sobre una base vacía.`);
      }
    }

    const usuarios = datos.users.map((u) => ({
      id: uuidDe.get(String(u.id)),
      email: u.email.trim().toLowerCase(),
      hash: u.password_hash,
      nombre: u.nombre,
      rol: u.rol,
      estado: u.estado,
      created_at: u.created_at ?? new Date().toISOString(),
    }));
    if (usuarios.length > 0) {
      const lote = JSON.stringify(usuarios);
      // Columnas de token en '' (no NULL): Supabase Auth falla al leer usuarios con esos campos nulos.
      await tx.query(
        `INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                                 raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                                 confirmation_token, email_change, email_change_token_new, recovery_token)
         SELECT '00000000-0000-0000-0000-000000000000', x.id, 'authenticated', 'authenticated', x.email, x.hash,
                x.created_at, '{"provider":"email","providers":["email"]}', jsonb_build_object('nombre', x.nombre),
                x.created_at, now(), '', '', '', ''
         FROM jsonb_to_recordset($1::jsonb) AS x(id uuid, email text, hash text, nombre text, created_at timestamptz)`,
        [lote],
      );
      await tx.query(
        `INSERT INTO auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
         SELECT gen_random_uuid(), x.id, x.id::text,
                jsonb_build_object('sub', x.id::text, 'email', x.email, 'email_verified', true),
                'email', null, x.created_at, now()
         FROM jsonb_to_recordset($1::jsonb) AS x(id uuid, email text, created_at timestamptz)`,
        [lote],
      );
      // El trigger creó los perfiles como pendientes: se restauran nombre, rol, estado y fecha.
      await tx.query(
        `UPDATE public.profiles p SET nombre = x.nombre, rol = x.rol, estado = x.estado, created_at = x.created_at
         FROM jsonb_to_recordset($1::jsonb) AS x(id uuid, nombre text, rol text, estado text, created_at timestamptz)
         WHERE p.id = x.id`,
        [lote],
      );
    }

    const filas: Record<Tabla, Record<string, unknown>[]> = { ...datos, procesos };
    for (const t of TABLAS) {
      for (let i = 0; i < filas[t].length; i += LOTE) {
        // json_populate_recordset convierte cada objeto al tipo de fila de la tabla (columnas por nombre).
        await tx.query(`INSERT INTO public.${t} SELECT * FROM json_populate_recordset(NULL::public.${t}, $1::json)`, [
          JSON.stringify(filas[t].slice(i, i + LOTE)),
        ]);
      }
    }

    // Los ids se copiaron explícitamente: las secuencias deben continuar después del mayor.
    for (const t of ['procesos', 'partes']) {
      await tx.query(
        `SELECT setval(pg_get_serial_sequence('public.${t}', 'id'), COALESCE(MAX(id), 1), MAX(id) IS NOT NULL) FROM public.${t}`,
      );
    }

    const conteo = {} as ConteoTablas;
    const esperados: [keyof ConteoTablas, number][] = [
      ['users', datos.users.length],
      ...TABLAS.map((x): [Tabla, number] => [x, datos[x].length]),
    ];
    for (const [t, esperado] of esperados) {
      const tabla = t === 'users' ? 'profiles' : t;
      const { rows } = await tx.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM public.${tabla}`);
      conteo[t] = rows[0]!.n;
      if (conteo[t] !== esperado) throw new Error(`"${tabla}": se esperaban ${esperado} filas y hay ${conteo[t]}`);
    }
    return conteo;
  });
}
