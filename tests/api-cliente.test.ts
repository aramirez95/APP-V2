import { beforeEach, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import request from 'supertest';
import type { Express } from 'express';
import type { Db } from '../src/db/connection.js';
import { generarExcel } from '../src/modules/procesos/excel.js';
import type { Proceso } from '../src/modules/procesos/types.js';
import {
  appDePrueba,
  clienteAutenticado,
  crearUsuario,
  dbDePrueba,
  navegador,
  openPglite,
  type Navegador,
  type Respuesta,
} from './helpers.js';

type Http = ReturnType<typeof clienteAutenticado>;

let db: Db;
let app: Express;
let anaId: string;
let luisId: string;
let ana: Navegador;
let luis: Navegador;
let anaHttp: Http;
let luisHttp: Http;

beforeEach(async () => {
  db = await dbDePrueba();
  app = appDePrueba(db, { corsOrigins: ['http://localhost:5173'] });
  anaId = await crearUsuario(db, 'ana@example.com');
  luisId = await crearUsuario(db, 'luis@example.com');
  ana = navegador(db, anaId);
  luis = navegador(db, luisId);
  anaHttp = clienteAutenticado(app, anaId);
  luisHttp = clienteAutenticado(app, luisId);
});

type Parser = Parameters<ReturnType<Http['get']>['parse']>[0];
const binario: Parser = (res, cb) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

const radicados = (res: Respuesta) => (res.body.items as { radicado: string }[]).map((p) => p.radicado);

describe('CORS', () => {
  it('permite el origen configurado, incluido el preflight con Authorization', async () => {
    const res = await request(app)
      .options('/procesos/exportar')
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

describe('paginación', () => {
  it('aplica un límite por defecto y pagina con limit y offset', async () => {
    for (let i = 0; i < 60; i++) {
      await db.query("INSERT INTO procesos (tipo, radicado) VALUES ('civil', $1)", [`R${String(i).padStart(3, '0')}`]);
    }
    const porDefecto = await ana.rpc<{ total: number; items: unknown[] }>('buscar_procesos', { p_tipo: 'civil' });
    expect(porDefecto.total).toBe(60);
    expect(porDefecto.items).toHaveLength(50);

    const pag = await ana.listar('civil', {}, 10, 55);
    expect(pag.body.items).toHaveLength(5);
    expect(pag.body.total).toBe(60);
    expect((await ana.listar('civil', {}, 10, 500)).body).toEqual({ total: 60, items: [] });
  });

  it('400 con límites fuera de rango (máximo 200 por consulta)', async () => {
    expect((await ana.listar('civil', {}, 0)).status).toBe(400);
    expect((await ana.listar('civil', {}, 201)).status).toBe(400);
    expect((await ana.listar('civil', {}, null)).status).toBe(400);
    expect((await ana.listar('civil', {}, 10, -1)).status).toBe(400);
  });
});

describe('búsqueda y filtros', () => {
  beforeEach(async () => {
    await ana.crear('civil', {
      radicado: '2587-0001',
      estado: 'Tránsito',
      jurisdiccion: 'Civil',
      partes: [{ rol: 'demandante', nombre: 'Bancolombia SA', identificacion: '8909039388' }],
    });
    await ana.crear('civil', { radicado: '2587-0002', estado: 'TRÁNSITO ', jurisdiccion: 'Civil' });
    await luis.crear('civil', {
      radicado: '9999-0003',
      jurisdiccion: 'Civil',
      partes: [{ rol: 'demandado', nombre: 'María Pérez', identificacion: '123' }],
    });
    await luis.crear('civil', { radicado: '9999-0004', estado: 'Despacho' });
  });

  it('busca por radicado, nombre e identificación de las partes (sin distinguir mayúsculas)', async () => {
    expect(radicados(await ana.listar('civil', { q: '2587-0002' }))).toEqual(['2587-0002']);
    expect(radicados(await ana.listar('civil', { q: 'bancolombia' }))).toEqual(['2587-0001']);
    expect(radicados(await ana.listar('civil', { q: '8909039388' }))).toEqual(['2587-0001']);
    expect(radicados(await ana.listar('civil', { q: 'MARÍA' }))).toEqual(['9999-0003']);
    expect(radicados(await ana.listar('civil', { q: 'nada' }))).toEqual([]);
  });

  it('filtra por estado respetando tildes y mayúsculas, y por "Sin estado"', async () => {
    expect(radicados(await ana.listar('civil', { estado: 'tránsito' }))).toEqual(['2587-0001', '2587-0002']);
    expect(radicados(await ana.listar('civil', { estado: 'TRÁNSITO' }))).toEqual(['2587-0001', '2587-0002']);
    expect(radicados(await ana.listar('civil', { estado: 'Sin estado' }))).toEqual(['9999-0003']);
  });

  it('filtra por jurisdicción, por propietario y combina filtros; total refleja el filtro', async () => {
    const res = await ana.listar('civil', { jurisdiccion: 'civil', mios: true, estado: 'tránsito' });
    expect(res.body.total).toBe(2);
    expect(radicados(await luis.listar('civil', { mios: true }))).toEqual(['9999-0003', '9999-0004']);
    expect((await ana.listar('civil', { q: '2587' }, 1)).body).toMatchObject({ total: 2 });
  });

  it('400 con mios inválido', async () => {
    expect((await ana.listar('civil', { mios: 'quiza' })).status).toBe(400);
  });
});

describe('GET /procesos/exportar', () => {
  const datos = async () => {
    await ana.crear('civil', {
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
    await ana.crear('penal', {
      radicado: 'P 1',
      estado: 'Secretaria',
      detalle: { delito: 'Fraude', audiencia_pendiente: 'PROGRAMADA' },
      partes: [{ rol: 'apoderado_victima', nombre: 'Abogado', tarjeta_profesional: 'TP-9' }],
    });
    await luis.crear('tutela', { radicado: 'T 1', partes: [{ rol: 'accionante', nombre: 'Rosa' }] });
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
    const res = await anaHttp.get('/procesos/exportar').buffer(true).parse(binario);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/spreadsheetml/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="procesos-todos\.xlsx"/);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['CIVIL', 'GARANTIAS Y CONOCIMIENTO', 'TUTELAS']);

    // Round-trip: importar en una base nueva produce los mismos datos.
    const db2 = await openPglite();
    const otroId = await crearUsuario(db2, 'ana@example.com');
    const imp = await clienteAutenticado(appDePrueba(db2), otroId)
      .post('/procesos/importar')
      .attach('archivo', res.body as Buffer, 'x.xlsx');
    expect(imp.body).toMatchObject({ creados: 3, errores: [] });

    const otro = navegador(db2, otroId);
    for (const tipo of ['civil', 'penal', 'tutela']) {
      const a = (await ana.listar(tipo)).body.items.map(sinMeta);
      const b = (await otro.listar(tipo)).body.items.map(sinMeta);
      expect(b, tipo).toEqual(a);
    }
    await db2.close();
  });

  it('exporta todos los procesos aunque superen el máximo de una consulta', async () => {
    await db.query(
      "INSERT INTO procesos (tipo, radicado) SELECT 'civil', 'R' || lpad(i::text, 3, '0') FROM generate_series(1, 450) i",
    );
    const res = await anaHttp.get('/procesos/exportar?tipo=civil').buffer(true).parse(binario);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    expect(wb.worksheets[0]!.rowCount).toBe(451); // cabecera + 450
  });

  it('respeta ?tipo= y los filtros, y rechaza tipos inválidos', async () => {
    await datos();
    const res = await anaHttp.get('/procesos/exportar?tipo=civil&mios=true').buffer(true).parse(binario);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['CIVIL']);
    expect(wb.worksheets[0]!.rowCount).toBe(2); // cabecera + 1 proceso

    expect((await anaHttp.get('/procesos/exportar?tipo=otro')).status).toBe(400);
    expect((await anaHttp.get('/procesos/exportar?mios=quiza')).status).toBe(400);
  });
});

describe('resumen para tablero y catálogos', () => {
  it('agrupa por tipo, estado y jurisdicción, y marca los propios', async () => {
    await ana.crear('civil', { radicado: 'C 1', estado: 'Despacho', jurisdiccion: 'Civil' });
    await ana.crear('civil', { radicado: 'C 2', estado: ' DESPACHO ' });
    await luis.crear('penal', { radicado: 'P 1', estado: 'Secretaria', jurisdiccion: 'Penal' });

    const filas = await ana.rpc<{ tipo: string; estado: string | null; propio: boolean; total: number }[]>('resumen_procesos');
    expect(filas).toHaveLength(3);
    expect(filas).toEqual(expect.arrayContaining([
      { tipo: 'civil', estado: 'DESPACHO', jurisdiccion: null, propio: true, total: 1 },
      { tipo: 'civil', estado: 'Despacho', jurisdiccion: 'Civil', propio: true, total: 1 },
      { tipo: 'penal', estado: 'Secretaria', jurisdiccion: 'Penal', propio: false, total: 1 },
    ]));
  });
});

describe('resumen y gráfico con los filtros del tablero', () => {
  beforeEach(async () => {
    await ana.crear('civil', { radicado: '2587540890012005 00025', estado: 'Despacho', partes: [{ rol: 'demandante', nombre: 'Bancolombia SA' }] });
    await ana.crear('civil', { radicado: '2587540890012019 00001', estado: 'Secretaria', partes: [{ rol: 'demandante', nombre: 'Banco Popular' }] });
    await luis.crear('penal', { radicado: '2587540890012019 00083', estado: 'Despacho' });
    await luis.crear('tutela', { radicado: '2587540890012020 00002', estado: 'Despacho' });
  });
  const total = (filas: { total: number }[]) => filas.reduce((a, f) => a + f.total, 0);

  it('sin argumentos cuenta todo (catálogos), con tipos y filtros solo lo filtrado', async () => {
    expect(total(await ana.rpc('resumen_procesos'))).toBe(4);
    expect(total(await ana.rpc('resumen_procesos', { p_tipos: ['civil', 'penal'] }))).toBe(3);
    expect(total(await ana.rpc('resumen_procesos', { p_filtros: { estado: 'despacho' } }))).toBe(3);
    expect(total(await ana.rpc('resumen_procesos', { p_tipos: ['civil'], p_filtros: { nombre: 'bancolombia' } }))).toBe(1);
    expect(total(await ana.rpc('resumen_procesos', { p_filtros: { mios: 'true' } }))).toBe(2);
    expect(total(await ana.rpc('resumen_procesos', { p_tipos: [] }))).toBe(0);
  });

  it('el gráfico por año aplica los mismos filtros que el listado', async () => {
    expect(await ana.rpc('procesos_por_anio', { p_filtros: { estado: 'Despacho' } })).toEqual([
      { anio: 2005, total: 1 },
      { anio: 2019, total: 1 },
      { anio: 2020, total: 1 },
    ]);
    expect(await ana.rpc('procesos_por_anio', { p_tipos: ['civil'], p_filtros: { radicado: '2019' } })).toEqual([
      { anio: 2019, total: 1 },
    ]);
    // Coincide con el total del listado para los mismos filtros.
    const lista = await ana.listar('civil', { radicado: '2019' });
    expect(lista.body.total).toBe(1);
  });

  it('400 con mios inválido, igual que la búsqueda', async () => {
    await expect(ana.rpc('resumen_procesos', { p_filtros: { mios: 'quizá' } })).rejects.toMatchObject({ status: 400 });
  });
});

describe('procesos por año de radicación', () => {
  it('toma el año del radicado y omite los que tienen otro formato', async () => {
    await ana.crear('civil', { radicado: '2587540890012005 00025' });
    await ana.crear('civil', { radicado: '258754089001200500030' });
    await ana.crear('penal', { radicado: '2587540890012019 0008301' });
    await ana.crear('tutela', { radicado: 'T-1' });
    expect(await ana.rpc('procesos_por_anio')).toEqual([
      { anio: 2005, total: 2 },
      { anio: 2019, total: 1 },
    ]);
    // Como las demás lecturas, respeta RLS: una cuenta pendiente no ve nada.
    const p = navegador(db, await crearUsuario(db, 'p@example.com', { estado: 'pendiente' }));
    expect(await p.rpc('procesos_por_anio')).toEqual([]);
  });
});

describe('propiedad al modificar', () => {
  const fila = (radicado: string, estado: string): Proceso =>
    ({
      id: 0,
      user_id: null,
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

  it('un funcionario modifica y elimina procesos de otro; el responsable no cambia', async () => {
    await ana.crear('civil', { radicado: 'M 1', estado: 'Secretaria' });
    const mod = await luis.actualizar('civil', 'M 1', { estado: 'Despacho' });
    expect(mod.status).toBe(200);
    expect(mod.body).toMatchObject({ estado: 'Despacho', user_id: anaId });
    expect((await luis.eliminar('civil', 'M 1')).status).toBe(204);
  });

  it('importación upsert de un funcionario actualiza también procesos ajenos sin cambiar su responsable', async () => {
    await ana.crear('civil', { radicado: 'M 1', estado: 'Secretaria' });
    const xlsx = await generarExcel({ civil: [fila('NUEVO', 'X'), fila('M 1', 'Despacho')] });

    const res = await luisHttp.post('/procesos/importar').attach('archivo', xlsx, 'x.xlsx');
    expect(res.status).toBe(200);
    expect((await ana.obtener('civil', 'M 1')).body).toMatchObject({ estado: 'Despacho', user_id: anaId });
    expect((await ana.obtener('civil', 'NUEVO')).body.user_id).toBe(luisId);
  });

  it('los procesos sin propietario los puede modificar cualquier funcionario; el responsable no cambia', async () => {
    await db.query("INSERT INTO procesos (tipo, radicado, estado) VALUES ('civil', 'VIEJO', 'Despacho')");
    await db.query("INSERT INTO procesos (tipo, radicado) VALUES ('civil', 'VIEJO2')");

    const mod = await luis.actualizar('civil', 'VIEJO', { estado: 'Secretaria' });
    expect(mod.status).toBe(200);
    expect(mod.body.user_id).toBe(luisId);
    // ya es de Luis, pero Ana también es funcionaria
    expect((await ana.actualizar('civil', 'VIEJO', {})).status).toBe(200);
    expect((await ana.obtener('civil', 'VIEJO')).body.user_id).toBe(luisId);

    expect((await ana.eliminar('civil', 'VIEJO2')).status).toBe(204);
  });
});

describe('filtros por campo: radicado, nombre, identificación y clasificación', () => {
  beforeEach(async () => {
    await ana.crear('civil', {
      radicado: '2587540890012005 00025',
      clasificacion: 'Ejecutivo',
      partes: [
        { rol: 'demandante', nombre: 'Bancolombia SA', identificacion: '8909039388' },
        { rol: 'demandado', nombre: 'Angela María Bohórquez', identificacion: '21114102' },
      ],
    });
    await ana.crear('civil', { radicado: '2587540890012007 00203', clasificacion: 'Verbal' });
    await ana.crear('civil', { radicado: '2587540890012008 00017' });
  });

  it('radicado: ignora los espacios y devuelve coincidencias parciales', async () => {
    expect(radicados(await ana.listar('civil', { radicado: '2587540890012005 00025' }))).toEqual(['2587540890012005 00025']);
    expect(radicados(await ana.listar('civil', { radicado: '258754089001200500025' }))).toEqual(['2587540890012005 00025']);
    expect(radicados(await ana.listar('civil', { radicado: '00203' }))).toEqual(['2587540890012007 00203']);
  });

  it('nombre: busca en las partes sin distinguir mayúsculas ni tildes de capitalización', async () => {
    expect(radicados(await ana.listar('civil', { nombre: 'BOHÓRQUEZ' }))).toEqual(['2587540890012005 00025']);
    expect(radicados(await ana.listar('civil', { nombre: 'nadie' }))).toEqual([]);
  });

  it('identificación: ignora puntos y espacios', async () => {
    expect(radicados(await ana.listar('civil', { identificacion: '8.909.039.388' }))).toEqual(['2587540890012005 00025']);
    expect(radicados(await ana.listar('civil', { identificacion: '211 14102' }))).toEqual(['2587540890012005 00025']);
  });

  it('clasificación: coincidencia exacta y "Sin clasificación"', async () => {
    expect(radicados(await ana.listar('civil', { clasificacion: 'verbal' }))).toEqual(['2587540890012007 00203']);
    expect(radicados(await ana.listar('civil', { clasificacion: 'Sin clasificación' }))).toEqual(['2587540890012008 00017']);
  });

  it('subclasificación: coincidencia exacta, "Sin subclasificación", combinable con clasificación, y su catálogo', async () => {
    await ana.crear('civil', { radicado: 'S 1', clasificacion: 'Ejecutivo', subclasificacion: 'Singular' });
    await ana.crear('civil', { radicado: 'S 2', clasificacion: 'Verbal', subclasificacion: 'Singular' });
    await ana.crear('civil', { radicado: 'S 3', clasificacion: 'Ejecutivo', subclasificacion: 'Hipotecario' });
    expect(radicados(await ana.listar('civil', { subclasificacion: 'singular' }))).toEqual(['S 1', 'S 2']);
    expect(radicados(await ana.listar('civil', { subclasificacion: 'Singular', clasificacion: 'Verbal' }))).toEqual(['S 2']);
    expect(radicados(await ana.listar('civil', { subclasificacion: 'Sin subclasificación' }))).toEqual([
      '2587540890012005 00025',
      '2587540890012007 00203',
      '2587540890012008 00017',
    ]);
    const filas = await ana.rpc<{ valor: string | null; total: number }[]>('subclasificaciones_procesos');
    expect(filas.filter((f) => f.valor !== null).sort((a, b) => a.valor!.localeCompare(b.valor!))).toEqual([
      { valor: 'Hipotecario', total: 1 },
      { valor: 'Singular', total: 2 },
    ]);
  });

  it('combinaciones: jurisdicción, clasificación y subclasificación que existen juntas', async () => {
    await ana.crear('civil', { radicado: 'K 1', jurisdiccion: 'Civil', clasificacion: 'Ejecutivo', subclasificacion: 'Singular' });
    await ana.crear('civil', { radicado: 'K 2', jurisdiccion: 'Civil', clasificacion: 'Verbal', subclasificacion: 'Pertenencia' });
    const filas = await ana.rpc<{ jurisdiccion: string | null; clasificacion: string | null; subclasificacion: string | null }[]>('combinaciones_procesos');
    expect(filas).toEqual(expect.arrayContaining([
      expect.objectContaining({ jurisdiccion: 'Civil', clasificacion: 'Ejecutivo', subclasificacion: 'Singular' }),
      expect.objectContaining({ jurisdiccion: 'Civil', clasificacion: 'Verbal', subclasificacion: 'Pertenencia' }),
    ]));
    expect(filas.some((f) => f.clasificacion === 'Ejecutivo' && f.subclasificacion === 'Pertenencia')).toBe(false);
  });

  it('auto de seguir adelante: filtra solo civiles, "Sin dato" y su catálogo', async () => {
    await ana.crear('civil', { radicado: 'D 1', detalle: { auto_seguir_adelante: 'SI' } });
    await ana.crear('civil', { radicado: 'D 2', detalle: { auto_seguir_adelante: 'NO' } });
    await ana.crear('penal', { radicado: 'D 3', detalle: { delito: 'Hurto' } });
    expect(radicados(await ana.listar('civil', { auto_seguir_adelante: 'si' }))).toEqual(['D 1']);
    expect(radicados(await ana.listar('civil', { auto_seguir_adelante: 'Sin dato' }))).toEqual([
      '2587540890012005 00025',
      '2587540890012007 00203',
      '2587540890012008 00017',
    ]);
    // Los demás tipos no tienen este campo: con el filtro activo no coinciden.
    expect((await ana.listar('penal', { auto_seguir_adelante: 'SI' })).body.total).toBe(0);
    const filas = await ana.rpc<{ valor: string | null; total: number }[]>('autos_seguir_adelante_procesos');
    expect(filas.filter((f) => f.valor !== null).sort((a, b) => a.valor!.localeCompare(b.valor!))).toEqual([
      { valor: 'NO', total: 1 },
      { valor: 'SI', total: 1 },
    ]);
  });

  it('las clasificaciones existentes se agrupan con su total', async () => {
    const filas = await ana.rpc<{ valor: string | null; total: number }[]>('clasificaciones_procesos');
    expect(filas.sort((a, b) => String(a.valor).localeCompare(String(b.valor)))).toEqual([
      { valor: 'Ejecutivo', total: 1 },
      { valor: null, total: 1 },
      { valor: 'Verbal', total: 1 },
    ]);
  });
});

describe('errores de carga de archivos', () => {
  it('413 con un mensaje claro cuando el Excel supera 20 MB', async () => {
    const res = await anaHttp.post('/procesos/importar').attach('archivo', Buffer.alloc(21 * 1024 * 1024), 'enorme.xlsx');
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ error: 'El archivo supera el máximo de 20 MB' });
  });

  it('400 cuando el campo del archivo no es "archivo"', async () => {
    const res = await anaHttp.post('/procesos/importar').attach('otro', Buffer.from('x'), 'x.xlsx');
    expect(res.status).toBe(400);
  });
});
