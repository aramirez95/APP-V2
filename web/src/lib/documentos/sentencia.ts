import JSZip from 'jszip';
import type { Proceso } from './modelo';
import { generarUno } from './pertenencia';
import { ACTA_SENTENCIA, OFICIOS_SENTENCIA, valoresSentencia, type DatosSentencia } from './texto-sentencia';

/**
 * Genera los cinco oficios del registro de la sentencia de pertenencia (y, si se pide, el acta de la
 * audiencia) y los entrega en un .zip. `plantillas`: los .docx de OFICIOS_SENTENCIA en orden y, al final,
 * el del acta cuando `datos.incluirActa`.
 */
export async function generarRegistroSentencia(
  proceso: Proceso,
  plantillas: (ArrayBuffer | Uint8Array)[],
  datos: DatosSentencia,
  hoy: Date = new Date(),
): Promise<Uint8Array> {
  const base = valoresSentencia(proceso, datos, hoy);
  const seguro = proceso.radicado.replace(/[^\w-]+/g, '_');
  const salida = new JSZip();
  for (const [i, o] of OFICIOS_SENTENCIA.entries()) {
    const numero = String(datos.primerOficio + i).padStart(5, '0');
    salida.file(`Oficio ${numero} ${o.nombre} ${seguro}.docx`, await generarUno(plantillas[i]!, { ...base, oficio: numero }));
  }
  if (datos.incluirActa) {
    salida.file(`${ACTA_SENTENCIA.nombre} ${seguro}.docx`, await generarUno(plantillas[OFICIOS_SENTENCIA.length]!, base));
  }
  return salida.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
