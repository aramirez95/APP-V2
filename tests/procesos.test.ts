import { beforeEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import ExcelJS from 'exceljs';
import request from 'supertest';
import type { Express } from 'express';
import type { Db } from '../src/db/connection.js';
import { appDePrueba, clienteAutenticado, crearUsuario, dbDePrueba, navegador, type Navegador } from './helpers.js';

type Fila = Record<number, ExcelJS.CellValue>;

/** Construye un .xlsx con la misma disposición de columnas que la plantilla real. */
async function crearExcel(hojas: { civil?: Fila[]; penal?: Fila[]; tutela?: Fila[] }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const nombres = { civil: 'CIVIL', penal: 'GARANTIAS Y CONOCIMIENTO ', tutela: 'TUTELAS ' } as const;
  for (const [tipo, filas] of Object.entries(hojas) as [keyof typeof nombres, Fila[]][]) {
    const ws = wb.addWorksheet(nombres[tipo]);
    ws.addRow(['', 'ESTADO']); // cabecera
    for (const f of filas) {
      const row = ws.addRow([]);
      for (const [col, v] of Object.entries(f)) row.getCell(Number(col)).value = v;
    }
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const civil = (radicado: string, estado = 'Secretaria'): Fila => ({
  1: radicado,
  2: estado,
  3: 'Civil ',
  4: 'Ejecutivo',
  5: 'Si',
  6: 'Ejecutivo Singular ',
  7: 'NIT ',
  8: 8909039388,
  9: 'Bancolombia SA',
  11: { text: 'notificaciones@bancolombia.com.co ', hyperlink: 'mailto:x' },
  22: 'Cedula',
  23: 21114102,
  24: 'Angela Bohorquez',
  37: '8 Archivos PDF',
  42: 'SI',
});
const penal = (radicado: string): Fila => ({
  1: radicado,
  2: 'Secretaria',
  3: 'Penal ',
  4: 'Garantias',
  5: 'Formulacion Imputacion',
  6: '25 875 60 00698 2018 00200',
  7: 'Fraude',
  15: 41398224,
  16: 'Maria Acuña',
  29: 'Procesado X',
  38: 'PROGRAMADA',
});
const tutela = (radicado: string): Fila => ({
  1: radicado,
  2: 'Secretaria',
  3: 'CONSTITUCIONAL ',
  4: 'Tutela',
  5: 'VIDA DIGNA',
  7: 41538853,
  8: 'Rosa Morantes',
  13: 'Alcaldia de Villeta',
});

let db: Db;
let app: Express;
let anaId: string;
/** Operaciones del navegador (supabase-js) como Ana. */
let api: Navegador;
/** Peticiones a la API Express (Excel y Word) con la sesión de Ana. */
let http: ReturnType<typeof clienteAutenticado>;
beforeEach(async () => {
  db = await dbDePrueba();
  app = appDePrueba(db);
  anaId = await crearUsuario(db, 'ana@example.com');
  api = navegador(db, anaId);
  http = clienteAutenticado(app, anaId);
});

const importar = (buf: Buffer, modo?: string) =>
  http
    .post('/procesos/importar' + (modo ? `?modo=${modo}` : ''))
    .attach('archivo', buf, 'registros.xlsx');

describe('importación desde Excel', () => {
  it('carga las tres hojas y guarda cada tipo con sus partes y detalle', async () => {
    const buf = await crearExcel({
      civil: [civil('2587540890012005 00025'), civil('2587540890012007 00203')],
      penal: [penal('2587540890012026 00114')],
      tutela: [tutela('2587540890012019 00083')],
    });
    const res = await importar(buf);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ creados: 4, actualizados: 0, eliminados: 0, errores: [] });
    expect(res.body.hojas).toEqual(['civil', 'penal', 'tutela']);

    const c = await api.obtener('civil', '2587540890012005 00025');
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({
      tipo: 'civil',
      estado: 'Secretaria',
      jurisdiccion: 'Civil',
      subclasificacion: 'Ejecutivo Singular',
      observaciones: '8 Archivos PDF',
      detalle: { auto_seguir_adelante: 'Si', al_despacho: 'SI', sin_acta_audiencia: null },
    });
    expect(c.body.partes).toEqual([
      expect.objectContaining({ rol: 'demandante', orden: 1, identificacion: '8909039388', email: 'notificaciones@bancolombia.com.co' }),
      expect.objectContaining({ rol: 'demandado', orden: 1, nombre: 'Angela Bohorquez' }),
    ]);

    const p = await api.obtener('penal', '2587540890012026 00114');
    expect(p.body.detalle).toMatchObject({ radicado_noticia: '25 875 60 00698 2018 00200', delito: 'Fraude', audiencia_pendiente: 'PROGRAMADA' });
    expect(p.body.partes.map((x: { rol: string }) => x.rol)).toEqual(['victima', 'procesado']);

    const t = await api.obtener('tutela', '2587540890012019 00083');
    expect(t.body.detalle).toEqual({});
    expect(t.body.partes.map((x: { rol: string }) => x.rol)).toEqual(['accionante', 'accionado']);
  });

  it('upsert: agrega nuevos y modifica existentes sin borrar el resto', async () => {
    await importar(await crearExcel({ civil: [civil('A 1'), civil('A 2')] }));
    const res = await importar(await crearExcel({ civil: [civil('A 2', 'Despacho'), civil('A 3')] }));
    expect(res.body).toMatchObject({ creados: 1, actualizados: 1, eliminados: 0 });

    const lista = await api.listar('civil');
    expect(lista.body.total).toBe(3);
    const a2 = await api.obtener('civil', 'A 2');
    expect(a2.body.estado).toBe('Despacho');
  });

  it('sync: elimina los que ya no están, solo en las hojas presentes', async () => {
    await importar(await crearExcel({ civil: [civil('A 1'), civil('A 2')], tutela: [tutela('T 1')] }));
    const res = await importar(await crearExcel({ civil: [civil('A 2')] }), 'sync');
    expect(res.body).toMatchObject({ creados: 0, actualizados: 1, eliminados: 1 });

    expect((await api.listar('civil')).body.total).toBe(1);
    expect((await api.listar('tutela')).body.total).toBe(1);
  });

  it('eliminar: borra masivamente los radicados listados en el Excel', async () => {
    await importar(await crearExcel({ civil: [civil('A 1'), civil('A 2')], penal: [penal('P 1')] }));
    const res = await importar(await crearExcel({ civil: [civil('A 1')], penal: [penal('P 1')] }), 'eliminar');
    expect(res.body).toMatchObject({ creados: 0, actualizados: 0, eliminados: 2 });
    expect((await api.listar('civil')).body.total).toBe(1);
    expect((await api.listar('penal')).body.total).toBe(0);
  });

  it('reporta filas sin radicado y radicados duplicados sin abortar', async () => {
    const buf = await crearExcel({
      civil: [civil('A 1'), civil('A 1'), { 2: 'Secretaria', 3: 'Civil' }, {}],
    });
    const res = await importar(buf);
    expect(res.body.creados).toBe(1);
    expect(res.body.errores).toHaveLength(2);
    expect(res.body.errores.map((e: { fila: number }) => e.fila)).toEqual([3, 4]);
  });

  it('rechaza peticiones inválidas', async () => {
    expect((await http.post('/procesos/importar')).status).toBe(400);
    const noExcel = await importar(Buffer.from('no es un excel'));
    expect(noExcel.status).toBe(400);
    const modo = await importar(await crearExcel({ civil: [civil('A 1')] }), 'borrar-todo');
    expect(modo.status).toBe(400);
    const sinHojas = new ExcelJS.Workbook();
    sinHojas.addWorksheet('Otra');
    const vacio = await importar(Buffer.from(await sinHojas.xlsx.writeBuffer()));
    expect(vacio.status).toBe(400);
  });
});

describe('CRUD individual', () => {
  const body = {
    radicado: ' 2587  0001 ',
    estado: 'Despacho',
    jurisdiccion: 'Civil',
    detalle: { al_despacho: 'SI' },
    partes: [
      { rol: 'demandante', nombre: 'Ana', identificacion: 123 },
      { rol: 'demandado', nombre: 'Luis' },
    ],
  };

  it('crea, consulta, modifica y elimina', async () => {
    const creado = await api.crear('civil', body);
    expect(creado.status).toBe(201);
    expect(creado.body.radicado).toBe('2587 0001');
    expect(creado.body.partes[0]).toMatchObject({ rol: 'demandante', orden: 1, identificacion: '123' });

    expect((await api.crear('civil', body)).status).toBe(409);

    const mod = await api.actualizar('civil', '2587 0001', { estado: 'Secretaria', partes: [{ rol: 'demandante', nombre: 'Ana María' }] });
    expect(mod.status).toBe(200);
    expect(mod.body).toMatchObject({ estado: 'Secretaria', detalle: { al_despacho: null } });
    expect(mod.body.partes).toHaveLength(1);

    expect((await api.eliminar('civil', '2587 0001')).status).toBe(204);
    expect((await api.obtener('civil', '2587 0001')).status).toBe(404);
    expect((await api.eliminar('civil', '2587 0001')).status).toBe(404);
  });

  it('elimina de forma masiva por lista de radicados', async () => {
    for (const r of ['R1', 'R2', 'R3']) await api.crear('tutela', { radicado: r });
    const res = await api.eliminarVarios('tutela', ['R1', 'R3', 'NOEXISTE']);
    expect(res.body).toEqual({ eliminados: 2 });
    expect((await api.listar('tutela')).body.items.map((p: { radicado: string }) => p.radicado)).toEqual(['R2']);
  });

  it('valida el cuerpo y el tipo', async () => {
    expect((await api.crear('civil', {})).status).toBe(400);
    expect((await api.crear('civil', { radicado: 'X', partes: [{ rol: 'victima' }] })).status).toBe(400);
    expect((await api.crear('otro', { radicado: 'X' })).status).toBe(400);
    expect((await api.actualizar('civil', 'NOEXISTE', {})).status).toBe(404);
  });
});

describe('listado por tipo', () => {
  it('lista cada tipo por separado, con paginación', async () => {
    await importar(
      await crearExcel({ civil: [civil('A 1'), civil('A 2'), civil('A 3')], penal: [penal('P 1')], tutela: [tutela('T 1')] }),
    );

    const civiles = await api.listar('civil');
    expect(civiles.body.total).toBe(3);
    expect((await api.listar('penal')).body.total).toBe(1);
    expect((await api.listar('tutela')).body.items[0].radicado).toBe('T 1');
    expect(civiles.body.items.every((p: { tipo: string }) => p.tipo === 'civil')).toBe(true);

    const pag = await api.listar('civil', {}, 2, 1);
    expect(pag.body.total).toBe(3);
    expect(pag.body.items.map((p: { radicado: string }) => p.radicado)).toEqual(['A 2', 'A 3']);
    expect((await api.listar('civil', {}, -1)).status).toBe(400);
  });
});

describe('autenticación y propiedad', () => {
  let otro: Navegador;
  let otroId: string;
  beforeEach(async () => {
    otroId = await crearUsuario(db, 'luis@example.com');
    otro = navegador(db, otroId);
  });
  const miId = () => anaId;

  it('401: todos los endpoints de la API exigen token, y un token inválido no da acceso', async () => {
    for (const [m, url] of [
      ['get', '/procesos/exportar'],
      ['post', '/procesos/importar'],
      ['get', '/procesos/civil/X/informe-secretarial'],
      ['post', '/procesos/civil/X/oficio'],
    ] as const) {
      expect((await request(app)[m](url)).status, `${m} ${url}`).toBe(401);
    }
    // Un token falso llega a la base, que lo rechaza (en producción, Supabase valida firma y caducidad).
    await api.crear('civil', { radicado: 'X' });
    const falso = clienteAutenticado(app, 'no-es-un-jwt');
    expect((await falso.get('/procesos/exportar')).status).toBe(401);
    expect((await falso.get('/procesos/civil/X/informe-secretarial')).status).toBe(401);
    expect((await falso.post('/procesos/civil/X/oficio').send({ asunto: 'a', contenido: 'b' })).status).toBe(401);
    // /health sigue público
    expect((await request(app).get('/health')).status).toBe(200);
  });

  it('una cuenta pendiente no puede importar ni descargar (403 antes de leer el archivo)', async () => {
    const pendiente = clienteAutenticado(app, await crearUsuario(db, 'p@example.com', { estado: 'pendiente' }));
    await api.crear('civil', { radicado: 'M 1' });
    expect((await pendiente.post('/procesos/importar').attach('archivo', await crearExcel({ civil: [civil('Z 1')] }), 'x.xlsx')).status).toBe(403);
    expect((await pendiente.get('/procesos/civil/M%201/informe-secretarial')).status).toBe(403);
    expect((await pendiente.get('/procesos/exportar')).status).toBe(403);
    expect((await api.listar('civil')).body.total).toBe(1);
  });

  it('asocia al usuario autenticado los procesos creados individualmente y por Excel', async () => {
    const creado = await api.crear('civil', { radicado: 'M 1' });
    expect(creado.body.user_id).toBe(miId());

    await importar(await crearExcel({ penal: [penal('P 1')] }));
    expect((await api.obtener('penal', 'P 1')).body.user_id).toBe(miId());

    const deOtro = await otro.crear('civil', { radicado: 'L 1' });
    expect(deOtro.body.user_id).toBe(otroId);
  });

  it('403 al eliminar un proceso ajeno; el dueño sí puede', async () => {
    await api.crear('civil', { radicado: 'M 1' });

    const res = await otro.eliminar('civil', 'M 1');
    expect(res.status).toBe(403);
    expect((await api.obtener('civil', 'M 1')).status).toBe(200);

    expect((await api.eliminar('civil', 'M 1')).status).toBe(204);
  });

  it('403 en eliminación masiva si alguno es ajeno, sin borrar nada', async () => {
    await api.crear('civil', { radicado: 'M 1' });
    await otro.crear('civil', { radicado: 'L 1' });

    const res = await api.eliminarVarios('civil', ['M 1', 'L 1']);
    expect(res.status).toBe(403);
    expect((await api.listar('civil')).body.total).toBe(2);
  });

  it('403 en importación modo eliminar con radicados ajenos, sin borrar nada', async () => {
    await api.crear('civil', { radicado: 'A 1' });
    await otro.crear('civil', { radicado: 'A 2' });

    const res = await importar(await crearExcel({ civil: [civil('A 1'), civil('A 2')] }), 'eliminar');
    expect(res.status).toBe(403);
    expect((await api.listar('civil')).body.total).toBe(2);
  });

  it('sync solo elimina procesos propios y respeta los ajenos', async () => {
    await api.crear('civil', { radicado: 'M 1' });
    await api.crear('civil', { radicado: 'M 2' });
    await otro.crear('civil', { radicado: 'L 1' });

    const res = await importar(await crearExcel({ civil: [civil('M 1')] }), 'sync');
    expect(res.body).toMatchObject({ eliminados: 1 });
    const radicados = (await api.listar('civil')).body.items.map((p: { radicado: string }) => p.radicado);
    expect(radicados).toEqual(['L 1', 'M 1']);
  });

  it('modificar un proceso no cambia su propietario', async () => {
    await api.crear('civil', { radicado: 'M 1' });
    await importar(await crearExcel({ civil: [civil('M 1', 'Despacho')] }));
    const p = await api.obtener('civil', 'M 1');
    expect(p.body).toMatchObject({ estado: 'Despacho', user_id: miId() });
  });
});

const REAL = resolve(process.cwd(), 'TABLA REGISTROS APP nueva.xlsx');
describe.skipIf(!existsSync(REAL))('Excel real', () => {
  it('importa las tres hojas sin errores de formato', async () => {
    const res = await http.post('/procesos/importar').attach('archivo', REAL);
    expect(res.status).toBe(200);
    expect(res.body.hojas).toEqual(['civil', 'penal', 'tutela']);
    expect(res.body.creados).toBeGreaterThan(0);
    expect(res.body.errores).toEqual([]);
    for (const t of ['civil', 'penal', 'tutela']) {
      expect((await api.listar(t)).body.total).toBeGreaterThan(0);
    }
  });
});
