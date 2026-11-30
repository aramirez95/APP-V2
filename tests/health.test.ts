import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { HttpError } from '../src/shared/http-error.js';

// Estas pruebas no tocan la base: la fábrica de datos falla si alguien la usa.
const sinDatos = () => ({
  rpc: async () => {
    throw new HttpError(500, 'no debería consultarse');
  },
});

describe('GET /health', () => {
  it('responde 200 con status ok', async () => {
    const res = await request(createApp({ datos: sinDatos })).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('endurecimiento HTTP', () => {
  it('envía cabeceras de seguridad y una CSP que permite conectar solo con la propia API y Supabase', async () => {
    const app = createApp({ datos: sinDatos, supabaseUrl: 'https://abc.supabase.co' });
    const res = await request(app).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("connect-src 'self' https://abc.supabase.co");
  });

  it('rechaza cuerpos JSON de más de 1 MB', async () => {
    const res = await request(createApp({ datos: sinDatos }))
      .post('/procesos/civil/X/oficio')
      .set('Authorization', 'Bearer x')
      .send({ contenido: 'x'.repeat(1_100_000) });
    expect(res.status).toBe(413);
  });
});

describe('frontend compilado', () => {
  it('sirve index.html para las rutas de la SPA, los estáticos tal cual y deja intactas las rutas de la API', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lbs-web-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>LBS</title>');
    writeFileSync(join(dir, 'app.js'), 'console.log(1)');
    const app = createApp({ datos: sinDatos, webDist: dir });

    expect((await request(app).get('/tablero').set('Accept', 'text/html')).text).toContain('<title>LBS</title>');
    expect((await request(app).get('/app.js')).text).toBe('console.log(1)');
    expect((await request(app).get('/health')).body).toEqual({ status: 'ok' });
    expect((await request(app).get('/procesos/exportar').set('Accept', 'text/html')).status).toBe(401);
    // Peticiones de datos (fetch, curl) a rutas que no existen: 404 JSON, no la página.
    const res = await request(app).get('/dashboard').set('Accept', '*/*');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'No encontrado' });
  });

  it('valida el token antes de recibir el archivo de una importación', async () => {
    let consultas = 0;
    const app = createApp({
      datos: () => ({
        rpc: async () => {
          consultas++;
          throw new HttpError(401, 'Sesión inválida o expirada');
        },
      }),
    });
    const res = await request(app)
      .post('/procesos/importar')
      .set('Authorization', 'Bearer falso')
      .attach('archivo', Buffer.alloc(1024), 'x.xlsx');
    expect(res.status).toBe(401);
    expect(consultas).toBe(1); // solo la comprobación de la sesión; el Excel no llegó a leerse
  });
});
