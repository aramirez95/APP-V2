// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { validarCuerpoInforme, validarOficio, validarOficioBancos, validarPertenencia, validarSentencia } from '../src/api/documentos';
import { generarExcel, leerExcel } from '../src/lib/documentos/excel';
import { fechaLarga, generarInformeSecretarial } from '../src/lib/documentos/informe';
import { generarOficioCivil } from '../src/lib/documentos/oficio';
import { generarOficiosPertenencia } from '../src/lib/documentos/pertenencia';
import { generarOficioBancos } from '../src/lib/documentos/oficio-bancos';
import { esEjecutivoSingular, pesos, radicadoEjecutivo } from '../src/lib/documentos/texto-bancos';
import { generarRegistroSentencia } from '../src/lib/documentos/sentencia';
import { ACTA_SENTENCIA, OFICIOS_SENTENCIA, fechaCorrida, horaCorrida, radicadoSentencia, type DatosSentencia } from '../src/lib/documentos/texto-sentencia';
import {
  OFICIOS_PERTENENCIA,
  esPertenencia,
  fechasAuto,
  numeroEnLetras,
  radicadoOficio,
} from '../src/lib/documentos/texto-pertenencia';
import type { Parte, Proceso } from '../src/lib/documentos/modelo';

// Excel y Word se generan en el navegador (src/lib/documentos). Estas pruebas cubren la misma lógica que antes
// cubría la API Express (tests/procesos.test.ts y tests/informe-secretarial.test.ts de la raíz).

const plantilla = (n: string) => new Uint8Array(readFileSync(new URL(`../public/plantillas/${n}`, import.meta.url)));
const INFORME = plantilla('informe-secretarial.docx');
const OFICIO = plantilla('oficio-civil.docx');

const parte = (rol: string, orden: number, nombre: string, extra: Partial<Parte> = {}): Parte => ({
  rol,
  orden,
  tipo_identificacion: null,
  identificacion: null,
  tarjeta_profesional: null,
  nombre,
  telefono: null,
  email: null,
  ...extra,
});

const proceso = (extra: Partial<Proceso> & Pick<Proceso, 'tipo' | 'radicado'>): Proceso => ({
  id: 1,
  estado: 'Despacho',
  jurisdiccion: 'Civil',
  clasificacion: 'Ejecutivo',
  subclasificacion: null,
  observaciones: null,
  user_id: null,
  detalle: {},
  partes: [],
  created_at: '',
  updated_at: '',
  ...extra,
});

