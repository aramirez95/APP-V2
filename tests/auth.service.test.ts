import { beforeEach, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { openDb, type Db } from '../src/db/connection.js';
import { initSchema } from '../src/db/schema.js';
import { createAuthService, type AuthService } from '../src/modules/auth/service.js';
import { HttpError } from '../src/shared/http-error.js';

const SECRET = 'test-secret';
const USER = { email: 'Ana@Example.com', password: 'clave-segura-1', nombre: 'Ana' };

let db: Db;
let auth: AuthService;
beforeEach(() => {
  db = openDb(':memory:');
  initSchema(db);
  auth = createAuthService(db, SECRET);
});

async function rechazo(p: Promise<unknown>): Promise<HttpError> {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(HttpError);
    return e as HttpError;
  }
  throw new Error('Se esperaba que la promesa fuera rechazada');
}

describe('register', () => {
  it('guarda el usuario pendiente con el password hasheado y sin devolver token', async () => {
    const { user, ...resto } = await auth.register(USER);
    expect(resto).not.toHaveProperty('token');

    const row = db.prepare('SELECT * FROM users').get() as {
      id: number;
      email: string;
      password_hash: string;
      nombre: string;
    };
    expect(row.email).toBe('ana@example.com');
    expect(row.nombre).toBe('Ana');
    expect(row.password_hash).not.toBe(USER.password);
    expect(row.password_hash).toMatch(/^\$2[aby]\$/);
    expect(user).toEqual({ id: row.id, email: 'ana@example.com', nombre: 'Ana', rol: 'usuario', estado: 'pendiente' });
    expect(user).not.toHaveProperty('password_hash');
  });

  it('falla con email duplicado, también si cambian las mayúsculas', async () => {
    await auth.register(USER);
    const err = await rechazo(auth.register({ ...USER, email: 'ANA@example.COM' }));
    expect(err.status).toBe(409);
    expect((db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n).toBe(1);
  });

  it('rechaza datos inválidos', async () => {
    expect((await rechazo(auth.register({ ...USER, email: 'no-es-email' }))).status).toBe(400);
    expect((await rechazo(auth.register({ ...USER, password: 'corta' }))).status).toBe(400);
    expect((await rechazo(auth.register({ ...USER, nombre: '  ' }))).status).toBe(400);
  });
});

describe('login', () => {
  beforeEach(async () => {
    await auth.register(USER);
    db.prepare("UPDATE users SET estado = 'aprobado'").run();
  });

  it('403 si la cuenta está pendiente o rechazada (solo con la contraseña correcta)', async () => {
    db.prepare("UPDATE users SET estado = 'pendiente'").run();
    expect((await rechazo(auth.login({ email: 'ana@example.com', password: USER.password }))).status).toBe(403);
    expect((await rechazo(auth.login({ email: 'ana@example.com', password: 'otra-clave-1' }))).status).toBe(401);
    db.prepare("UPDATE users SET estado = 'rechazado'").run();
    expect((await rechazo(auth.login({ email: 'ana@example.com', password: USER.password }))).status).toBe(403);
  });

  it('devuelve un JWT con credenciales correctas', async () => {
    const { token } = await auth.login({ email: 'ana@example.com', password: USER.password });
    const payload = jwt.verify(token, SECRET) as jwt.JwtPayload;
    expect(payload.email).toBe('ana@example.com');
    expect(payload.exp! - payload.iat!).toBe(24 * 60 * 60);
  });

  it('falla con password incorrecto', async () => {
    const err = await rechazo(auth.login({ email: 'ana@example.com', password: 'otra-clave-123' }));
    expect(err.status).toBe(401);
  });

  it('falla con email inexistente, con el mismo error que un password incorrecto', async () => {
    const err = await rechazo(auth.login({ email: 'nadie@example.com', password: USER.password }));
    expect(err.status).toBe(401);
    expect(err.message).toBe('Credenciales inválidas');
  });

  it('funciona con el email en mayúsculas', async () => {
    const { token } = await auth.login({ email: '  ANA@EXAMPLE.COM ', password: USER.password });
    expect(jwt.verify(token, SECRET)).toBeTruthy();
  });
});
