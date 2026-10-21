import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { openDb, type Db } from '../src/db/connection.js';
import { construirResumen, type FilaAgrupada } from '../src/modules/dashboard/service.js';
import { clienteAutenticado, registrarUsuario } from './helpers.js';

let db: Db;
let app: Express;
let ana: ReturnType<typeof clienteAutenticado>;
let luis: ReturnType<typeof clienteAutenticado>;

beforeEach(async () => {
  db = openDb(':memory:');
  app = createApp({ db });
  ana = clienteAutenticado(app, await registrarUsuario(app, db, 'ana@example.com'));
  luis = clienteAutenticado(app, await registrarUsuario(app, db, 'luis@example.com'));
});

const crear = (c: typeof ana, tipo: string, radicado: string, extra: object = {}) =>
  c.post(`/procesos/${tipo}`).send({ radicado, ...extra });

describe('autenticación', () => {
  it('401 sin token', async () => {
    expect((await request(app).get('/dashboard')).status).toBe(401);
    expect((await request(app).get('/dashboard?alcance=mios')).status).toBe(401);
  });

  it('401 con token inválido', async () => {
    const res = await request(app).get('/dashboard').set('Authorization', 'Bearer basura');
    expect(res.status).toBe(401);
  });

  it('200 con token válido', async () => {
    expect((await ana.get('/dashboard')).status).toBe(200);
  });
});

describe('GET /dashboard', () => {
  it('con la base vacía devuelve ceros y la estructura completa', async () => {
    const res = await ana.get('/dashboard');
    expect(res.body).toEqual({
      alcance: 'todos',
      total: 0,
      mios: 0,
      porTipo: { civil: 0, penal: 0, tutela: 0 },
      porJurisdiccion: [],
      porEstado: [],
      estadoPorTipo: { civil: [], penal: [], tutela: [] },
    });
  });

  it('cuenta por tipo, estado y jurisdicción, y los totales cuadran', async () => {
    await crear(ana, 'civil', 'C1', { estado: 'Secretaria', jurisdiccion: 'Civil' });
    await crear(ana, 'civil', 'C2', { estado: 'Despacho', jurisdiccion: 'Civil' });
    await crear(luis, 'civil', 'C3', { estado: 'Secretaria ', jurisdiccion: 'Civil' });
    await crear(luis, 'penal', 'P1', { estado: 'Secretaria', jurisdiccion: 'Penal' });
    await crear(ana, 'tutela', 'T1', { jurisdiccion: 'CONSTITUCIONAL' });

    const { body } = await ana.get('/dashboard');
    expect(body.total).toBe(5);
    expect(body.mios).toBe(3);
    expect(body.porTipo).toEqual({ civil: 3, penal: 1, tutela: 1 });
    expect(body.porEstado).toEqual([
      { estado: 'Secretaria', total: 3 },
      { estado: 'Despacho', total: 1 },
      { estado: 'Sin estado', total: 1 },
    ]);
    expect(body.porJurisdiccion).toEqual([
      { jurisdiccion: 'Civil', total: 3 },
      { jurisdiccion: 'CONSTITUCIONAL', total: 1 },
      { jurisdiccion: 'Penal', total: 1 },
    ]);
    expect(body.estadoPorTipo.civil).toEqual([
      { estado: 'Secretaria', total: 2 },
      { estado: 'Despacho', total: 1 },
    ]);
    expect(body.estadoPorTipo.tutela).toEqual([{ estado: 'Sin estado', total: 1 }]);

    const suma = (xs: { total: number }[]) => xs.reduce((a, x) => a + x.total, 0);
    expect(suma(body.porEstado)).toBe(body.total);
    expect(suma(body.porJurisdiccion)).toBe(body.total);
  });

  it('alcance=mios filtra todos los desgloses por el usuario autenticado', async () => {
    await crear(ana, 'civil', 'C1', { estado: 'Secretaria', jurisdiccion: 'Civil' });
    await crear(luis, 'civil', 'C2', { estado: 'Despacho', jurisdiccion: 'Civil' });
    await crear(luis, 'penal', 'P1', { estado: 'Despacho', jurisdiccion: 'Penal' });

    const { body } = await ana.get('/dashboard?alcance=mios');
    expect(body).toMatchObject({
      alcance: 'mios',
      total: 1,
      mios: 1,
      porTipo: { civil: 1, penal: 0, tutela: 0 },
      porEstado: [{ estado: 'Secretaria', total: 1 }],
      porJurisdiccion: [{ jurisdiccion: 'Civil', total: 1 }],
    });
  });

  it('400 con un alcance inválido', async () => {
    expect((await ana.get('/dashboard?alcance=otros')).status).toBe(400);
  });
});

describe('construirResumen: normalización', () => {
  const fila = (estado: string | null, total: number, extra: Partial<FilaAgrupada> = {}): FilaAgrupada => ({
    tipo: 'civil',
    estado,
    jurisdiccion: 'Civil',
    propio: 0,
    total,
    ...extra,
  });

  it('une variantes con mayúsculas y tildes, y usa la más frecuente como etiqueta', () => {
    const r = construirResumen(
      [fila('DESPACHO', 1), fila('Despacho', 5), fila('despacho', 2), fila('Tránsito', 1), fila('TRÁNSITO', 2)],
      'todos',
    );
    expect(r.porEstado).toEqual([
      { estado: 'Despacho', total: 8 },
      { estado: 'TRÁNSITO', total: 3 },
    ]);
  });

  it('agrupa nulos y vacíos como "Sin estado"', () => {
    const r = construirResumen([fila(null, 2), fila('', 3)], 'todos');
    expect(r.porEstado).toEqual([{ estado: 'Sin estado', total: 5 }]);
  });
});
