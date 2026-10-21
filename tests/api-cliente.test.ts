import { beforeEach, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { openDb, type Db } from '../src/db/connection.js';
import { generarExcel } from '../src/modules/procesos/excel.js';
import type { Proceso } from '../src/modules/procesos/types.js';
import { clienteAutenticado, registrarUsuario } from './helpers.js';

type Cliente = ReturnType<typeof clienteAutenticado>;

let db: Db;
let app: Express;
let ana: Cliente;
let luis: Cliente;
let anaToken: string;

beforeEach(async () => {
  db = openDb(':memory:');
  app = createApp({ db, corsOrigins: ['http://localhost:5173'] });
  anaToken = await registrarUsuario(app, db, 'ana@example.com');
  ana = clienteAutenticado(app, anaToken);
  luis = clienteAutenticado(app, await registrarUsuario(app, db, 'luis@example.com'));
});

type Parser = Parameters<ReturnType<Cliente['get']>['parse']>[0];
const binario: Parser = (res, cb) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

const crear = (c: Cliente, tipo: string, body: object) => c.post(`/procesos/${tipo}`).send(body);
const radicados = (res: { body: { items: { radicado: string }[] } }) => res.body.items.map((p) => p.radicado);

describe('CORS', () => {
  it('permite el origen configurado, incluido el preflight con Authorization', async () => {
    const res = await request(app)
      .options('/procesos')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'GET')
      .set('Access-Control-Request-Headers', 'authorization');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-headers']).toMatch(/authorization/i);
  });

  it('no concede acceso a otros orígenes', async () => {
    const res = await request(app).get('/health').set('Origin', 'http://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('GET /auth/me', () => {
  it('devuelve el usuario del token', async () => {
    const res = await ana.get('/auth/me');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: { id: expect.any(Number), email: 'ana@example.com', nombre: 'Test', rol: 'usuario', estado: 'aprobado' } });
  });

  it('401 sin token y 401 si el usuario ya no existe', async () => {
    expect((await request(app).get('/auth/me')).status).toBe(401);
    db.prepare("DELETE FROM users WHERE email = 'ana@example.com'").run();
    expect((await ana.get('/auth/me')).status).toBe(401);
  });
});

describe('paginación', () => {
  it('aplica un límite por defecto y devuelve limit y offset', async () => {
    const ins = db.prepare("INSERT INTO procesos (tipo, radicado) VALUES ('civil', ?)");
    for (let i = 0; i < 60; i++) ins.run(`R${String(i).padStart(3, '0')}`);

    const res = await ana.get('/procesos/civil');
    expect(res.body).toMatchObject({ total: 60, limit: 50, offset: 0 });
    expect(res.body.items).toHaveLength(50);

    const pag = await ana.get('/procesos/civil?limit=10&offset=55');
    expect(pag.body.items).toHaveLength(5);
    expect(pag.body.total).toBe(60);

    const grupo = await ana.get('/procesos?limit=2');
    expect(grupo.body.civil.items).toHaveLength(2);
    expect(grupo.body.civil.total).toBe(60);
    expect(grupo.body.penal).toMatchObject({ total: 0, items: [] });
  });

  it('400 con límites fuera de rango', async () => {
    for (const q of ['limit=0', 'limit=201', 'limit=abc', 'offset=-1']) {
      expect((await ana.get(`/procesos/civil?${q}`)).status, q).toBe(400);
    }
  });
});

describe('búsqueda y filtros', () => {
  beforeEach(async () => {
    await crear(ana, 'civil', {
      radicado: '2587-0001',
      estado: 'Tránsito',
      jurisdiccion: 'Civil',
      partes: [{ rol: 'demandante', nombre: 'Bancolombia SA', identificacion: '8909039388' }],
    });
    await crear(ana, 'civil', { radicado: '2587-0002', estado: 'TRÁNSITO ', jurisdiccion: 'Civil' });
    await crear(luis, 'civil', {
      radicado: '9999-0003',
      jurisdiccion: 'Civil',
      partes: [{ rol: 'demandado', nombre: 'María Pérez', identificacion: '123' }],
    });
    await crear(luis, 'civil', { radicado: '9999-0004', estado: 'Despacho' });
  });

  it('busca por radicado, nombre e identificación de las partes (sin distinguir mayúsculas)', async () => {
    expect(radicados(await ana.get('/procesos/civil?q=2587-0002'))).toEqual(['2587-0002']);
    expect(radicados(await ana.get('/procesos/civil?q=bancolombia'))).toEqual(['2587-0001']);
    expect(radicados(await ana.get('/procesos/civil?q=8909039388'))).toEqual(['2587-0001']);
    expect(radicados(await ana.get('/procesos/civil?q=MARÍA'))).toEqual(['9999-0003']);
    expect(radicados(await ana.get('/procesos/civil?q=nada'))).toEqual([]);
  });

  it('filtra por estado respetando tildes y mayúsculas, y por "Sin estado"', async () => {
    expect(radicados(await ana.get('/procesos/civil?estado=tr%C3%A1nsito'))).toEqual(['2587-0001', '2587-0002']);
    expect(radicados(await ana.get('/procesos/civil?estado=TRÁNSITO'))).toEqual(['2587-0001', '2587-0002']);
    expect(radicados(await ana.get('/procesos/civil?estado=Sin%20estado'))).toEqual(['9999-0003']);
  });

  it('filtra por jurisdicción, por propietario y combina filtros; total refleja el filtro', async () => {
    const res = await ana.get('/procesos/civil?jurisdiccion=civil&mios=true&estado=tránsito');
    expect(res.body.total).toBe(2);
    expect(radicados(await luis.get('/procesos/civil?mios=true'))).toEqual(['9999-0003', '9999-0004']);
    expect((await ana.get('/procesos/civil?q=2587&limit=1')).body).toMatchObject({ total: 2 });
  });

  it('400 con mios inválido', async () => {
    expect((await ana.get('/procesos/civil?mios=quiza')).status).toBe(400);
  });
});

describe('GET /procesos/exportar', () => {
  const datos = async () => {
    await crear(ana, 'civil', {
      radicado: 'C 1',
      estado: 'Despacho',
      jurisdiccion: 'Civil',
      subclasificacion: 'Ejecutivo',
      observaciones: 'obs',
      detalle: { auto_seguir_adelante: 'Si', al_despacho: 'SI' },
      partes: [
        { rol: 'demandante', orden: 1, nombre: 'A', identificacion: '1' },
        { rol: 'demandado', orden: 2, nombre: 'B', email: 'b@x.co' },
      ],
    });
    await crear(ana, 'penal', {
      radicado: 'P 1',
      estado: 'Secretaria',
      detalle: { delito: 'Fraude', audiencia_pendiente: 'PROGRAMADA' },
      partes: [{ rol: 'apoderado_victima', nombre: 'Abogado', tarjeta_profesional: 'TP-9' }],
    });
    await crear(luis, 'tutela', { radicado: 'T 1', partes: [{ rol: 'accionante', nombre: 'Rosa' }] });
  };

  const sinMeta = (p: Proceso) => {
    const { id: _i, user_id: _u, created_at: _c, updated_at: _m, ...resto } = p;
    return resto;
  };

  it('401 sin token', async () => {
    expect((await request(app).get('/procesos/exportar')).status).toBe(401);
  });

  it('genera un .xlsx con una hoja por tipo y se puede volver a importar sin pérdida', async () => {
    await datos();
    const res = await ana.get('/procesos/exportar').buffer(true).parse(binario);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/spreadsheetml/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="procesos-todos\.xlsx"/);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['CIVIL', 'GARANTIAS Y CONOCIMIENTO', 'TUTELAS']);

    // Round-trip: importar en una base nueva produce los mismos datos.
    const db2 = openDb(':memory:');
    const app2 = createApp({ db: db2 });
    const otro = clienteAutenticado(app2, await registrarUsuario(app2, db2, 'ana@example.com'));
    const imp = await otro.post('/procesos/importar').attach('archivo', res.body as Buffer, 'x.xlsx');
    expect(imp.body).toMatchObject({ creados: 3, errores: [] });

    for (const tipo of ['civil', 'penal', 'tutela']) {
      const a = (await ana.get(`/procesos/${tipo}`)).body.items.map(sinMeta);
      const b = (await otro.get(`/procesos/${tipo}`)).body.items.map(sinMeta);
      expect(b, tipo).toEqual(a);
    }
  });

  it('respeta ?tipo= y los filtros, y rechaza tipos inválidos', async () => {
    await datos();
    const res = await ana.get('/procesos/exportar?tipo=civil&mios=true').buffer(true).parse(binario);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['CIVIL']);
    expect(wb.worksheets[0]!.rowCount).toBe(2); // cabecera + 1 proceso

    expect((await ana.get('/procesos/exportar?tipo=otro')).status).toBe(400);
  });
});

