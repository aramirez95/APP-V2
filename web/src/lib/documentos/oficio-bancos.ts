import JSZip from 'jszip';
import { escapar } from './informe';
import type { Proceso } from './modelo';
import { rellenar } from './pertenencia';
import { valoresOficioBancos, type DatosOficioBancos } from './texto-bancos';

const limpio = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

/** Un párrafo por entidad: «NOMBRE:» + tabulación + correo, con el formato del marcador {{bancos}}. */
function expandirBancos(xml: string, entidades: DatosOficioBancos['entidades']): string {
  const i = xml.indexOf('{{bancos}}');
  if (i < 0) throw new Error('La plantilla del oficio no contiene {{bancos}}');
  const ini = xml.lastIndexOf('<w:p ', i);
  const fin = xml.indexOf('</w:p>', i) + '</w:p>'.length;
  const par = xml.slice(ini, fin);
  const abre = /^<w:p [^>]*>/.exec(par)?.[0] ?? '<w:p>';
  let pPr = /<w:pPr>.*?<\/w:pPr>/s.exec(par)?.[0] ?? '<w:pPr></w:pPr>';
  // Tabulación a 6 cm para alinear los correos (va justo después del estilo, como exige el esquema).
  const tabs = '<w:tabs><w:tab w:val="left" w:pos="3402"/></w:tabs>';
  pPr = /<w:pStyle [^>]*\/>/.test(pPr) ? pPr.replace(/(<w:pStyle [^>]*\/>)/, `$1${tabs}`) : pPr.replace('<w:pPr>', `<w:pPr>${tabs}`);
  const rPr = /<w:r(?: [^>]*)?>(<w:rPr>.*?<\/w:rPr>)?/s.exec(par)?.[1] ?? '';
  const nuevos = entidades.map((e, k) => {
    const nombre = `${limpio(e.nombre).trim().toLocaleUpperCase('es')}:`;
    const cuerpo =
      `<w:r>${rPr}<w:t xml:space="preserve">${escapar(nombre)}</w:t></w:r><w:r>${rPr}<w:tab/></w:r>` +
      `<w:r>${rPr}<w:t xml:space="preserve">${escapar(limpio(e.correo).trim())}</w:t></w:r>`;
    return `${k === 0 ? abre : '<w:p>'}${pPr}${cuerpo}</w:p>`;
  });
  return xml.slice(0, ini) + nuevos.join('') + xml.slice(fin);
}

/** Genera el oficio (.docx) que comunica el embargo de dineros a los bancos elegidos. */
export async function generarOficioBancos(
  proceso: Proceso,
  plantilla: ArrayBuffer | Uint8Array,
  datos: DatosOficioBancos,
  hoy: Date = new Date(),
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(plantilla);
  const archivo = zip.file('word/document.xml');
  if (!archivo) throw new Error('La plantilla del oficio no es un .docx válido');
  let xml = await archivo.async('string');
  xml = expandirBancos(xml, datos.entidades);
  xml = rellenar(xml, valoresOficioBancos(proceso, datos, hoy));
  zip.file('word/document.xml', xml);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