async function textoDocx(bytes: Uint8Array): Promise<string> {
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string');
  return xml.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

describe('plantillas', () => {
  it('las del navegador son idénticas a las de la API (mientras se conserve para el rollback)', () => {
    for (const n of ['informe-secretarial.docx', 'oficio-civil.docx']) {
      const api = readFileSync(new URL(`../../templates/${n}`, import.meta.url));
      expect(Buffer.from(plantilla(n)).equals(api), n).toBe(true);
    }
  });
});

describe('informe secretarial', () => {
  const hoy = new Date('2026-12-04T12:00:00');

  it('rellena radicado, fecha y partes del proceso civil (con escape de caracteres especiales)', async () => {
    const p = proceso({
      tipo: 'civil',
      radicado: '2587540890012025 00193',
      subclasificacion: 'Ejecutivo singular',
      partes: [parte('demandante', 1, 'Davivienda S.A.'), parte('demandado', 1, 'Pedro & Cía <Botero>')],
    });
    const texto = await textoDocx(await generarInformeSecretarial(p, INFORME, hoy));
    expect(texto).toContain('Radicado No: 2587540890012025 00193');
    expect(texto).toContain('4 de diciembre de 2026');
    expect(texto).toContain(fechaLarga(hoy));
    expect(texto).toContain(
      'un proceso ejecutivo singular en el que figura como demandante Davivienda S.A. y como demandado Pedro & Cía <Botero>.',
    );
    expect(texto).toContain('Informe secretarial:');
    expect(texto).not.toContain('{{');
  });

  it('usa el texto editado en lugar del propuesto, con escape y saltos de línea', async () => {
    const p = proceso({ tipo: 'civil', radicado: 'X 1', partes: [parte('demandante', 1, 'Ana'), parte('demandado', 1, 'Luis')] });
    const texto = await textoDocx(
      await generarInformeSecretarial(p, INFORME, hoy, 'Texto editado & <revisado>.\nSegunda línea.'),
    );
    expect(texto).toContain('Texto editado & <revisado>.Segunda línea.');
    expect(texto).not.toContain('En la fecha ingresa al Despacho');
    expect(texto).not.toContain('{{');
    expect(validarCuerpoInforme(undefined)).toBeUndefined();
    expect(validarCuerpoInforme('  hola  ')).toBe('hola');
    expect(() => validarCuerpoInforme('   ')).toThrow('"cuerpo" es obligatorio');
    expect(() => validarCuerpoInforme('x'.repeat(5_001))).toThrow('"cuerpo" no puede superar 5000');
  });

  it('redacta el cuerpo según el tipo (tutela y penal) y pluraliza las partes', async () => {
    const tutela = proceso({
      tipo: 'tutela',
      radicado: 'T-1',
      partes: [parte('accionante', 1, 'Ana'), parte('accionante', 2, 'Luis'), parte('accionado', 1, 'EPS Sana')],
    });
    expect(await textoDocx(await generarInformeSecretarial(tutela, INFORME))).toContain(
      'una acción de tutela en la que figura como accionantes Ana y Luis y como accionado EPS Sana.',
    );
    const penal = proceso({
      tipo: 'penal',
      radicado: 'P-1',
      detalle: { delito: 'Hurto' },
      partes: [parte('victima', 1, 'Marta'), parte('procesado', 1, 'Juan')],
    });
    expect(await textoDocx(await generarInformeSecretarial(penal, INFORME))).toContain(
      'un proceso penal por el delito de hurto en el que figura como víctima Marta y como procesado Juan.',
    );
  });

  it('rechaza una plantilla que no es un .docx', async () => {
    const p = proceso({ tipo: 'civil', radicado: 'A 1' });
    await expect(generarInformeSecretarial(p, new TextEncoder().encode('<html>no soy un docx</html>'))).rejects.toThrow();
  });
});

describe('oficio civil', () => {
  const civil = proceso({
    tipo: 'civil',
    radicado: '2587540890012008 00164',
    subclasificacion: 'Ejecutivo',
    partes: [
      parte('demandante', 1, 'Efrain Herrera Herrera', { tipo_identificacion: 'Cedula', identificacion: '19.356.041' }),
      parte('demandado', 1, 'Edgar Yahir Bedoya Quimbayo', { tipo_identificacion: 'CEDULA', identificacion: '93.135.638' }),
      parte('demandado', 2, 'Inversiones S&A', { tipo_identificacion: 'NIT', identificacion: '900.1-2' }),
    ],
  });

  it('incluye asunto, contenido en varios párrafos y datos del proceso', async () => {
    const texto = await textoDocx(
      await generarOficioCivil(
        civil,
        {
          numero: '0019',
          asunto: 'Comunica terminación proceso por pago total',
          contenido: 'Primer párrafo con <símbolos> & más.\n\nSegundo párrafo.',
          cargo: 'Gerente',
          entidad: 'Policía Nacional de Colombia',
          dependencia: 'Sección Automotores',
          correo: 'decun.sijin-aut@policia.gov.co',
          ciudad: 'Bogotá D.C.',
        },
        OFICIO,
        new Date('2026-12-04T12:00:00'),
      ),
    );
    expect(texto).toContain('4 de diciembre de 2026');
    expect(texto).toContain('2587540890012008 00164');
    expect(texto).toContain('Ejecutivo');
    expect(texto).toContain('Efrain Herrera HerreraC.C. 19.356.041');
    expect(texto).toContain('Edgar Yahir Bedoya QuimbayoC.C. 93.135.638Inversiones S&ANIT 900.1-2');
    expect(texto).toContain('Comunica terminación proceso por pago total');
    expect(texto).toContain('Primer párrafo con <símbolos> & más.');
    expect(texto).toContain('Segundo párrafo.');
    expect(texto).toMatch(/OFICIO No\. 0019/);
    expect(texto).toContain('Señor (a) Gerente:Policía Nacional de ColombiaSección AutomotoresCorreo: decun.sijin-aut@policia.gov.coBogotá D.C.');
    expect(texto).not.toContain('Ciudad-Respectiva');
    expect(texto).not.toContain('{{');
  });

  it('sin dependencia ni correo omite esas líneas del destinatario', async () => {
    const texto = await textoDocx(
      await generarOficioCivil(
        civil,
        { numero: '', asunto: 'a', contenido: 'b', cargo: 'Alcalde', entidad: 'Alcaldía de Villeta', dependencia: '', correo: '', ciudad: 'Villeta' },
        OFICIO,
      ),
    );
    expect(texto).toContain('Señor (a) Alcalde:Alcaldía de VilletaVilleta');
    expect(texto).not.toContain('Correo:');
    expect(texto).not.toContain('{{');
  });

  it('exige asunto y contenido y respeta los máximos (mismos mensajes que la API)', () => {
    const ok = { numero: ' 7 ', asunto: ' a ', contenido: ' b ', cargo: ' Gerente ', entidad: 'PN', dependencia: '', correo: '', ciudad: ' Bogotá ' };
    expect(validarOficio(ok)).toEqual({
      numero: '7', asunto: 'a', contenido: 'b', cargo: 'Gerente', entidad: 'PN', dependencia: '', correo: '', ciudad: 'Bogotá',
    });
    expect(() => validarOficio({ ...ok, cargo: '' })).toThrow('"cargo" es obligatorio');
    expect(() => validarOficio({ ...ok, entidad: ' ' })).toThrow('"entidad" es obligatorio');
    expect(() => validarOficio({ ...ok, ciudad: '' })).toThrow('"ciudad" es obligatorio');
    expect(() => validarOficio({ ...ok, correo: 'no-es-correo' })).toThrow('"correo" no es un correo válido');
    expect(validarOficio({ ...ok, correo: 'a@b.co' }).correo).toBe('a@b.co');
    expect(() => validarOficio({ ...ok, asunto: '' })).toThrow('"asunto" es obligatorio');
    expect(() => validarOficio({ ...ok, contenido: '   ' })).toThrow('"contenido" es obligatorio');
    expect(() => validarOficio({ ...ok, asunto: 'x'.repeat(301) })).toThrow('"asunto" no puede superar 300 caracteres');
    expect(() => validarOficio({ ...ok, contenido: 'x'.repeat(10_001) })).toThrow('"contenido" no puede superar 10000');
    expect(() => validarOficio({ ...ok, numero: 'x'.repeat(31) })).toThrow('"numero" no puede superar 30');
    expect(validarOficio({ ...ok, numero: '' }).numero).toBe('');
  });
});

describe('Excel', () => {
  const sin = { estado: null, jurisdiccion: null, clasificacion: null, subclasificacion: null, observaciones: null };
  const lista: Proceso[] = [
    proceso({
      id: 1,
      tipo: 'civil',
      radicado: '2587540890012005 00025',
      subclasificacion: 'Singular',
      detalle: { al_despacho: 'Sí', sin_acta_audiencia: null },
      partes: [
        parte('demandante', 1, 'Bancolombia SA', { tipo_identificacion: 'NIT', identificacion: '8909039388' }),
        parte('demandado', 2, 'Ñandú Núñez', { email: 'n@x.co', telefono: '3001234567' }),
      ],
    }),
    proceso({ id: 2, tipo: 'penal', radicado: 'P 1', detalle: { delito: 'Hurto' }, partes: [parte('victima', 1, 'Ana')] }),
    proceso({ id: 3, tipo: 'tutela', radicado: 'T 1', ...sin, partes: [parte('accionante', 1, 'Luis')] }),
  ];
  const porTipo = (l: Proceso[]) => ({
    civil: l.filter((p) => p.tipo === 'civil'),
    penal: l.filter((p) => p.tipo === 'penal'),
    tutela: l.filter((p) => p.tipo === 'tutela'),
  });

  it('lo exportado se puede volver a importar sin pérdida', async () => {
    const bytes = await generarExcel(porTipo(lista));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ExcelJS.Buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['CIVIL', 'GARANTIAS Y CONOCIMIENTO', 'TUTELAS']);

    const leido = await leerExcel(bytes);
    expect(leido.errores).toEqual([]);
    expect(leido.tiposPresentes).toEqual(['civil', 'penal', 'tutela']);
    const civil = leido.procesos.find((p) => p.tipo === 'civil')!;
    expect(civil).toMatchObject({ radicado: '2587540890012005 00025', subclasificacion: 'Singular' });
    expect(civil.detalle.al_despacho).toBe('Sí');
    expect(civil.partes.map((p) => [p.rol, p.orden, p.nombre])).toEqual([
      ['demandante', 1, 'Bancolombia SA'],
      ['demandado', 2, 'Ñandú Núñez'],
    ]);
    expect(civil.partes[1]).toMatchObject({ email: 'n@x.co', telefono: '3001234567' });
    expect(leido.procesos.find((p) => p.tipo === 'penal')!.detalle.delito).toBe('Hurto');
  });

  it('solo escribe las hojas de los tipos pedidos', async () => {
    const leido = await leerExcel(await generarExcel({ penal: lista.filter((p) => p.tipo === 'penal') }));
    expect(leido.tiposPresentes).toEqual(['penal']);
  });

  it('reporta filas sin radicado y radicados duplicados sin abortar', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('CIVIL');
    ws.getRow(1).getCell(1).value = 'RADICADO';
    ws.getRow(2).getCell(1).value = 'A 1';
    ws.getRow(3).getCell(1).value = ' A   1 ';
    ws.getRow(4).getCell(2).value = 'Secretaria';
    const leido = await leerExcel(new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer));
    expect(leido.procesos.map((p) => p.radicado)).toEqual(['A 1']);
    expect(leido.errores.map((e) => [e.fila, e.mensaje])).toEqual([
      [3, 'Radicado duplicado: A 1'],
      [4, 'Fila sin radicado'],
    ]);
  });

  it('reconoce las hojas por nombre (sin tildes ni mayúsculas) y avisa si no hay ninguna', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Garantías y conocimiento').getRow(2).getCell(1).value = 'P 9';
    wb.addWorksheet('Otra');
    const leido = await leerExcel(new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer));
    expect(leido.tiposPresentes).toEqual(['penal']);

    const vacio = new ExcelJS.Workbook();
    vacio.addWorksheet('Otra');
    expect((await leerExcel(new Uint8Array((await vacio.xlsx.writeBuffer()) as ArrayBuffer))).tiposPresentes).toEqual([]);
  });

  it('un archivo que no es Excel produce un error', async () => {
    await expect(leerExcel(new TextEncoder().encode('no es un excel'))).rejects.toThrow();
  });

  const REAL = new URL('../../TABLA REGISTROS APP nueva.xlsx', import.meta.url);
  it.skipIf(!existsSync(REAL))('importa el Excel real sin errores de formato', async () => {
    const leido = await leerExcel(new Uint8Array(readFileSync(REAL)));
    expect(leido.errores).toEqual([]);
    expect(leido.tiposPresentes).toEqual(['civil', 'penal', 'tutela']);
    expect(leido.procesos.length).toBeGreaterThan(0);
  });
});

