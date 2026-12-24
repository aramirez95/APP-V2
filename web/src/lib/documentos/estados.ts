import JSZip from 'jszip';
import { rellenar } from './pertenencia';
import { fechaDMA, filaEstado, type DatosEstado } from './texto-estados';

/** Genera el estado civil (.docx) a partir de `public/plantillas/estado-civil.docx`: una fila por providencia. */
export async function generarEstadoCivil(plantilla: ArrayBuffer | Uint8Array, datos: DatosEstado): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(plantilla);
  const doc = zip.file('word/document.xml');
  const enc = zip.file('word/header1.xml');
  if (!doc || !enc) throw new Error('La plantilla del estado no es un .docx válido');
  let xml = await doc.async('string');

  // La fila modelo (la que lleva {{radicado}}) se copia una vez por providencia.
  const i = xml.indexOf('{{radicado}}');
  if (i < 0) throw new Error('La plantilla del estado no contiene {{radicado}}');
  const ini = xml.lastIndexOf('<w:tr ', i);
  const fin = xml.indexOf('</w:tr>', i) + '</w:tr>'.length;
  const modelo = xml.slice(ini, fin);
  const filas = datos.providencias.map((p) => rellenar(modelo, filaEstado(p))).join('');
  xml = xml.slice(0, ini) + filas + xml.slice(fin);

  const comunes = {
    estado: String(datos.numero),
    estado3: String(datos.numero).padStart(3, '0'),
    fecha_estado: fechaDMA(datos.fechaEstado),
  };
  zip.file('word/document.xml', rellenar(xml, comunes));
  zip.file('word/header1.xml', rellenar(await enc.async('string'), comunes));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
