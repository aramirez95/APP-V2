import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/connection.js';
import { comoUsuario, crearUsuario, dbDePrueba, navegador } from './helpers.js';

// Con Supabase el navegador habla directamente con la base: estas pruebas intentan, con los permisos
// de cada tipo de usuario, lo que la interfaz no ofrece (consultas directas a tablas y funciones).

let db: Db;
let ana: string;
let luis: string;
let admin: string;
let lector: string;

const codigo = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: { code?: string; status?: number }) => e.code ?? String(e.status),
  );

beforeEach(async () => {
  db = await dbDePrueba();
  ana = await crearUsuario(db, 'ana@example.com', { nombre: 'Ana' });
  luis = await crearUsuario(db, 'luis@example.com', { nombre: 'Luis' });
  admin = await crearUsuario(db, 'admin@example.com', { rol: 'superadmin' });
  lector = await crearUsuario(db, 'lector@example.com', { rol: 'usuario', nombre: 'Lector' });
  await navegador(db, ana).crear('civil', { radicado: 'A 1', partes: [{ rol: 'demandante', nombre: 'X' }] });
});

describe('sin sesión (rol anon)', () => {
  it('no puede leer tablas ni llamar a ninguna función', async () => {
    const anon = comoUsuario(db, null);
    for (const t of ['procesos', 'partes', 'proceso_civil', 'profiles']) {
      expect(await codigo(anon.sql(`SELECT * FROM public.${t}`)), t).toBe('42501');
    }
    expect(await codigo(anon.rpc('buscar_procesos', { p_tipo: 'civil' }))).toBe('403');
    expect(await codigo(anon.rpc('guardar_proceso', { p_tipo: 'civil', p_proceso: { radicado: 'X' } }))).toBe('403');
    expect(await codigo(anon.rpc('es_superadmin'))).toBe('403');
  });
});