describe('GET /catalogos', () => {
  it('401 sin token', async () => {
    expect((await request(app).get('/catalogos')).status).toBe(401);
  });

  it('devuelve tipos, roles, campos de detalle y los valores existentes de estado y jurisdicción', async () => {
    await crear(ana, 'civil', { radicado: 'C 1', estado: 'Despacho', jurisdiccion: 'Civil' });
    await crear(ana, 'civil', { radicado: 'C 2', estado: 'DESPACHO' });
    await crear(ana, 'penal', { radicado: 'P 1', estado: 'Secretaria', jurisdiccion: 'Penal' });

    const { body } = await ana.get('/catalogos');
    expect(body.tipos).toEqual(['civil', 'penal', 'tutela']);
    expect(body.roles.civil).toEqual(['demandante', 'demandado']);
    expect(body.detalle.tutela).toEqual([]);
    expect(body.detalle.penal).toContain('delito');
    expect(body.estados).toEqual(['Despacho', 'Secretaria']);
    expect(body.jurisdicciones).toEqual(['Civil', 'Penal', 'Sin jurisdicción']);
    expect(body.estadosPorTipo.civil).toEqual(['Despacho']);
  });
});

describe('propiedad al modificar', () => {
  const fila = (radicado: string, estado: string, dueño: number | null): Proceso =>
    ({
      id: 0,
      user_id: dueño,
      tipo: 'civil',
      radicado,
      estado,
      jurisdiccion: null,
      clasificacion: null,
      subclasificacion: null,
      observaciones: null,
      detalle: {},
      partes: [],
      created_at: '',
      updated_at: '',
    }) as Proceso;

  it('403 al modificar con PUT un proceso ajeno, sin cambiarlo', async () => {
    await crear(ana, 'civil', { radicado: 'M 1', estado: 'Secretaria' });
    const res = await luis.put('/procesos/civil/M%201').send({ estado: 'Hackeado' });
    expect(res.status).toBe(403);
    expect((await ana.get('/procesos/civil/M%201')).body.estado).toBe('Secretaria');
  });

  it('403 en importación upsert con un radicado ajeno y no aplica nada (todo o nada)', async () => {
    await crear(ana, 'civil', { radicado: 'M 1', estado: 'Secretaria' });
    const xlsx = await generarExcel({ civil: [fila('NUEVO', 'X', null), fila('M 1', 'Hackeado', null)] });

    const res = await luis.post('/procesos/importar').attach('archivo', xlsx, 'x.xlsx');
    expect(res.status).toBe(403);
    expect((await ana.get('/procesos/civil/NUEVO')).status).toBe(404);
    expect((await ana.get('/procesos/civil/M%201')).body.estado).toBe('Secretaria');
  });

  it('los procesos sin propietario los puede modificar cualquiera, y quedan a su nombre', async () => {
    db.prepare("INSERT INTO procesos (tipo, radicado, estado) VALUES ('civil', 'VIEJO', 'Despacho')").run();
    db.prepare("INSERT INTO procesos (tipo, radicado) VALUES ('civil', 'VIEJO2')").run();

    const mod = await luis.put('/procesos/civil/VIEJO').send({ estado: 'Secretaria' });
    expect(mod.status).toBe(200);
    const luisId = (await luis.get('/auth/me')).body.user.id;
    expect(mod.body.user_id).toBe(luisId);
    // ya es de Luis: Ana no puede tocarlo
    expect((await ana.put('/procesos/civil/VIEJO').send({})).status).toBe(403);

    expect((await ana.delete('/procesos/civil/VIEJO2')).status).toBe(204);
  });
});

