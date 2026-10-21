import { beforeEach, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { openDb, type Db } from '../src/db/connection.js';

const SECRET = 'test-secret';
const USER = { email: 'Ana@Example.com', password: 'clave-segura-1', nombre: 'Ana' };

let app: Express;
let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
  app = createApp({ db, jwtSecret: SECRET });
});

const register = (body: unknown) => request(app).post('/auth/register').send(body as object);
const login = (body: unknown) => request(app).post('/auth/login').send(body as object);

describe('POST /auth/register', () => {
  it('201: crea la cuenta pendiente, sin token y sin exponer el hash', async () => {
    const res = await register(USER);
    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({
      id: expect.any(Number),
      email: 'ana@example.com',
      nombre: 'Ana',
      rol: 'usuario',
      estado: 'pendiente',
    });
    expect(res.body).not.toHaveProperty('token');
    expect(JSON.stringify(res.body)).not.toMatch(/hash|clave-segura/);
  });

  it('no permite elegir rol ni estado al registrarse', async () => {
    const res = await register({ ...USER, rol: 'superadmin', estado: 'aprobado' });
    expect(res.body.user).toMatchObject({ rol: 'usuario', estado: 'pendiente' });
  });

  it('409: email duplicado, aunque cambien las mayúsculas', async () => {
    await register(USER);
    const res = await register({ ...USER, email: 'ANA@EXAMPLE.COM' });
    expect(res.status).toBe(409);
    expect(res.body).toHaveProperty('error');
  });

  it('400: email inválido', async () => {
    const res = await register({ ...USER, email: 'no-es-un-email' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/email/i);
  });

  it('400: password muy corto', async () => {
    const res = await register({ ...USER, password: 'corta' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/contraseña/i);
  });

  it('400: faltan campos, tipos incorrectos, cuerpo vacío o JSON inválido', async () => {
    expect((await register({ email: USER.email, password: USER.password })).status).toBe(400);
    expect((await register({ ...USER, password: { x: 1 } })).status).toBe(400);
    expect((await request(app).post('/auth/register')).status).toBe(400);
    const malo = await request(app)
      .post('/auth/register')
      .set('Content-Type', 'application/json')
      .send('{"email": ');
    expect(malo.status).toBe(400);
  });
});

describe('POST /auth/login', () => {
  beforeEach(async () => {
    await register(USER);
    db.prepare("UPDATE users SET estado = 'aprobado'").run();
  });

  it('200: devuelve usuario y token con credenciales correctas', async () => {
    const res = await login({ email: 'ana@example.com', password: USER.password });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: 'ana@example.com', nombre: 'Ana' });
    expect(jwt.verify(res.body.token, SECRET)).toBeTruthy();
  });

  it('200: acepta el email en mayúsculas', async () => {
    const res = await login({ email: 'ANA@EXAMPLE.COM', password: USER.password });
    expect(res.status).toBe(200);
  });

  it('401: password incorrecto', async () => {
    const res = await login({ email: USER.email, password: 'otra-clave-123' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Credenciales inválidas' });
  });

  it('401: email inexistente, con la misma respuesta que password incorrecto', async () => {
    const res = await login({ email: 'nadie@example.com', password: USER.password });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Credenciales inválidas' });
  });

  it('400: faltan campos', async () => {
    expect((await login({ email: USER.email })).status).toBe(400);
    expect((await login({})).status).toBe(400);
  });
});
