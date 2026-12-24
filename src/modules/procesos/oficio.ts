import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { escapar, fechaLarga } from './informe.js';
import type { Parte, Proceso } from './types.js';

// La plantilla vive en la raíz del proyecto (funciona igual desde src/ con tsx y desde dist/ compilado).
const PLANTILLA = new URL('../../../templates/oficio-civil.docx', import.meta.url);

export interface DatosOficio {
  /** Número del oficio, p. ej. "0019" (opcional). */
  numero: string;
  asunto: string;
  /** Cuerpo del oficio; los saltos de línea se respetan y una línea en blanco separa los párrafos. */
  contenido: string;
  /** Destinatario: «Señor (a) {cargo}:», entidad, dependencia (opcional), correo (opcional) y ciudad. */
  cargo: string;
  entidad: string;
  dependencia: string;
  correo: string;
  ciudad: string;
}

/** "Cédula"/"CEDULA" -> "C.C."; el resto de tipos (NIT, etc.) se muestran tal cual. */
function etiquetaDocumento(tipo: string | null): string {
  const t = (tipo ?? '').trim();
  if (t === '') return 'C.C.';
  const plano = t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return plano === 'cedula' || plano === 'cc' ? 'C.C.' : t;
}

/** Líneas de una celda de partes: nombre y documento de cada persona con ese rol. */
function lineasPartes(partes: Parte[], rol: string): string[] {
  const lineas = partes
    .filter((p) => p.rol === rol && p.nombre)
    .flatMap((p) => [p.nombre!, ...(p.identificacion ? [`${etiquetaDocumento(p.tipo_identificacion)} ${p.identificacion}`] : [])]);
  return lineas.length > 0 ? lineas : ['(sin registrar)'];
}

/** Texto sin caracteres de control que Word rechazaría dentro del XML. */
function limpio(s: string): string {
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

/**
 * Sustituye el párrafo que contiene `marca` por un párrafo por cada línea, con el mismo formato.
 * Una línea vacía produce un párrafo en blanco (separador).
 */
function expandir(xml: string, marca: string, lineas: string[]): string {
  const i = xml.indexOf(marca);
  if (i < 0) throw new Error(`La plantilla del oficio no contiene ${marca}`);
  const ini = xml.lastIndexOf('<w:p ', i);
  const fin = xml.indexOf('</w:p>', i) + '</w:p>'.length;
  const par = xml.slice(ini, fin);
  const abre = /^<w:p [^>]*>/.exec(par)?.[0] ?? '<w:p>';
  const pPr = /<w:pPr>.*?<\/w:pPr>/s.exec(par)?.[0] ?? '';
  const rPr = /<w:r(?: [^>]*)?>(<w:rPr>.*?<\/w:rPr>)?/s.exec(par)?.[1] ?? '';
  const nuevos = lineas.map((l) =>
    l === '' ? `<w:p>${pPr}</w:p>` : `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${escapar(limpio(l))}</w:t></w:r></w:p>`,
  );
  // El primer párrafo conserva los atributos originales (id) para no alterar el resto del documento.
  if (nuevos.length > 0) nuevos[0] = nuevos[0]!.replace('<w:p>', abre);
  return xml.slice(0, ini) + nuevos.join('') + xml.slice(fin);
}

/** Genera el oficio (.docx) de un proceso civil a partir de `templates/oficio-civil.docx`. */
export async function generarOficioCivil(proceso: Proceso, datos: DatosOficio, hoy: Date = new Date()): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await readFile(PLANTILLA));
  const archivo = zip.file('word/document.xml');
  if (!archivo) throw new Error('La plantilla del oficio no es un .docx válido');
  let xml = await archivo.async('string');

  xml = expandir(xml, '{{demandantes}}', lineasPartes(proceso.partes, 'demandante'));
  xml = expandir(xml, '{{demandados}}', lineasPartes(proceso.partes, 'demandado'));
  xml = expandir(xml, '{{contenido}}', datos.contenido.trim().split(/\r?\n/).map((l) => l.trim()));
  // Bloque del destinatario; la dependencia y el correo se omiten (línea completa) si no se indican.
  xml = expandir(xml, '{{dest_cargo}}', [`Señor (a) ${datos.cargo.trim()}:`]);
  xml = expandir(xml, '{{dest_entidad}}', [datos.entidad.trim()]);
  xml = expandir(xml, '{{dest_dependencia}}', datos.dependencia.trim() ? [datos.dependencia.trim()] : []);
  xml = expandir(xml, '{{dest_correo}}', datos.correo.trim() ? [`Correo: ${datos.correo.trim()}`] : []);
  xml = expandir(xml, '{{dest_ciudad}}', [datos.ciudad.trim()]);

  const valores: Record<string, string> = {
    fecha: fechaLarga(hoy),
    oficio: datos.numero,
    radicado: proceso.radicado,
    clase: proceso.subclasificacion ?? proceso.clasificacion ?? '',
    asunto: datos.asunto,
  };
  xml = xml.replace(/\{\{(\w+)\}\}/g, (marca, clave: string) =>
    clave in valores ? escapar(limpio(valores[clave]!)) : marca,
  );
  zip.file('word/document.xml', xml);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
