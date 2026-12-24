import JSZip from 'jszip';
import type { Proceso } from './modelo';
import { cuerpoInforme } from './texto-informe';

export { cuerpoInforme };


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

/** Genera el .docx del informe secretarial a partir de la plantilla `public/plantillas/informe-secretarial.docx`. */
/** Texto para un <w:t>: escapado, y cada salto de línea pasa a ser un salto de línea de Word. */
export function textoWord(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => escapar(l))
    .join('</w:t><w:br/><w:t xml:space="preserve">');
}

/**
 * `cuerpo` permite sustituir el texto propuesto (la persona lo revisó o editó antes de generar).
 */
export async function generarInformeSecretarial(
  proceso: Proceso,
  plantilla: ArrayBuffer | Uint8Array,
  hoy: Date = new Date(),
  cuerpo?: string,
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(plantilla);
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
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
