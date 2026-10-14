import { describe, expect, it } from 'vitest';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { requireAuth } from '../src/modules/auth/middleware.js';
import { HttpError } from '../src/shared/http-error.js';

const SECRET = 'test-secret';

function crearApp() {
  const app = express();
  app.get('/privado', requireAuth(SECRET), (req, res) => {
    res.json({ user: req.user });
  });
  app.use(((err, _req, res, _next) => {
    res.status(err instanceof HttpError ? err.status : 500).json({ error: err.message });
  }) as express.ErrorRequestHandler);
  return app;
}

const token = (opts: jwt.SignOptions = { expiresIn: '1h' }, secret = SECRET) =>
  jwt.sign({ email: 'ana@example.com' }, secret, { subject: '7', ...opts });

describe('requireAuth', () => {
  it('deja pasar un token válido y adjunta el usuario a la request', async () => {
    const res = await request(crearApp()).get('/privado').set('Authorization', `Bearer ${token()}`);
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ id: 7, email: 'ana@example.com' });
  });

  it('401 sin header Authorization', async () => {
    const res = await request(crearApp()).get('/privado');
    expect(res.status).toBe(401);
  });

  it('401 con un esquema distinto de Bearer o sin token', async () => {
    const app = crearApp();
    expect((await request(app).get('/privado').set('Authorization', `Basic ${token()}`)).status).toBe(401);
    expect((await request(app).get('/privado').set('Authorization', 'Bearer')).status).toBe(401);
    expect((await request(app).get('/privado').set('Authorization', token())).status).toBe(401);
  });

  it('401 con un token expirado', async () => {
    const expirado = token({ expiresIn: -60 });
    const res = await request(crearApp()).get('/privado').set('Authorization', `Bearer ${expirado}`);
    expect(res.status).toBe(401);
  });

  it('401 con un token malformado', async () => {
    const res = await request(crearApp()).get('/privado').set('Authorization', 'Bearer esto.no.es-un-jwt');
    expect(res.status).toBe(401);
  });

  it('401 con un token firmado con otro secreto', async () => {
    const ajeno = token({ expiresIn: '1h' }, 'otro-secreto');
    const res = await request(crearApp()).get('/privado').set('Authorization', `Bearer ${ajeno}`);
    expect(res.status).toBe(401);
  });

  it('401 con un token sin firma (alg none)', async () => {
    const none = jwt.sign({ email: 'ana@example.com', sub: '7' }, '', { algorithm: 'none' });
    const res = await request(crearApp()).get('/privado').set('Authorization', `Bearer ${none}`);
    expect(res.status).toBe(401);
  });
});