describe('oficios de pertenencia', () => {
  const pert = proceso({
    tipo: 'civil',
    radicado: '2587540890012025 00001',
    subclasificacion: 'Pertenencia',
    partes: [
      parte('demandante', 1, 'Luz Mery Vargas Barrera', { tipo_identificacion: 'Cédula', identificacion: '35.507.065' }),
      parte('demandado', 1, 'Herederos Indeterminados de Emilio Ávila Hernández (q.e.p.d.) y Todas las Personas que se crean con Derecho'),
    ],
  });
  const datos = {
    primerOficio: 387,
    fechaAuto: '2026-09-03',
    fmi: '156-118914',
    expedicion: 'Bogotá',
    identificada: 'identificada' as const,
  };
  const plantillas = OFICIOS_PERTENENCIA.map((o) => plantilla(o.plantilla));

  it('esPertenencia: solo procesos civiles de subclasificación Pertenencia (sin importar mayúsculas ni tildes)', () => {
    expect(esPertenencia({ tipo: 'civil', subclasificacion: 'Pertenencia' })).toBe(true);
    expect(esPertenencia({ tipo: 'civil', subclasificacion: ' PERTENENCIA ' })).toBe(true);
    expect(esPertenencia({ tipo: 'civil', subclasificacion: 'Ejecutivo' })).toBe(false);
    expect(esPertenencia({ tipo: 'civil', subclasificacion: null })).toBe(false);
    expect(esPertenencia({ tipo: 'penal', subclasificacion: 'Pertenencia' })).toBe(false);
  });

  it('escribe números, fechas y radicado como los oficios', () => {
    expect(numeroEnLetras(3)).toBe('tres');
    expect(numeroEnLetras(21)).toBe('veintiuno');
    expect(numeroEnLetras(2026)).toBe('dos mil veintiséis');
    expect(numeroEnLetras(1999)).toBe('mil novecientos noventa y nueve');
    expect(numeroEnLetras(2100)).toBe('dos mil cien');
    expect(fechasAuto('2026-09-03')).toEqual({
      letras: 'tres (3) de septiembre de dos mil veintiséis (2026)',
      corta: '03/09/2026',
      larga: '03 de septiembre del 2026',
    });
    expect(fechasAuto('2026-12-01').letras).toBe('primero (1) de diciembre de dos mil veintiséis (2026)');
    expect(radicadoOficio('2587540890012025 00001')).toBe('25875 40 89 001 2025 00001 00');
    expect(radicadoOficio('25875408900120250000100')).toBe('25875 40 89 001 2025 00001 00');
    expect(radicadoOficio('X-1')).toBe('X-1');
  });

  it('genera los seis oficios numerados en un zip, con los datos del proceso y sin marcadores', async () => {
    const zip = await JSZip.loadAsync(await generarOficiosPertenencia(pert, plantillas, datos, new Date('2026-09-17T12:00:00')));
    const nombres = Object.keys(zip.files).sort();
    expect(nombres).toEqual([
      'Oficio 00387 Agencia Nacional de Tierras 2587540890012025_00001.docx',
      'Oficio 00388 Unidad de Victimas 2587540890012025_00001.docx',
      'Oficio 00389 Superintendencia de Notariado y Registro 2587540890012025_00001.docx',
      'Oficio 00390 IGAC 2587540890012025_00001.docx',
      'Oficio 00391 Agencia Catastral 2587540890012025_00001.docx',
      'Oficio 00392 ORIP Facatativa 2587540890012025_00001.docx',
    ]);
    for (const [i, n] of nombres.entries()) {
      const texto = await textoDocx(await zip.file(n)!.async('uint8array'));
      expect(texto, n).toContain(`OFICIO No. ${String(387 + i).padStart(5, '0')}`);
      expect(texto).toContain('17 de septiembre de 2026');
      expect(texto).toContain('Rad. 25875 40 89 001 2025 00001 00');
      expect(texto).toContain('Luz Mery Vargas Barrera');
      expect(texto).toContain('156-118914');
      expect(texto).toContain('identificada con la C.C 35.507.065 expedida en Bogotá');
      expect(texto).toContain('Herederos Indeterminados de Emilio Ávila Hernández');
      expect(texto).not.toContain('{{');
      expect(texto).not.toContain('00443');
    }
    // Los datos de cada oficio que dependen del auto: el 392 (ORIP) lo cita con otro formato de fecha.
    expect(await textoDocx(await zip.file(nombres[0]!)!.async('uint8array'))).toContain('tres (3) de septiembre de dos mil veintiséis (2026)');
    expect(await textoDocx(await zip.file(nombres[0]!)!.async('uint8array'))).toContain('auto admisorio del 03/09/2026');
    expect(await textoDocx(await zip.file(nombres[5]!)!.async('uint8array'))).toContain('auto calendado 03 de septiembre del 2026');
  });

  it('con varios demandantes y sin cédula expedida redacta en plural', async () => {
    const dos = proceso({
      tipo: 'civil',
      radicado: 'P 2',
      subclasificacion: 'Pertenencia',
      partes: [
        parte('demandante', 1, 'Ana Pérez', { identificacion: '1.000' }),
        parte('demandante', 2, 'Luis Gómez', { identificacion: '2.000' }),
        parte('demandado', 1, 'Pedro Díaz'),
      ],
    });
    const zip = await JSZip.loadAsync(
      await generarOficiosPertenencia(dos, plantillas, { ...datos, expedicion: '', identificada: 'identificados' }),
    );
    const primero = Object.keys(zip.files).sort()[0]!;
    const texto = await textoDocx(await zip.file(primero)!.async('uint8array'));
    expect(texto).toContain('demandantes Ana Pérez y Luis Gómez, identificados con C.C 1.000 y C.C 2.000, y como demandado Pedro Díaz');
    expect(texto).not.toContain('expedid');
    expect(texto).toContain('Rad. P 2');
  });

  it('valida los datos que se piden', () => {
    expect(validarPertenencia({ ...datos, fmi: ' 156-1 ' }, true).fmi).toBe('156-1');
    expect(() => validarPertenencia({ ...datos, fmi: ' ' }, true)).toThrow('"fmi" es obligatorio');
    expect(() => validarPertenencia({ ...datos, primerOficio: 0 }, true)).toThrow('"primerOficio"');
    expect(() => validarPertenencia({ ...datos, primerOficio: 1.5 }, true)).toThrow('"primerOficio"');
    expect(() => validarPertenencia({ ...datos, fechaAuto: '2026-02-31' }, true)).toThrow('"fechaAuto"');
    expect(() => validarPertenencia({ ...datos, identificada: '' }, true)).toThrow('"identificada" es obligatorio');
    expect(validarPertenencia({ ...datos, identificada: '' }, false).identificada).toBe('');
  });
});