describe('filtros por campo: radicado, nombre, identificación y clasificación', () => {
  beforeEach(async () => {
    await crear(ana, 'civil', {
      radicado: '2587540890012005 00025',
      clasificacion: 'Ejecutivo',
      partes: [
        { rol: 'demandante', nombre: 'Bancolombia SA', identificacion: '8909039388' },
        { rol: 'demandado', nombre: 'Angela María Bohórquez', identificacion: '21114102' },
      ],
    });
    await crear(ana, 'civil', { radicado: '2587540890012007 00203', clasificacion: 'Verbal' });
    await crear(ana, 'civil', { radicado: '2587540890012008 00017' });
  });

  it('radicado: ignora los espacios y devuelve coincidencias parciales', async () => {
    expect(radicados(await ana.get('/procesos/civil?radicado=2587540890012005%2000025'))).toEqual(['2587540890012005 00025']);
    expect(radicados(await ana.get('/procesos/civil?radicado=258754089001200500025'))).toEqual(['2587540890012005 00025']);
    expect(radicados(await ana.get('/procesos/civil?radicado=00203'))).toEqual(['2587540890012007 00203']);
  });

  it('nombre: busca en las partes sin distinguir mayúsculas ni tildes de capitalización', async () => {
    expect(radicados(await ana.get('/procesos/civil?nombre=BOHÓRQUEZ'))).toEqual(['2587540890012005 00025']);
    expect(radicados(await ana.get('/procesos/civil?nombre=nadie'))).toEqual([]);
  });

  it('identificación: ignora puntos y espacios', async () => {
    expect(radicados(await ana.get('/procesos/civil?identificacion=8.909.039.388'))).toEqual(['2587540890012005 00025']);
    expect(radicados(await ana.get('/procesos/civil?identificacion=211%2014102'))).toEqual(['2587540890012005 00025']);
  });

  it('clasificación: coincidencia exacta y "Sin clasificación"', async () => {
    expect(radicados(await ana.get('/procesos/civil?clasificacion=verbal'))).toEqual(['2587540890012007 00203']);
    expect(radicados(await ana.get('/procesos/civil?clasificacion=Sin%20clasificaci%C3%B3n'))).toEqual(['2587540890012008 00017']);
  });

  it('el catálogo incluye las clasificaciones existentes', async () => {
    const { body } = await ana.get('/catalogos');
    expect(body.clasificaciones).toEqual(['Ejecutivo', 'Sin clasificación', 'Verbal']);
  });
});

describe('errores de carga de archivos', () => {
  it('413 con un mensaje claro cuando el Excel supera 20 MB', async () => {
    const res = await ana
      .post('/procesos/importar')
      .attach('archivo', Buffer.alloc(21 * 1024 * 1024), 'enorme.xlsx');
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: 'El archivo supera el máximo de 20 MB' });
  });

  it('400 cuando el campo del archivo no es "archivo"', async () => {
    const res = await ana.post('/procesos/importar').attach('otro', Buffer.from('x'), 'x.xlsx');
    expect(res.status).toBe(400);
  });
});
