import { beforeEach, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { openDb, type Db } from '../src/db/connection.js';
import { clienteAutenticado, registrarUsuario } from './helpers.js';

const parte = (rol: string, orden: number, n: string) => ({
  rol,
  orden,
  tipo_identificacion: 'Cedula',
  identificacion: `10${orden}${n}`,
  nombre: `Nombre ${rol} ${orden}`,
  telefono: '3001234567',
  email: `${rol}${orden}@example.com`,
});

let app: Express;
let db: Db;
let api: ReturnType<typeof clienteAutenticado>;

beforeEach(async () => {
  db = openDb(':memory:');
  app = createApp({ db });
  api = clienteAutenticado(app, await registrarUsuario(app, db, 'ana@example.com'));
});

describe('tablas de SQLite', () => {
  it('existen las tablas de cada tipo con todas las columnas de la plantilla', () => {
    const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
    expect(cols('proceso_civil')).toEqual(
      expect.arrayContaining([
        'auto_seguir_adelante', 'sin_acta_audiencia', 'para_entrar_despacho',
        'actuacion_pendiente_secretaria', 'posible_desistimiento_tacito', 'al_despacho',
      ]),
    );
    expect(cols('proceso_penal')).toEqual(
      expect.arrayContaining(['radicado_noticia', 'delito', 'denunciado', 'actas_pendientes', 'audiencia_pendiente']),
    );
    expect(cols('partes')).toEqual(
      expect.arrayContaining(['tipo_identificacion', 'identificacion', 'tarjeta_profesional', 'nombre', 'telefono', 'email']),
    );
  });
});

describe('crear, modificar y eliminar con todos los campos de la plantilla', () => {
  it('civil: 6 campos de detalle, 3 demandantes y 3 demandados', async () => {
    const detalle = {
      auto_seguir_adelante: 'Si', sin_acta_audiencia: 'No', para_entrar_despacho: 'Si',
      actuacion_pendiente_secretaria: 'Si', posible_desistimiento_tacito: 'No', al_despacho: 'SI',
    };
    const partes = [1, 2, 3].flatMap((i) => [parte('demandante', i, 'a'), parte('demandado', i, 'b')]);
    const res = await api.post('/procesos/civil').send({
      radicado: 'C-1', estado: 'Despacho', jurisdiccion: 'Civil', clasificacion: 'Ejecutivo',
      subclasificacion: 'Ejecutivo Singular', observaciones: '8 PDF', detalle, partes,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ estado: 'Despacho', subclasificacion: 'Ejecutivo Singular', observaciones: '8 PDF', detalle });
    expect(res.body.partes).toHaveLength(6);
    expect(res.body.partes).toContainEqual(expect.objectContaining(parte('demandado', 3, 'b')));

    const mod = await api.put('/procesos/civil/C-1').send({ estado: 'Secretaria', detalle: { al_despacho: 'NO' }, partes: [parte('demandante', 1, 'z')] });
    expect(mod.status).toBe(200);
    expect(mod.body).toMatchObject({ estado: 'Secretaria', detalle: { al_despacho: 'NO', sin_acta_audiencia: null } });
    expect(mod.body.partes).toHaveLength(1);

    expect((await api.delete('/procesos/civil/C-1')).status).toBe(204);
    expect(db.prepare('SELECT COUNT(*) AS n FROM proceso_civil').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM partes').get()).toEqual({ n: 0 });
  });

  it('penal: detalle, cinco roles y tarjeta profesional de los apoderados', async () => {
    const detalle = {
      radicado_noticia: '25 875 60 00698 2018 00200', delito: 'Fraude', denunciado: 'Pedro',
      actas_pendientes: 'SI', audiencia_pendiente: 'PROGRAMADA',
    };
    const partes = [
      parte('denunciante', 1, 'a'), parte('victima', 1, 'b'),
      { ...parte('apoderado_victima', 1, 'c'), tarjeta_profesional: 'TP-1' },
      parte('procesado', 1, 'd'),
      { ...parte('apoderado_procesado', 1, 'e'), tarjeta_profesional: 'TP-2' },
    ];
    const res = await api.post('/procesos/penal').send({ radicado: 'P-1', detalle, partes });
    expect(res.status).toBe(201);
    expect(res.body.detalle).toEqual(detalle);
    expect(res.body.partes).toHaveLength(5);
    expect(res.body.partes.find((p: { rol: string }) => p.rol === 'apoderado_procesado')).toMatchObject({ tarjeta_profesional: 'TP-2' });
    expect(res.body.partes.find((p: { rol: string }) => p.rol === 'victima').tarjeta_profesional).toBeNull();

    expect((await api.put('/procesos/penal/P-1').send({ detalle: { delito: 'Hurto' } })).body.detalle).toMatchObject({
      delito: 'Hurto', denunciado: null,
    });
    expect((await api.delete('/procesos/penal/P-1')).status).toBe(204);
    expect(db.prepare('SELECT COUNT(*) AS n FROM proceso_penal').get()).toEqual({ n: 0 });
  });

  it('tutela: accionante y accionado sin tabla de detalle', async () => {
    const res = await api.post('/procesos/tutela').send({
      radicado: 'T-1', subclasificacion: 'VIDA DIGNA', partes: [parte('accionante', 1, 'a'), parte('accionado', 1, 'b')],
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ subclasificacion: 'VIDA DIGNA', detalle: {} });
    expect(res.body.partes).toHaveLength(2);
    expect((await api.delete('/procesos/tutela/T-1')).status).toBe(204);
  });

  it('rechaza roles de otro tipo, partes duplicadas y orden inválido', async () => {
    expect((await api.post('/procesos/tutela').send({ radicado: 'X', partes: [{ rol: 'demandante' }] })).status).toBe(400);
    expect((await api.post('/procesos/civil').send({ radicado: 'X', partes: [parte('demandante', 1, 'a'), parte('demandante', 1, 'b')] })).status).toBe(400);
    expect((await api.post('/procesos/civil').send({ radicado: 'X', partes: [{ rol: 'demandante', orden: 0 }] })).status).toBe(400);
  });
});

describe('la creación solo ocurre con POST', () => {
  it('PUT y DELETE sobre un radicado inexistente devuelven 404 y no crean nada', async () => {
    expect((await api.put('/procesos/civil/NUEVO').send({ radicado: 'NUEVO', estado: 'X' })).status).toBe(404);
    expect((await api.delete('/procesos/civil/NUEVO')).status).toBe(404);
    expect(db.prepare('SELECT COUNT(*) AS n FROM procesos').get()).toEqual({ n: 0 });
  });

  it('el radicado de la URL manda sobre el del cuerpo al modificar', async () => {
    await api.post('/procesos/civil').send({ radicado: 'A' });
    const res = await api.put('/procesos/civil/A').send({ radicado: 'B', estado: 'X' });
    expect(res.body.radicado).toBe('A');
    expect(db.prepare('SELECT COUNT(*) AS n FROM procesos').get()).toEqual({ n: 1 });
  });
});
