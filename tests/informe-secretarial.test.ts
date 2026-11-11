import { beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { openDb, type Db } from '../src/db/connection.js';
import { fechaLarga } from '../src/modules/procesos/informe.js';
import { clienteAutenticado, registrarUsuario } from './helpers.js';

let app: Express;
let db: Db;
let ana: ReturnType<typeof clienteAutenticado>;

beforeEach(async () => {
  db = openDb(':memory:');
  app = createApp({ db });
  ana = clienteAutenticado(app, await registrarUsuario(app, db, 'ana@example.com'));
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

const partes = (...p: [string, string][]) => p.map(([rol, nombre], i) => ({ rol, orden: i + 1, nombre }));

describe('GET /procesos/:tipo/:radicado/informe-secretarial', () => {
  it('genera un .docx con radicado, fecha y partes del proceso civil', async () => {
    await ana
      .post('/procesos/civil')
      .send({
        radicado: '2587540890012025 00193',
        subclasificacion: 'Ejecutivo singular',
        partes: partes(['demandante', 'Davivienda S.A.'], ['demandado', 'Pedro & Cía <Botero>']),
      })
      .expect(201);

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
    await ana
      .post('/procesos/tutela')
      .send({ radicado: 'T-1', partes: partes(['accionante', 'Ana'], ['accionante', 'Luis'], ['accionado', 'EPS Sana']) })
      .expect(201);
    await ana
      .post('/procesos/penal')
      .send({ radicado: 'P-1', detalle: { delito: 'Hurto' }, partes: partes(['victima', 'Marta'], ['procesado', 'Juan']) })
      .expect(201);

    const tutela = await ana.get('/procesos/tutela/T-1/informe-secretarial').buffer().parse(binario).expect(200);
    expect(await textoDocx(tutela.body as Buffer)).toContain(
      'una acción de tutela en la que figura como accionantes Ana y Luis y como accionado EPS Sana.',
    );
    const penal = await ana.get('/procesos/penal/P-1/informe-secretarial').buffer().parse(binario).expect(200);
    expect(await textoDocx(penal.body as Buffer)).toContain(
      'un proceso penal por el delito de hurto en el que figura como víctima Marta y como procesado Juan.',
    );
  });

  it('responde 404 si el proceso no existe y 401 sin token', async () => {
    await ana.get('/procesos/civil/NOPE/informe-secretarial').expect(404);
    await request(app).get('/procesos/civil/NOPE/informe-secretarial').expect(401);
  });
});

describe('POST /procesos/civil/:radicado/oficio', () => {
  const crearCivil = () =>
    ana
      .post('/procesos/civil')
      .send({
        radicado: '2587540890012008 00164',
        subclasificacion: 'Ejecutivo',
        partes: [
          { rol: 'demandante', orden: 1, nombre: 'Efrain Herrera Herrera', tipo_identificacion: 'Cedula', identificacion: '19.356.041' },
          { rol: 'demandado', orden: 1, nombre: 'Edgar Yahir Bedoya Quimbayo', tipo_identificacion: 'CEDULA', identificacion: '93.135.638' },
          { rol: 'demandado', orden: 2, nombre: 'Inversiones S&A', tipo_identificacion: 'NIT', identificacion: '900.1-2' },
        ],
      })
      .expect(201);

  it('genera el oficio con asunto, contenido en varios párrafos y datos del proceso', async () => {
    await crearCivil();
    const res = await ana
      .post('/procesos/civil/2587540890012008%2000164/oficio')
      .send({
        numero: '0019',
        asunto: 'Comunica terminación proceso por pago total',
        contenido: 'Primer párrafo con <símbolos> & más.\n\nSegundo párrafo.',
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
    expect(texto).not.toContain('{{');
  });

  it('exige asunto y contenido (400) y existencia del proceso (404)', async () => {
    await crearCivil();
    const url = '/procesos/civil/2587540890012008%2000164/oficio';
    await ana.post(url).send({ contenido: 'x' }).expect(400);
    await ana.post(url).send({ asunto: 'x', contenido: '   ' }).expect(400);
    await ana.post(url).send({ asunto: 'x'.repeat(301), contenido: 'x' }).expect(400);
    await ana.post('/procesos/civil/NOPE/oficio').send({ asunto: 'a', contenido: 'b' }).expect(404);
    await request(app).post(url).send({ asunto: 'a', contenido: 'b' }).expect(401);
  });
});
