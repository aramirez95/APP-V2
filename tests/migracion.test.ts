import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { aplicarEsquema } from '../src/db/connection.js';
import { cargarDatos, exportarDatos, leerSqlite } from '../src/db/datos.js';
import { navegador, openPglite } from './helpers.js';

const HASH = '$2b$10$abcdefghijklmnopqrstuuJ8zZ0R6x8Q8vEoY0h8d5tYJjH1GmW6a';

/** Base SQLite con el esquema más antiguo (sin rol, estado ni user_id), como las primeras versiones de LBS. */
function sqliteAntigua(conPropietario = false) {
  const s = new Database(':memory:');
  s.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE, password_hash TEXT, nombre TEXT, created_at TEXT);
    CREATE TABLE procesos (id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT NOT NULL, radicado TEXT NOT NULL,
      estado TEXT, jurisdiccion TEXT, clasificacion TEXT, subclasificacion TEXT, observaciones TEXT,
      created_at TEXT, updated_at TEXT, UNIQUE (tipo, radicado));
    CREATE TABLE proceso_civil (proceso_id INTEGER PRIMARY KEY, auto_seguir_adelante TEXT, sin_acta_audiencia TEXT,
      para_entrar_despacho TEXT, actuacion_pendiente_secretaria TEXT, posible_desistimiento_tacito TEXT, al_despacho TEXT);
    CREATE TABLE proceso_penal (proceso_id INTEGER PRIMARY KEY, radicado_noticia TEXT, delito TEXT, denunciado TEXT,
      actas_pendientes TEXT, audiencia_pendiente TEXT);
    CREATE TABLE partes (id INTEGER PRIMARY KEY AUTOINCREMENT, proceso_id INTEGER NOT NULL, rol TEXT NOT NULL,
      orden INTEGER NOT NULL DEFAULT 1, tipo_identificacion TEXT, identificacion TEXT, tarjeta_profesional TEXT,
      nombre TEXT, telefono TEXT, email TEXT);
    INSERT INTO users VALUES (7, 'Ana@Example.com', '${HASH}', 'Ana', '2026-10-21 00:12:55');
    INSERT INTO procesos VALUES (40, 'civil', 'R 1', 'Despacho', NULL, NULL, NULL, NULL, '2026-10-21 00:12:55', '2026-10-22 08:00:00');
    INSERT INTO proceso_civil (proceso_id, al_despacho) VALUES (40, 'Sí');
    INSERT INTO partes (id, proceso_id, rol, orden, nombre) VALUES (90, 40, 'demandante', 1, 'José Peña');
  `);
  if (conPropietario) {
    s.exec(`ALTER TABLE users ADD COLUMN rol TEXT NOT NULL DEFAULT 'usuario';
            ALTER TABLE users ADD COLUMN estado TEXT NOT NULL DEFAULT 'aprobado';
            ALTER TABLE procesos ADD COLUMN user_id INTEGER;
            UPDATE users SET rol = 'superadmin';
            UPDATE procesos SET user_id = 7;`);
  }
  return s;
}

describe('esquema', () => {
  it('se puede aplicar varias veces', async () => {
    const db = await openPglite(); // ya lo aplica al abrir
    await expect(aplicarEsquema(db)).resolves.toBeUndefined();
    await db.close();
  });
});

describe('migración desde SQLite a Supabase Auth', () => {
  it('crea la cuenta en auth con su hash bcrypt, el perfil con rol y estado, y reasigna el propietario', async () => {
    const db = await openPglite();
    const conteo = await cargarDatos(db, leerSqlite(sqliteAntigua(true)));
    expect(conteo).toEqual({ users: 1, procesos: 1, proceso_civil: 1, proceso_penal: 0, partes: 1 });

    const u = (await db.query<{ id: string }>(
      `SELECT u.id, u.email, u.encrypted_password, u.email_confirmed_at, u.aud, i.provider, i.provider_id = u.id::text AS ident
       FROM auth.users u JOIN auth.identities i ON i.user_id = u.id`,
    )).rows[0]!;
    expect(u).toMatchObject({ email: 'ana@example.com', encrypted_password: HASH, aud: 'authenticated', provider: 'email', ident: true });
    expect(u).toHaveProperty('email_confirmed_at', new Date('2026-10-21T00:12:55Z'));

    const perfil = (await db.query('SELECT nombre, rol, estado, created_at FROM public.profiles WHERE id = $1', [u.id])).rows[0];
    expect(perfil).toEqual({ nombre: 'Ana', rol: 'superadmin', estado: 'aprobado', created_at: new Date('2026-10-21T00:12:55Z') });

    const p = (await db.query('SELECT id, user_id, updated_at FROM public.procesos')).rows[0];
    expect(p).toEqual({ id: 40, user_id: u.id, updated_at: new Date('2026-10-22T08:00:00Z') });

    // La cuenta migrada funciona con RLS: ve y puede modificar su proceso.
    const ana = navegador(db, u.id);
    expect((await ana.actualizar('civil', 'R 1', { estado: 'Secretaria' })).status).toBe(200);
    // Las secuencias continúan después de los ids copiados.
    expect((await ana.crear('civil', { radicado: 'R 2' })).body.id).toBe(41);
    await db.close();
  });

  it('las bases sin columnas de rol/estado/propietario usan los valores de su antigua migración', async () => {
    const db = await openPglite();
    await cargarDatos(db, leerSqlite(sqliteAntigua()));
    expect((await db.query('SELECT rol, estado FROM public.profiles')).rows).toEqual([{ rol: 'usuario', estado: 'aprobado' }]);
    expect((await db.query('SELECT user_id FROM public.procesos')).rows).toEqual([{ user_id: null }]);
    await db.close();
  });

  it('no toca un destino con datos y no deja nada a medias', async () => {
    const db = await openPglite();
    await cargarDatos(db, leerSqlite(sqliteAntigua()));
    await expect(cargarDatos(db, leerSqlite(sqliteAntigua()))).rejects.toThrow(/ya tiene datos/);
    expect((await db.query('SELECT COUNT(*)::int AS n FROM auth.users')).rows[0]).toEqual({ n: 1 });
    await db.close();
  });

  it('rechaza usuarios con estado inválido o sin hash bcrypt, sin escribir nada', async () => {
    const s = sqliteAntigua(true);
    s.exec("UPDATE users SET estado = 'aprobada'");
    const db = await openPglite();
    await expect(cargarDatos(db, leerSqlite(s))).rejects.toThrow(/id 7 \(rol=superadmin, estado=aprobada\)/);

    const s2 = sqliteAntigua();
    s2.exec("UPDATE users SET password_hash = 'texto-plano'");
    await expect(cargarDatos(db, leerSqlite(s2))).rejects.toThrow(/sin hash bcrypt/);
    expect((await db.query('SELECT COUNT(*)::int AS n FROM auth.users')).rows[0]).toEqual({ n: 0 });
    await db.close();
  });
});

describe('respaldo y restauración', () => {
  it('un respaldo exportado se restaura idéntico en una base vacía (mismos uuid y contraseñas)', async () => {
    const origen = await openPglite();
    await cargarDatos(origen, leerSqlite(sqliteAntigua(true)));
    const datos = JSON.parse(JSON.stringify(await exportarDatos(origen))); // como al guardarlo en disco
    expect(datos.users[0]).toMatchObject({ email: 'ana@example.com', password_hash: HASH, rol: 'superadmin' });

    const destino = await openPglite();
    await cargarDatos(destino, datos);
    expect(await exportarDatos(destino)).toEqual(await exportarDatos(origen));
    await Promise.all([origen.close(), destino.close()]);
  });
});
