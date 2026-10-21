import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { openDb, type Db } from '../src/db/connection.js';
import { asegurarSuperadmin } from '../src/modules/auth/superadmin.js';
import { clienteAutenticado } from './helpers.js';

const ADMIN = { email: 'Admin@Example.com', password: 'Sup3r-clave-1', nombre: 'Admin' };
const ANA = { email: 'ana@example.com', password: 'clave-segura-1', nombre: 'Ana' };

let db: Db;
let app: Express;
let admin: ReturnType<typeof clienteAutenticado>;

const login = (u: { email: string; password: string }) => request(app).post('/auth/login').send(u);

beforeEach(async () => {
  db = openDb(':memory:');
  app = createApp({ db });
  expect(await asegurarSuperadmin(db, ADMIN)).toBe('creado');
  admin = clienteAutenticado(app, (await login(ADMIN)).body.token);
});

describe('flujo de autorización de cuentas', () => {
  it('un usuario registrado no puede ingresar hasta que el superadmin lo apruebe', async () => {
    const reg = await request(app).post('/auth/register').send(ANA);
    const id = reg.body.user.id;

    expect((await login(ANA)).status).toBe(403);

    const pendientes = await admin.get('/admin/usuarios?estado=pendiente');
    expect(pendientes.body.items.map((u: { email: string }) => u.email)).toEqual(['ana@example.com']);
    expect(JSON.stringify(pendientes.body)).not.toMatch(/hash/);

    const ok = await admin.post(`/admin/usuarios/${id}/aprobar`);
    expect(ok.status).toBe(200);
    expect(ok.body.estado).toBe('aprobado');

    const sesion = await login(ANA);
    expect(sesion.status).toBe(200);
    expect(sesion.body.user.rol).toBe('usuario');
    expect((await clienteAutenticado(app, sesion.body.token).get('/dashboard')).status).toBe(200);
  });

  it('rechazar una cuenta aprobada corta el acceso aunque conserve un token vigente', async () => {
    const id = (await request(app).post('/auth/register').send(ANA)).body.user.id;
    await admin.post(`/admin/usuarios/${id}/aprobar`);
    const ana = clienteAutenticado(app, (await login(ANA)).body.token);
    expect((await ana.get('/dashboard')).status).toBe(200);

    await admin.post(`/admin/usuarios/${id}/rechazar`);
    expect((await ana.get('/dashboard')).status).toBe(401);
    expect((await login(ANA)).status).toBe(403);
  });

  it('un token de una cuenta pendiente no sirve (p. ej. firmado antes de ser rechazada)', async () => {
    const id = (await request(app).post('/auth/register').send(ANA)).body.user.id;
    await admin.post(`/admin/usuarios/${id}/aprobar`);
    const token = (await login(ANA)).body.token;
    db.prepare("UPDATE users SET estado = 'pendiente' WHERE id = ?").run(id);
    expect((await clienteAutenticado(app, token).get('/procesos/civil')).status).toBe(401);
  });

  it('los endpoints de admin son solo para el superadmin', async () => {
    const id = (await request(app).post('/auth/register').send(ANA)).body.user.id;
    await admin.post(`/admin/usuarios/${id}/aprobar`);
    const ana = clienteAutenticado(app, (await login(ANA)).body.token);

    expect((await ana.get('/admin/usuarios')).status).toBe(403);
    expect((await ana.post(`/admin/usuarios/${id}/aprobar`)).status).toBe(403);
    expect((await request(app).get('/admin/usuarios')).status).toBe(401);
  });

  it('no se puede modificar a un superadmin; valida id y filtro', async () => {
    const adminId = (db.prepare('SELECT id FROM users').get() as { id: number }).id;
    expect((await admin.post(`/admin/usuarios/${adminId}/rechazar`)).status).toBe(400);
    expect((await admin.post('/admin/usuarios/999/aprobar')).status).toBe(404);
    expect((await admin.post('/admin/usuarios/abc/aprobar')).status).toBe(400);
    expect((await admin.get('/admin/usuarios?estado=otro')).status).toBe(400);
  });
});

describe('asegurarSuperadmin', () => {
  it('promueve una cuenta existente, la aprueba y restablece la contraseña', async () => {
    await request(app).post('/auth/register').send(ANA);
    expect(await asegurarSuperadmin(db, { ...ANA, password: 'Nueva-clave-9' })).toBe('actualizado');
    const res = await login({ email: ANA.email, password: 'Nueva-clave-9' });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ rol: 'superadmin', estado: 'aprobado' });
  });
});