describe('registro', () => {
  it('toda cuenta nueva queda pendiente aunque pida otro rol en los metadatos', async () => {
    await db.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data)
       VALUES (gen_random_uuid(), 'Pirata@Example.com', '{"nombre":"Pirata","rol":"superadmin","estado":"aprobado"}')`,
    );
    const { rows } = await db.query("SELECT email, nombre, rol, estado FROM public.profiles WHERE email LIKE 'pirata%'");
    expect(rows).toEqual([{ email: 'pirata@example.com', nombre: 'Pirata', rol: 'usuario', estado: 'pendiente' }]);
  });
});

describe.each(['pendiente', 'rechazado', 'bloqueado'])('cuenta %s', (estado) => {
  let id: string;
  beforeEach(async () => {
    id = await crearUsuario(db, `${estado}@example.com`, { estado });
  });

  it('no ve procesos ni partes y no puede escribir', async () => {
    const u = navegador(db, id);
    expect(await u.sql('SELECT * FROM public.procesos')).toEqual([]);
    expect(await u.sql('SELECT * FROM public.partes')).toEqual([]);
    expect((await u.listar('civil')).body).toEqual({ total: 0, items: [] });
    expect(await u.rpc('resumen_procesos')).toEqual([]);
    expect((await u.crear('civil', { radicado: 'N 1' })).status).toBe(403);
    expect(await codigo(u.sql("INSERT INTO public.procesos (tipo, radicado) VALUES ('civil', 'N 2')"))).toBe('42501');
  });

  it('solo puede leer su propio perfil', async () => {
    const perfiles = await comoUsuario(db, id).sql<{ id: string; estado: string }>('SELECT id, estado FROM public.profiles');
    expect(perfiles).toEqual([{ id, estado }]);
  });
});

describe('usuario aprobado', () => {
  it('no puede verse como superadmin ni aprobarse a sí mismo', async () => {
    const u = comoUsuario(db, luis);
    expect(await codigo(u.sql("UPDATE public.profiles SET rol = 'superadmin' WHERE id = $1", [luis]))).toBe('42501');
    expect(await codigo(u.sql("INSERT INTO public.profiles (id, email, nombre) VALUES (gen_random_uuid(), 'x', 'x')"))).toBe('42501');
    expect(await codigo(u.rpc('cambiar_estado_usuario', { p_id: ana, p_estado: 'rechazado' }))).toBe('403');
    expect((await db.query('SELECT rol FROM public.profiles WHERE id = $1', [luis])).rows[0]).toEqual({ rol: 'funcionario' });
  });

  it('no ve los perfiles de los demás', async () => {
    expect(await comoUsuario(db, luis).sql('SELECT email FROM public.profiles')).toEqual([{ email: 'luis@example.com' }]);
  });

  it('ve todos los procesos, pero no puede escribir en las tablas directamente (ni siquiera en lo suyo)', async () => {
    const u = comoUsuario(db, ana);
    expect(await u.sql('SELECT radicado FROM public.procesos')).toEqual([{ radicado: 'A 1' }]);
    const idProceso = (await db.query<{ id: number }>('SELECT id FROM public.procesos')).rows[0]!.id;
    // Toda escritura pasa por las funciones, que validan: nada de partes con roles inventados, radicados
    // sin normalizar o cambios de tipo que dejen detalle huérfano.
    for (const sql of [
      "INSERT INTO public.procesos (tipo, radicado) VALUES ('civil', '  sin normalizar ')",
      "UPDATE public.procesos SET tipo = 'tutela' WHERE radicado = 'A 1'",
      'DELETE FROM public.procesos',
      `INSERT INTO public.partes (proceso_id, rol, orden) VALUES (${idProceso}, 'inventado', 0)`,
      'DELETE FROM public.partes',
      "UPDATE public.proceso_civil SET al_despacho = 'x'",
    ]) {
      expect(await codigo(u.sql(sql)), sql).toBe('42501');
    }
    const { rows } = await db.query("SELECT tipo, (SELECT count(*)::int FROM public.partes) AS partes FROM public.procesos");
    expect(rows).toEqual([{ tipo: 'civil', partes: 1 }]);
  });

  it('funcionario: consulta, modifica y elimina procesos de otros sin cambiar su responsable ni crear a nombre de otro', async () => {
    const l = navegador(db, luis);
    expect((await l.obtener('civil', 'A 1')).body).toMatchObject({ user_id: ana, partes: [{ nombre: 'X' }] });
    expect((await l.actualizar('civil', 'A 1', { estado: 'Editado' })).body).toMatchObject({ estado: 'Editado', user_id: ana });
    // user_id en el cuerpo se ignora: el responsable es siempre quien crea.
    expect((await l.crear('civil', { radicado: 'L 1', user_id: ana })).body.user_id).toBe(luis);
    expect((await l.eliminar('civil', 'A 1')).status).toBe(204);
    expect((await db.query('SELECT radicado FROM public.procesos')).rows).toEqual([{ radicado: 'L 1' }]);
  });

  it('no puede llamar a las funciones internas con permisos elevados', async () => {
    const u = comoUsuario(db, luis);
    expect(await codigo(u.sql('SELECT privado.crear_perfil()'))).toMatch(/^(42501|0A000|42809)$/);
  });
});

describe('rol usuario (solo consulta de lo que busca)', () => {
  beforeEach(async () => {
    await navegador(db, ana).crear('civil', {
      radicado: 'B 2',
      partes: [{ rol: 'demandante', nombre: 'Bancolombia SA', identificacion: '890' }],
    });
  });

  it('sin criterio de búsqueda no ve ningún proceso; buscando, solo ve los que coinciden', async () => {
    const u = navegador(db, lector);
    expect((await u.listar('civil')).body).toMatchObject({ total: 0, items: [] });
    expect((await u.listar('civil', { estado: 'Despacho' })).body.total).toBe(0);
    expect((await u.listar('civil', { radicado: 'B 2' })).body).toMatchObject({ total: 1, items: [{ radicado: 'B 2' }] });
    expect((await u.listar('civil', { nombre: 'bancolombia' })).body.total).toBe(1);
    expect((await u.listar('civil', { identificacion: '890' })).body.total).toBe(1);
    expect((await u.listar('civil', { q: 'a 1' })).body.items.map((p: { radicado: string }) => p.radicado)).toEqual(['A 1']);
    expect(await comoUsuario(db, lector).rpc('resumen_procesos', { p_tipos: null, p_filtros: {} })).toEqual([]);
  });

  it('puede abrir (Ver) un proceso con todas sus partes', async () => {
    const r = await navegador(db, lector).obtener('civil', 'B 2');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ radicado: 'B 2', partes: [{ nombre: 'Bancolombia SA' }] });
  });

  it('no lee las tablas directamente', async () => {
    const u = comoUsuario(db, lector);
    expect(await u.sql('SELECT radicado FROM public.procesos')).toEqual([]);
    expect(await u.sql('SELECT nombre FROM public.partes')).toEqual([]);
  });

  it('no puede crear, modificar, eliminar ni importar', async () => {
    const u = navegador(db, lector);
    expect((await u.crear('civil', { radicado: 'Z 1' })).status).toBe(403);
    expect((await u.actualizar('civil', 'A 1', { estado: 'x' })).status).toBe(403);
    expect((await u.eliminar('civil', 'A 1')).status).toBe(403);
    expect(await codigo(comoUsuario(db, lector).rpc('importar_procesos', { p_procesos: [], p_tipos: [], p_modo: 'upsert' }))).toBe('403');
    expect((await db.query('SELECT count(*)::int AS n FROM public.procesos')).rows).toEqual([{ n: 2 }]);
  });

  it('una cuenta pendiente no ve nada, ni buscando', async () => {
    const pendiente = await crearUsuario(db, 'pend@example.com', { estado: 'pendiente', rol: 'funcionario' });
    const u = navegador(db, pendiente);
    expect((await u.listar('civil', { radicado: 'A 1' })).body.total).toBe(0);
    expect((await u.obtener('civil', 'A 1')).status).toBe(404);
  });
});

describe('superadmin', () => {
  it('ve todos los perfiles y cambia el estado de las cuentas', async () => {
    const s = comoUsuario(db, admin);
    expect((await s.sql('SELECT email FROM public.profiles ORDER BY email')).map((p) => p.email)).toEqual([
      'admin@example.com',
      'ana@example.com',
      'lector@example.com',
      'luis@example.com',
    ]);
    const r = await s.rpc<{ estado: string }>('cambiar_estado_usuario', { p_id: luis, p_estado: 'rechazado' });
    expect(r).toMatchObject({ id: luis, estado: 'rechazado' });
    // El rechazo corta el acceso al instante, aunque su sesión de Supabase siga vigente.
    expect(await comoUsuario(db, luis).sql('SELECT * FROM public.procesos')).toEqual([]);
  });

  it('modifica y elimina procesos de cualquier usuario sin cambiar su dueño', async () => {
    const a = navegador(db, admin);
    const r = await a.actualizar('civil', 'A 1', { radicado: 'A 1', observaciones: 'Editado por admin', partes: [{ rol: 'demandante', nombre: 'Y' }] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ user_id: ana, observaciones: 'Editado por admin', partes: [{ nombre: 'Y' }] });
    expect((await a.eliminar('civil', 'A 1')).status).toBe(204);
    expect((await db.query('SELECT 1 FROM public.procesos')).rows).toHaveLength(0);
  });

  it('puede asignar el rol funcionario; un funcionario no administra cuentas ni reasigna', async () => {
    const s = comoUsuario(db, admin);
    expect(await s.rpc('actualizar_perfil_usuario', { p_id: lector, p_rol: 'funcionario' })).toMatchObject({ rol: 'funcionario' });
    const f = comoUsuario(db, luis);
    expect(await codigo(f.rpc('actualizar_perfil_usuario', { p_id: lector, p_rol: 'usuario' }))).toBe('403');
    expect(await codigo(f.rpc('cambiar_estado_usuario', { p_id: lector, p_estado: 'bloqueado' }))).toBe('403');
    expect(await codigo(f.rpc('restablecer_contrasena', { p_id: lector, p_clave: 'Nueva-12345' }))).toBe('403');
    expect(await codigo(f.rpc('eliminar_usuario', { p_id: lector }))).toBe('403');
    expect(await codigo(f.rpc('reasignar_procesos', { p_tipo: 'civil', p_radicados: ['A 1'], p_destino: luis }))).toBe('403');
    expect(await f.sql('SELECT email FROM public.profiles')).toEqual([{ email: 'luis@example.com' }]);
  });

  it('no puede modificar a otro superadmin ni usar estados inválidos', async () => {
    const otro = await crearUsuario(db, 'otro@example.com', { rol: 'superadmin' });
    const s = comoUsuario(db, admin);
    expect(await codigo(s.rpc('cambiar_estado_usuario', { p_id: otro, p_estado: 'rechazado' }))).toBe('400');
    expect(await codigo(s.rpc('cambiar_estado_usuario', { p_id: luis, p_estado: 'jefe' }))).toBe('400');
    expect(
      await codigo(s.rpc('cambiar_estado_usuario', { p_id: '00000000-0000-0000-0000-000000000000', p_estado: 'aprobado' })),
    ).toBe('404');
  });

  it('restablece la contraseña de una cuenta y cierra sus sesiones; solo un superadmin y nunca a otro superadmin', async () => {
    await db.query("INSERT INTO auth.sessions (user_id) VALUES ($1), ($1)", [luis]);
    await db.query("UPDATE auth.users SET encrypted_password = 'viejo' WHERE id = $1", [luis]);
    const s = comoUsuario(db, admin);
    await s.rpc('restablecer_contrasena', { p_id: luis, p_clave: 'Clave-Nueva-1' });
    const { rows } = await db.query<{ ok: boolean; viejo: boolean }>(
      "SELECT encrypted_password = extensions.crypt('Clave-Nueva-1', encrypted_password) AS ok, encrypted_password = 'viejo' AS viejo FROM auth.users WHERE id = $1",
      [luis],
    );
    expect(rows[0]).toEqual({ ok: true, viejo: false });
    expect((await db.query('SELECT 1 FROM auth.sessions WHERE user_id = $1', [luis])).rows).toEqual([]);

    const otro = await crearUsuario(db, 'otro2@example.com', { rol: 'superadmin' });
    expect(await codigo(s.rpc('restablecer_contrasena', { p_id: otro, p_clave: 'Clave-Nueva-1' }))).toBe('400');
    expect(await codigo(s.rpc('restablecer_contrasena', { p_id: luis, p_clave: 'corta' }))).toBe('400');
    expect(await codigo(s.rpc('restablecer_contrasena', { p_id: luis, p_clave: 'x'.repeat(73) }))).toBe('400');
    expect(
      await codigo(s.rpc('restablecer_contrasena', { p_id: '00000000-0000-0000-0000-000000000000', p_clave: 'Clave-Nueva-1' })),
    ).toBe('404');
    expect(await codigo(comoUsuario(db, ana).rpc('restablecer_contrasena', { p_id: luis, p_clave: 'Clave-Nueva-1' }))).toBe('403');
    expect(await codigo(comoUsuario(db, null).rpc('restablecer_contrasena', { p_id: luis, p_clave: 'Clave-Nueva-1' }))).toBe('403');
  });

  it('elimina una cuenta y pasa todos sus procesos al superadmin; nunca a otro superadmin', async () => {
    await navegador(db, ana).crear('civil', { radicado: 'A 2', partes: [{ rol: 'demandante', nombre: 'Y' }] });
    await db.query("INSERT INTO auth.sessions (user_id) VALUES ($1)", [ana]);
    expect(await codigo(comoUsuario(db, luis).rpc('eliminar_usuario', { p_id: ana }))).toBe('403');
    expect(await codigo(comoUsuario(db, null).rpc('eliminar_usuario', { p_id: ana }))).toBe('403');
    const s = comoUsuario(db, admin);
    const otro = await crearUsuario(db, 'otro3@example.com', { rol: 'superadmin' });
    expect(await codigo(s.rpc('eliminar_usuario', { p_id: otro }))).toBe('400');
    expect(await codigo(s.rpc('eliminar_usuario', { p_id: admin }))).toBe('400');
    expect(await codigo(s.rpc('eliminar_usuario', { p_id: '00000000-0000-0000-0000-000000000000' }))).toBe('404');

    expect(await s.rpc('eliminar_usuario', { p_id: ana })).toBe(2);
    expect((await db.query('SELECT 1 FROM auth.users WHERE id = $1', [ana])).rows).toEqual([]);
    expect((await db.query('SELECT 1 FROM public.profiles WHERE id = $1', [ana])).rows).toEqual([]);
    expect((await db.query('SELECT 1 FROM auth.sessions WHERE user_id = $1', [ana])).rows).toEqual([]);
    const { rows } = await db.query<{ user_id: string }>('SELECT user_id FROM public.procesos');
    expect(rows.map((r) => r.user_id)).toEqual([admin, admin]);
    // Sin la marca de reasignación, el propietario sigue protegido.
    expect(await s.sql("SELECT current_setting('lbs.reasignando', true) AS v")).toEqual([{ v: '' }]);
  });

  it('cambia nombre y rol de otras cuentas; ascender a alguien lo aprueba', async () => {
    const s = comoUsuario(db, admin);
    const pendiente = await crearUsuario(db, 'nuevo@example.com', { estado: 'pendiente' });
    expect(await s.rpc('actualizar_perfil_usuario', { p_id: luis, p_nombre: '  Luis Pérez  ' })).toMatchObject({
      nombre: 'Luis Pérez',
      rol: 'funcionario',
    });
    expect(await s.rpc('actualizar_perfil_usuario', { p_id: pendiente, p_rol: 'superadmin' })).toMatchObject({
      rol: 'superadmin',
      estado: 'aprobado',
    });
    // El nuevo superadmin ya puede ver todos los perfiles; degradarlo le quita ese acceso.
    expect(await comoUsuario(db, pendiente).sql('SELECT id FROM public.profiles')).toHaveLength(5);
    await s.rpc('actualizar_perfil_usuario', { p_id: pendiente, p_rol: 'usuario' });
    expect(await comoUsuario(db, pendiente).sql('SELECT id FROM public.profiles')).toHaveLength(1);
  });

  it('no puede quitarse su propio rol ni dejar nombres vacíos o roles inválidos', async () => {
    const s = comoUsuario(db, admin);
    expect(await codigo(s.rpc('actualizar_perfil_usuario', { p_id: admin, p_rol: 'usuario' }))).toBe('400');
    expect(await codigo(s.rpc('actualizar_perfil_usuario', { p_id: luis, p_nombre: '   ' }))).toBe('400');
    expect(await codigo(s.rpc('actualizar_perfil_usuario', { p_id: luis, p_rol: 'jefe' }))).toBe('400');
    // Sí puede cambiar su propio nombre.
    expect(await s.rpc('actualizar_perfil_usuario', { p_id: admin, p_nombre: 'Admin' })).toMatchObject({ rol: 'superadmin' });
  });

  it('un usuario normal no puede cambiar perfiles, ni siquiera el suyo', async () => {
    const u = comoUsuario(db, luis);
    expect(await codigo(u.rpc('actualizar_perfil_usuario', { p_id: luis, p_rol: 'superadmin' }))).toBe('403');
    expect(await codigo(u.rpc('actualizar_perfil_usuario', { p_id: ana, p_nombre: 'X' }))).toBe('403');
    expect(await codigo(comoUsuario(db, null).rpc('actualizar_perfil_usuario', { p_id: luis, p_rol: 'superadmin' }))).toBe('403');
  });

  it('tampoco puede escribir perfiles directamente', async () => {
    expect(await codigo(comoUsuario(db, admin).sql("UPDATE public.profiles SET rol = 'superadmin'"))).toBe('42501');
  });
});

describe('bloqueo de cuentas', () => {
  it('bloquear corta el acceso al instante y desbloquear lo devuelve; los procesos siguen siendo suyos', async () => {
    const s = comoUsuario(db, admin);
    expect(await s.rpc('cambiar_estado_usuario', { p_id: ana, p_estado: 'bloqueado' })).toMatchObject({ estado: 'bloqueado' });
    const a = navegador(db, ana);
    expect(await a.sql('SELECT * FROM public.procesos')).toEqual([]);
    expect((await a.crear('civil', { radicado: 'B 1' })).status).toBe(403);
    expect((await a.actualizar('civil', 'A 1', { estado: 'X' })).status).toBe(403);

    await s.rpc('cambiar_estado_usuario', { p_id: ana, p_estado: 'aprobado' });
    expect(await a.sql('SELECT radicado, user_id FROM public.procesos')).toEqual([{ radicado: 'A 1', user_id: ana }]);
  });

  it('nadie más que un superadmin puede bloquear, y nunca a un superadmin', async () => {
    expect(await codigo(comoUsuario(db, luis).rpc('cambiar_estado_usuario', { p_id: ana, p_estado: 'bloqueado' }))).toBe('403');
    expect(await codigo(comoUsuario(db, admin).rpc('cambiar_estado_usuario', { p_id: admin, p_estado: 'bloqueado' }))).toBe('400');
  });
});

describe('reasignación de procesos', () => {
  beforeEach(async () => {
    const a = navegador(db, ana);
    await a.crear('civil', { radicado: 'A 2' });
    await a.crear('penal', { radicado: 'A 3' });
  });
  const duenos = async () =>
    (await db.query<{ tipo: string; radicado: string; user_id: string }>(
      'SELECT tipo, radicado, user_id FROM public.procesos ORDER BY radicado',
    )).rows.map((r) => `${r.radicado}:${r.user_id === ana ? 'ana' : r.user_id === luis ? 'luis' : r.user_id}`);

  it('individual y masiva por radicados; el nuevo dueño puede modificarlos y el anterior ya no', async () => {
    const s = comoUsuario(db, admin);
    const antes = (await db.query<{ updated_at: string }>("SELECT updated_at::text FROM public.procesos WHERE radicado = 'A 1'")).rows[0];
    expect(await s.rpc('reasignar_procesos', { p_tipo: 'civil', p_radicados: ['A 1'], p_destino: luis })).toBe(1);
    expect(await duenos()).toEqual(['A 1:luis', 'A 2:ana', 'A 3:ana']);
    // Cambiar de dueño no cuenta como modificación del proceso.
    expect((await db.query("SELECT updated_at::text FROM public.procesos WHERE radicado = 'A 1'")).rows[0]).toEqual(antes);

    // Masiva: los ya asignados al destino no cuentan.
    expect(await s.rpc('reasignar_procesos', { p_tipo: 'civil', p_radicados: ['A 1', ' A  2 '], p_destino: luis })).toBe(1);
    expect(await duenos()).toEqual(['A 1:luis', 'A 2:luis', 'A 3:ana']);

    expect((await navegador(db, luis).actualizar('civil', 'A 2', { estado: 'Despacho' })).status).toBe(200);
    // Ana sigue pudiendo modificarlo (es funcionaria), pero el responsable es Luis.
    expect((await navegador(db, ana).actualizar('civil', 'A 2', { estado: 'Otro' })).body.user_id).toBe(luis);
  });

  it('todos los procesos de una cuenta (p. ej. bloqueada) a otra', async () => {
    const s = comoUsuario(db, admin);
    await s.rpc('cambiar_estado_usuario', { p_id: ana, p_estado: 'bloqueado' });
    expect(await s.rpc('procesos_por_propietario')).toEqual([{ user_id: ana, total: 3 }]);
    expect(await s.rpc('reasignar_procesos_de_usuario', { p_origen: ana, p_destino: luis })).toBe(3);
    expect(await duenos()).toEqual(['A 1:luis', 'A 2:luis', 'A 3:luis']);
  });

  it('todo o nada, solo a cuentas aprobadas y con datos válidos', async () => {
    const s = comoUsuario(db, admin);
    const pendiente = await crearUsuario(db, 'p@example.com', { estado: 'pendiente' });
    expect(await codigo(s.rpc('reasignar_procesos', { p_tipo: 'civil', p_radicados: ['A 1', 'NO 9'], p_destino: luis }))).toBe('404');
    expect(await codigo(s.rpc('reasignar_procesos', { p_tipo: 'civil', p_radicados: ['A 1'], p_destino: pendiente }))).toBe('400');
    expect(await codigo(s.rpc('reasignar_procesos', { p_tipo: 'civil', p_radicados: [], p_destino: luis }))).toBe('400');
    expect(await codigo(s.rpc('reasignar_procesos', { p_tipo: 'otro', p_radicados: ['A 1'], p_destino: luis }))).toBe('400');
    expect(await codigo(s.rpc('reasignar_procesos_de_usuario', { p_origen: ana, p_destino: ana }))).toBe('400');
    expect(await duenos()).toEqual(['A 1:ana', 'A 2:ana', 'A 3:ana']);
  });

  it('un usuario normal no puede reasignar, ni saltarse el trigger con la marca de reasignación', async () => {
    const l = comoUsuario(db, luis);
    expect(await codigo(l.rpc('reasignar_procesos', { p_tipo: 'civil', p_radicados: ['A 1'], p_destino: luis }))).toBe('403');
    expect(await codigo(l.rpc('reasignar_procesos_de_usuario', { p_origen: ana, p_destino: luis }))).toBe('403');
    // Aunque marcara la transacción, el trigger exige superadmin: al guardar lo ajeno conserva su dueño.
    await db.query("UPDATE public.procesos SET user_id = NULL WHERE radicado = 'A 2'");
    await l.sql("SELECT set_config('lbs.reasignando', 'on', true)").catch(() => undefined);
    const n = navegador(db, luis);
    expect((await n.actualizar('civil', 'A 2', { estado: 'Tomado' })).body.user_id).toBe(luis);
    expect(await duenos()).toEqual(['A 1:ana', 'A 2:luis', 'A 3:ana']);
  });
});

describe('bancos', () => {
  it('lo lee toda cuenta aprobada; solo superadmin y funcionario escriben; anon y pendientes nada', async () => {
    const pendiente = await crearUsuario(db, 'pend-b@example.com', { estado: 'pendiente' });
    const filas = await navegador(db, lector).sql('SELECT nombre FROM public.bancos');
    expect(filas.length).toBeGreaterThan(20);
    expect(filas.map((f) => f.nombre)).toContain('Bancolombia');
    expect(await codigo(navegador(db, lector).sql("INSERT INTO public.bancos (nombre) VALUES ('Nuevo')"))).not.toBe('ok');
    expect(await navegador(db, lector).sql("UPDATE public.bancos SET activo = false RETURNING id")).toEqual([]);
    expect(await navegador(db, lector).sql('DELETE FROM public.bancos RETURNING id')).toEqual([]);
    expect(await navegador(db, pendiente).sql('SELECT * FROM public.bancos')).toEqual([]);
    expect(await codigo(comoUsuario(db, null).sql('SELECT * FROM public.bancos'))).toBe('42501');

    const fun = navegador(db, ana);
    await fun.sql("INSERT INTO public.bancos (nombre, correo_embargos) VALUES (' Banco Prueba ', 'e@prueba.co')");
    expect(await fun.sql("SELECT nombre FROM public.bancos WHERE correo_embargos = 'e@prueba.co'")).toEqual([{ nombre: 'Banco Prueba' }]);
    expect(await codigo(fun.sql("INSERT INTO public.bancos (nombre) VALUES ('banco prueba')"))).toBe('23505');
    expect(await codigo(fun.sql("INSERT INTO public.bancos (nombre, correo_judicial) VALUES ('Otro', 'malo')"))).toBe('23514');
    expect(await navegador(db, admin).sql("DELETE FROM public.bancos WHERE nombre = 'Banco Prueba' RETURNING id")).toHaveLength(1);
  });
});

describe('correos de bancos (supabase/datos/bancos-correos.sql)', () => {
  it('completa solo los bancos sin correos y se puede repetir sin pisar cambios', async () => {
    const sql = readFileSync(new URL('../supabase/datos/bancos-correos.sql', import.meta.url), 'utf8');
    await db.query("UPDATE public.bancos SET correo_judicial = 'propio@despacho.co' WHERE nombre = 'Banco Popular'");
    await db.exec(sql);
    await db.exec(sql);
    const { rows } = await db.query(
      "SELECT nombre, correo_judicial, correo_embargos FROM public.bancos WHERE nombre IN ('Bancolombia', 'Banco Popular', 'Banco Agrario de Colombia') ORDER BY nombre",
    );
    expect(rows).toEqual([
      { nombre: 'Banco Agrario de Colombia', correo_judicial: 'notificacionesjudiciales@bancoagrario.gov.co', correo_embargos: 'centraldeembargos@bancoagrario.gov.co' },
      { nombre: 'Banco Popular', correo_judicial: 'propio@despacho.co', correo_embargos: null },
      { nombre: 'Bancolombia', correo_judicial: 'notificacijudicial@bancolombia.com.co', correo_embargos: 'requerinf@bancolombia.com.co' },
    ]);
    const { rows: n } = await db.query('SELECT count(*)::int AS n FROM public.bancos WHERE correo_judicial IS NOT NULL OR correo_embargos IS NOT NULL');
    expect(n[0]!.n).toBe(33);
    expect((await db.query("SELECT tipo FROM public.bancos WHERE nombre = 'Lulo Bank'")).rows).toEqual([{ tipo: 'Entidad digital' }]);
    const { rows: t } = await db.query("SELECT tipo, count(*)::int AS n FROM public.bancos GROUP BY tipo ORDER BY tipo");
    expect(t).toEqual([
      { tipo: 'Banco', n: 27 },
      { tipo: 'Compañía de financiamiento', n: 7 },
      { tipo: 'Cooperativa financiera', n: 5 },
      { tipo: 'Entidad digital', n: 3 },
    ]);
    expect(await codigo(db.query("INSERT INTO public.bancos (nombre, tipo) VALUES ('X', 'Otro')"))).toBe('23514');
  });
});
