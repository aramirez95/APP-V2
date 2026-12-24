import { beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import request from 'supertest';
import type { Express } from 'express';
import type { Db } from '../src/db/connection.js';
import { fechaLarga } from '../src/modules/procesos/informe.js';
import { appDePrueba, clienteAutenticado, crearUsuario, dbDePrueba, navegador, type Navegador } from './helpers.js';

let app: Express;
let db: Db;
/** Peticiones a la API Express con la sesión de Ana. */
let ana: ReturnType<typeof clienteAutenticado>;
/** Lo que Ana hace desde el navegador (crear procesos). */
let nav: Navegador;

beforeEach(async () => {
  db = await dbDePrueba();
  app = appDePrueba(db);
  const id = await crearUsuario(db, 'ana@example.com');
  ana = clienteAutenticado(app, id);
  nav = navegador(db, id);
});

type Parser = Parameters<ReturnType<ReturnType<typeof clienteAutenticado>['get']>['parse']>[0];
const binario: Parser = (res, cb) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

async function textoDocx(buffer: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  return (await zip.file('word/document.xml')!.async('string')).replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Espera a que el navegador cree el proceso y comprueba que fue un 201. */
async function creado(r: Promise<{ status: number; body: unknown }>) {
  const res = await r;
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res;
}

const partes = (...p: [string, string][]) => p.map(([rol, nombre], i) => ({ rol, orden: i + 1, nombre }));

describe('GET /procesos/:tipo/:radicado/informe-secretarial', () => {
  it('genera un .docx con radicado, fecha y partes del proceso civil', async () => {
    await creado(nav.crear('civil', {
        radicado: '2587540890012025 00193',
        subclasificacion: 'Ejecutivo singular',
        partes: partes(['demandante', 'Davivienda S.A.'], ['demandado', 'Pedro & Cía <Botero>']),
      }));

    const res = await ana
      .get('/procesos/civil/2587540890012025%2000193/informe-secretarial')
      .buffer()
      .parse(binario)
      .expect(200);
    expect(res.headers['content-type']).toContain('wordprocessingml.document');
    expect(res.headers['content-disposition']).toContain('informe-secretarial-2587540890012025_00193.docx');

    const texto = await textoDocx(res.body as Buffer);
    expect(texto).toContain('Radicado No: 2587540890012025 00193');
    expect(texto).toContain(fechaLarga(new Date()));
    expect(texto).toContain('un proceso ejecutivo singular en el que figura como demandante Davivienda S.A. y como demandado Pedro & Cía <Botero>.');
    expect(texto).toContain('Informe secretarial:');
    expect(texto).not.toContain('{{');
  });

  it('redacta el cuerpo según el tipo (tutela y penal) y pluraliza las partes', async () => {
    await creado(nav.crear('tutela', { radicado: 'T-1', partes: partes(['accionante', 'Ana'], ['accionante', 'Luis'], ['accionado', 'EPS Sana']) }));
    await creado(nav.crear('penal', { radicado: 'P-1', detalle: { delito: 'Hurto' }, partes: partes(['victima', 'Marta'], ['procesado', 'Juan']) }));

    const tutela = await ana.get('/procesos/tutela/T-1/informe-secretarial').buffer().parse(binario).expect(200);
    expect(await textoDocx(tutela.body as Buffer)).toContain(
      'una acción de tutela en la que figura como accionantes Ana y Luis y como accionado EPS Sana.',
    );
    const penal = await ana.get('/procesos/penal/P-1/informe-secretarial').buffer().parse(binario).expect(200);
    expect(await textoDocx(penal.body as Buffer)).toContain(
      'un proceso penal por el delito de hurto en el que figura como víctima Marta y como procesado Juan.',
    );
  });

  it('POST genera el informe con el texto editado; sin cuerpo usa el propuesto; lo vacío o excesivo es 400', async () => {
    await creado(nav.crear('civil', { radicado: 'E-1', partes: partes(['demandante', 'Ana'], ['demandado', 'Luis']) }));
    const url = '/procesos/civil/E-1/informe-secretarial';
    const editado = await ana.post(url).send({ cuerpo: 'Texto editado & <ok>.\nOtra línea.' }).buffer().parse(binario).expect(200);
    const texto = await textoDocx(editado.body as Buffer);
    expect(texto).toContain('Texto editado & <ok>.Otra línea.');
    expect(texto).not.toContain('En la fecha ingresa al Despacho');
    const propuesto = await ana.post(url).send({}).buffer().parse(binario).expect(200);
    expect(await textoDocx(propuesto.body as Buffer)).toContain('En la fecha ingresa al Despacho');
    await ana.post(url).send({ cuerpo: '   ' }).expect(400);
    await ana.post(url).send({ cuerpo: 'x'.repeat(5_001) }).expect(400);
    await ana.post(url).send({ cuerpo: 5 }).expect(400);
    await request(app).post(url).send({ cuerpo: 'a' }).expect(401);
  });

  it('responde 404 si el proceso no existe y 401 sin token', async () => {
    await ana.get('/procesos/civil/NOPE/informe-secretarial').expect(404);
    await request(app).get('/procesos/civil/NOPE/informe-secretarial').expect(401);
  });
});

describe('POST /procesos/civil/:radicado/oficio', () => {
  const crearCivil = () =>
    creado(nav.crear('civil', {
        radicado: '2587540890012008 00164',
        subclasificacion: 'Ejecutivo',
        partes: [
          { rol: 'demandante', orden: 1, nombre: 'Efrain Herrera Herrera', tipo_identificacion: 'Cedula', identificacion: '19.356.041' },
          { rol: 'demandado', orden: 1, nombre: 'Edgar Yahir Bedoya Quimbayo', tipo_identificacion: 'CEDULA', identificacion: '93.135.638' },
          { rol: 'demandado', orden: 2, nombre: 'Inversiones S&A', tipo_identificacion: 'NIT', identificacion: '900.1-2' },
        ],
      }));

  it('genera el oficio con asunto, contenido en varios párrafos y datos del proceso', async () => {
    await crearCivil();
    const res = await ana
      .post('/procesos/civil/2587540890012008%2000164/oficio')
      .send({
        numero: '0019',
        asunto: 'Comunica terminación proceso por pago total',
        contenido: 'Primer párrafo con <símbolos> & más.\n\nSegundo párrafo.',
        cargo: 'Gerente',
        entidad: 'Policía Nacional de Colombia',
        dependencia: 'Sección Automotores',
        correo: 'decun.sijin-aut@policia.gov.co',
        ciudad: 'Bogotá D.C.',
      })
      .buffer()
      .parse(binario)
      .expect(200);
    expect(res.headers['content-disposition']).toContain('oficio-0019-2587540890012008_00164.docx');
    const texto = await textoDocx(res.body as Buffer);
    expect(texto).toContain(fechaLarga(new Date()));
    expect(texto).toContain('2587540890012008 00164');
    expect(texto).toContain('Ejecutivo');
    expect(texto).toContain('Efrain Herrera HerreraC.C. 19.356.041');
    expect(texto).toContain('Edgar Yahir Bedoya QuimbayoC.C. 93.135.638Inversiones S&ANIT 900.1-2');
    expect(texto).toContain('Comunica terminación proceso por pago total');
    expect(texto).toContain('Primer párrafo con <símbolos> & más.');
    expect(texto).toContain('Segundo párrafo.');
    expect(texto).toMatch(/OFICIO No\. 0019/);
    expect(texto).toContain('Señor (a) Gerente:Policía Nacional de ColombiaSección AutomotoresCorreo: decun.sijin-aut@policia.gov.coBogotá D.C.');
    expect(texto).not.toContain('{{');
  });

  it('exige asunto y contenido (400) y existencia del proceso (404)', async () => {
    await crearCivil();
    const url = '/procesos/civil/2587540890012008%2000164/oficio';
    const dest = { cargo: 'Gerente', entidad: 'PN', ciudad: 'Bogotá' };
    await ana.post(url).send({ ...dest, contenido: 'x' }).expect(400);
    await ana.post(url).send({ ...dest, asunto: 'x', contenido: '   ' }).expect(400);
    await ana.post(url).send({ ...dest, asunto: 'x'.repeat(301), contenido: 'x' }).expect(400);
    await ana.post(url).send({ asunto: 'x', contenido: 'x', entidad: 'PN', ciudad: 'B' }).expect(400); // falta el cargo
    await ana.post(url).send({ ...dest, asunto: 'x', contenido: 'x', correo: 'no-es-correo' }).expect(400);
    await ana.post('/procesos/civil/NOPE/oficio').send({ ...dest, asunto: 'a', contenido: 'b' }).expect(404);
    await request(app).post(url).send({ ...dest, asunto: 'a', contenido: 'b' }).expect(401);
  });
});
