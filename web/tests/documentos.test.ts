// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { validarCuerpoInforme, validarOficio } from '../src/api/documentos';
import { generarExcel, leerExcel } from '../src/lib/documentos/excel';
import { fechaLarga, generarInformeSecretarial } from '../src/lib/documentos/informe';
import { generarOficioCivil } from '../src/lib/documentos/oficio';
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