describe('registro de sentencia', () => {
  const pert = proceso({
    tipo: 'civil',
    radicado: '25875408900120170013500',
    subclasificacion: 'Pertenencia',
    partes: [
      parte('demandante', 1, 'Luz Mery Vargas Barrera', { tipo_identificacion: 'Cédula', identificacion: '35.507.065' }),
      parte('demandado', 1, 'Pedro Pérez'),
      parte('demandado', 2, 'Ana Gómez'),
    ],
  });
  const datos: DatosSentencia = {
    primerOficio: 205,
    fechaSentencia: '2026-03-04',
    sentenciaTexto: 'PRIMERO: Declarar la pertenencia.',
    expedicion: 'Bogotá',
    fmiMayor: '156-1234',
    predioMayor: 'denominado finca X ubicado en la vereda Y',
    linderosMayor: 'NORTE: con A',
    linderosMenor: 'SUR: con B',
    inscripcionOficio: '0123',
    fechaInscripcion: '2017-09-22',
    foliosDemanda: '1 al 40',
    foliosCertificado: '41 al 45',
    catastroOficina: 'Guaduas-Cundinamarca',
    incluirActa: true,
    actaTexto: 'Se practicaron las pruebas.',
    horaInicio: '09:00',
    horaFin: '14:35',
    juez: 'Juez Ejemplo',
    secretarioCargo: 'La secretaria,',
    secretario: 'Secretaria Ejemplo',
  };
  const nombres = [...OFICIOS_SENTENCIA.map((o) => o.plantilla), ACTA_SENTENCIA.plantilla];

  it('formatea fechas, radicado y horas como los oficios originales', () => {
    expect(fechaCorrida('2020-03-04')).toEqual({ larga: '4 de marzo de 2020', corta: '4/03/2020' });
    expect(radicadoSentencia('25875408900120170013500')).toBe('25 875 40 89 001 2017 00135 00');
    expect(radicadoSentencia('25875408900120170013500', false)).toBe('25 875 40 89 001 2017 00135');
    expect(horaCorrida('14:35')).toBe('2:35 p.m.');
    expect(horaCorrida('09:00')).toBe('9:00 a.m.');
  });

  it('genera los cinco oficios y el acta sin dejar marcadores ni datos ajenos', async () => {
    const zipBytes = await generarRegistroSentencia(pert, nombres.map(plantilla), datos, new Date(2026, 2, 16));
    const zip = await JSZip.loadAsync(zipBytes);
    const archivos = Object.keys(zip.files).sort();
    expect(archivos).toHaveLength(6);
    expect(archivos.some((a) => a.startsWith('Oficio 00205 '))).toBe(true);
    let todo = '';
    for (const a of archivos) {
      const t = await textoDocx(await zip.file(a)!.async('uint8array'));
      expect(t).not.toMatch(/\{\{/);
      todo += t + '\n';
    }
    expect(todo).toContain('Luz Mery Vargas Barrera');
    expect(todo).toContain('Pedro Pérez');
    expect(todo).toContain('25 875 40 89 001 2017 00135 00');
    expect(todo).toContain('4 de marzo de 2026');
    expect(todo).toContain('PRIMERO: Declarar la pertenencia.');
    expect(todo).toContain('2:35 p.m.');
    expect(todo).toContain('Juez Ejemplo');
    expect(todo).toContain('(16) de marzo de dos mil veintiséis (2026)');
    expect(todo).toContain('Guaduas-Cundinamarca');
  });

  it('sin acta solo genera los cinco oficios', async () => {
    const zip = await JSZip.loadAsync(await generarRegistroSentencia(pert, nombres.slice(0, 5).map(plantilla), { ...datos, incluirActa: false }));
    expect(Object.keys(zip.files)).toHaveLength(5);
  });

  it('valida los datos', () => {
    expect(validarSentencia(datos).fmiMayor).toBe('156-1234');
    expect(() => validarSentencia({ ...datos, primerOficio: 0 })).toThrow('"primerOficio"');
    expect(() => validarSentencia({ ...datos, fechaSentencia: '2026-02-31' })).toThrow('"fechaSentencia"');
    expect(() => validarSentencia({ ...datos, sentenciaTexto: ' ' })).toThrow('"sentenciaTexto" es obligatorio');
    expect(() => validarSentencia({ ...datos, juez: '' })).toThrow('"juez"');
    expect(validarSentencia({ ...datos, incluirActa: false, juez: '' }).juez).toBe('');
  });
});

describe('oficio de embargo a bancos', () => {
  const ejecutivo = proceso({
    tipo: 'civil',
    radicado: '2587540890012026 00181',
    clasificacion: 'Ejecutivo',
    subclasificacion: 'Singular',
    partes: [
      parte('demandante', 1, 'Banco Ejemplo S.A.', { tipo_identificacion: 'NIT', identificacion: '860.000.000-1' }),
      parte('demandado', 1, 'Pedro Pérez', { tipo_identificacion: 'Cédula', identificacion: '10.000.000' }),
    ],
  });
  const datos = {
    numero: 379,
    fechaAuto: '2026-09-03',
    limite: 14_500_000,
    archivoMemorial: '004',
    entidades: [
      { nombre: 'Banco Uno', correo: 'uno@banco.test' },
      { nombre: 'Banco Dos & Cía', correo: 'dos@banco.test' },
    ],
  };

  it('solo aplica a los ejecutivos singulares', () => {
    expect(esEjecutivoSingular({ tipo: 'civil', clasificacion: 'Ejecutivo', subclasificacion: 'Singular' })).toBe(true);
    expect(esEjecutivoSingular({ tipo: 'civil', clasificacion: null, subclasificacion: 'Ejecutivo singular' })).toBe(true);
    expect(esEjecutivoSingular({ tipo: 'civil', clasificacion: 'Ejecutivo', subclasificacion: 'Hipotecario' })).toBe(false);
    expect(esEjecutivoSingular({ tipo: 'penal', clasificacion: 'Ejecutivo', subclasificacion: 'Singular' })).toBe(false);
    expect(pesos(14_500_000)).toBe('$14.500.000');
    expect(radicadoEjecutivo('2587540890012026 00181')).toBe('2587540890012026 00181 00');
  });

  it('genera el oficio con un renglón por banco y los datos del proceso', async () => {
    const bytes = await generarOficioBancos(ejecutivo, plantilla('oficio-bancos.docx'), datos, new Date(2026, 8, 9));
    const zip = await JSZip.loadAsync(bytes);
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).not.toMatch(/\{\{/);
    const t = await textoDocx(bytes);
    expect(t).toContain('OFICIO No. 00379');
    expect(t).toContain('9 de septiembre de 2026');
    expect(t).toContain('BANCO UNO:');
    expect(t).toContain('uno@banco.test');
    expect(t).toContain('BANCO DOS & CÍA:');
    expect(t).toContain('2587540890012026 00181 00');
    expect(t).toContain('Banco Ejemplo S.A. NIT 860.000.000-1');
    expect(t).toContain('Pedro Pérez C.C. 10.000.000');
    expect(t).toContain('auto del 03/09/2026');
    expect(t).toContain('$14.500.000');
    expect(t).toContain('archivo digital 004');
    expect(t).toContain('la parte ejecutada Pedro Pérez');
    for (const resto of ['Obando', 'Colpatria', 'Davivienda', '21.110.925']) expect(t).not.toContain(resto);
  });

  it('valida los datos', () => {
    expect(validarOficioBancos(datos).limite).toBe(14_500_000);
    expect(() => validarOficioBancos({ ...datos, numero: 0 })).toThrow('"numero"');
    expect(() => validarOficioBancos({ ...datos, fechaAuto: '2026-02-31' })).toThrow('"fechaAuto"');
    expect(() => validarOficioBancos({ ...datos, limite: 0 })).toThrow('"limite"');
    expect(() => validarOficioBancos({ ...datos, entidades: [] })).toThrow('al menos una entidad');
    expect(() => validarOficioBancos({ ...datos, entidades: [{ nombre: 'X', correo: 'malo' }] })).toThrow('correo de X');
  });
});
