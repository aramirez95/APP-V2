import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import type { Proceso, Tipo } from './types.js';

// La plantilla vive en la raíz del proyecto (funciona igual desde src/ con tsx y desde dist/ compilado).
const PLANTILLA = new URL('../../../templates/informe-secretarial.docx', import.meta.url);

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

export function fechaLarga(d: Date): string {
  return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
}

export function escapar(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function unir(nombres: string[]): string {
  if (nombres.length <= 1) return nombres[0] ?? '';
  return `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`;
}

/** "como demandante X" / "como demandantes X y Y" según los nombres de las partes con ese rol. */
function parte(proceso: Proceso, rol: string, etiqueta: string): string {
  const nombres = proceso.partes.filter((p) => p.rol === rol && p.nombre).map((p) => p.nombre!);
  if (nombres.length === 0) return `${etiqueta} (sin registrar)`;
  return `${etiqueta}${nombres.length > 1 ? 's' : ''} ${unir(nombres)}`;
}

function primerRol(proceso: Proceso, roles: string[]): string {
  const rol = roles.find((r) => proceso.partes.some((p) => p.rol === r && p.nombre)) ?? roles[0]!;
  return rol;
}

const ETIQUETA_ROL: Record<string, string> = {
  demandante: 'demandante',
  demandado: 'demandado',
  victima: 'víctima',
  denunciante: 'denunciante',
  procesado: 'procesado',
  accionante: 'accionante',
  accionado: 'accionado',
};

/** Texto del cuerpo del informe, redactado según el tipo de proceso. */
export function cuerpoInforme(proceso: Proceso): string {
  const inicio = 'En la fecha ingresa al Despacho del señor Juez el presente asunto, el cual corresponde a';
  const tipo: Tipo = proceso.tipo;
  if (tipo === 'civil') {
    const clase = (proceso.subclasificacion ?? proceso.clasificacion ?? '').trim().toLowerCase();
    return (
      `${inicio} un proceso ${clase || 'civil'} en el que figura como ` +
      `${parte(proceso, 'demandante', 'demandante')} y como ${parte(proceso, 'demandado', 'demandado')}.`
    );
  }
  if (tipo === 'penal') {
    const delito = proceso.detalle.delito?.trim();
    const lado = primerRol(proceso, ['victima', 'denunciante']);
    return (
      `${inicio} un proceso penal${delito ? ` por el delito de ${delito.toLowerCase()}` : ''} en el que figura como ` +
      `${parte(proceso, lado, ETIQUETA_ROL[lado]!)} y como ${parte(proceso, 'procesado', 'procesado')}.`
    );
  }
  return (
    `${inicio} una acción de tutela en la que figura como ` +
    `${parte(proceso, 'accionante', 'accionante')} y como ${parte(proceso, 'accionado', 'accionado')}.`
  );
}

/** Genera el .docx del informe secretarial a partir de la plantilla `templates/informe-secretarial.docx`. */
/** Texto para un <w:t>: escapado, y cada salto de línea pasa a ser un salto de línea de Word. */
function textoWord(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => escapar(l))
    .join('</w:t><w:br/><w:t xml:space="preserve">');
}

/** `cuerpo` sustituye al texto propuesto (revisado o editado por la persona antes de generar). */
export async function generarInformeSecretarial(proceso: Proceso, hoy: Date = new Date(), cuerpo?: string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await readFile(PLANTILLA));
  const archivo = zip.file('word/document.xml');
  if (!archivo) throw new Error('La plantilla del informe no es un .docx válido');
  const valores: Record<string, string> = {
    fecha: fechaLarga(hoy),
    radicado: proceso.radicado,
    cuerpo: cuerpo ?? cuerpoInforme(proceso),
  };
  const xml = (await archivo.async('string')).replace(/\{\{(\w+)\}\}/g, (marca, clave: string) =>
    clave === 'cuerpo' ? textoWord(valores.cuerpo!) : clave in valores ? escapar(valores[clave]!) : marca,
  );
  zip.file('word/document.xml', xml);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
