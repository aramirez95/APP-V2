import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db/connection.js';

describe('GET /health', () => {
  it('responde 200 con status ok', async () => {
    const res = await request(createApp({ db: openDb(':memory:') })).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('endurecimiento HTTP', () => {
  it('envía cabeceras de seguridad de helmet', async () => {
    const app = createApp({ db: openDb(':memory:') });
    const res = await request(app).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('limita los intentos de login con 429', async () => {
    const app = createApp({ db: openDb(':memory:'), authRateLimitMax: 3 });
    const intento = () => request(app).post('/auth/login').send({ email: 'a@b.co', password: 'x' });
    for (let i = 0; i < 3; i++) expect((await intento()).status).toBe(401);
    expect((await intento()).status).toBe(429);
  });
});
