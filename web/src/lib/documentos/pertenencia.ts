import JSZip from 'jszip';
import { fechaLarga, textoWord } from './informe';
import type { Proceso } from './modelo';
import { OFICIOS_PERTENENCIA, fechasAuto, radicadoOficio, textosPartes, type DatosPertenencia } from './texto-pertenencia';

/** Texto sin caracteres de control que Word rechazaría dentro del XML. */
const limpio = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

/** Sustituye cada {{marcador}} del XML por su valor (con saltos de línea); los que no tienen valor se dejan. */
export function rellenar(xml: string, valores: Record<string, string>): string {
  return xml.replace(/\{\{(\w+)\}\}/g, (marca, clave: string) =>
    clave in valores ? textoWord(limpio(valores[clave]!)) : marca,
  );
}

/** Un oficio: la plantilla con los datos del proceso, el número que le toca y la fecha de hoy. */
export async function generarUno(plantilla: ArrayBuffer | Uint8Array, valores: Record<string, string>): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(plantilla);
  const archivo = zip.file('word/document.xml');
  if (!archivo) throw new Error('La plantilla del oficio no es un .docx válido');
  const xml = rellenar(await archivo.async('string'), valores);
  zip.file('word/document.xml', xml);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/**
 * Genera los seis oficios de un proceso de pertenencia y los entrega en un .zip.
 * `plantillas` son los .docx de OFICIOS_PERTENENCIA, en el mismo orden.
 */
export async function generarOficiosPertenencia(
  proceso: Proceso,
  plantillas: (ArrayBuffer | Uint8Array)[],
  datos: DatosPertenencia,
  hoy: Date = new Date(),
): Promise<Uint8Array> {
  const t = textosPartes(proceso, datos);
  const auto = fechasAuto(datos.fechaAuto);
  const base: Record<string, string> = {
    fecha: fechaLarga(hoy),
    radicado: radicadoOficio(proceso.radicado),
    demandante: t.demandante,
    demandante_doc: t.demandanteDoc,
    demandados: t.demandados,
    partes_clausula: t.clausula,
    fmi: datos.fmi.trim(),
    auto_letras: auto.letras,
    auto_corta: auto.corta,
    auto_larga: auto.larga,
  };
  const salida = new JSZip();
  const seguro = proceso.radicado.replace(/[^\w-]+/g, '_');
  for (const [i, o] of OFICIOS_PERTENENCIA.entries()) {
    const numero = String(datos.primerOficio + i).padStart(5, '0');
    const bytes = await generarUno(plantillas[i]!, { ...base, oficio: numero });
    salida.file(`Oficio ${numero} ${o.nombre} ${seguro}.docx`, bytes);
  }
  return salida.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
