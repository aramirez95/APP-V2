import { ApiError, NetworkError } from '../../api/client';

import { OFICIOS_PERTENENCIA } from './texto-pertenencia';
import { ACTA_SENTENCIA, OFICIOS_SENTENCIA } from './texto-sentencia';

export type NombrePlantilla = 'informe-secretarial.docx' | 'oficio-civil.docx' | (typeof OFICIOS_PERTENENCIA)[number]['plantilla']
  | (typeof OFICIOS_SENTENCIA)[number]['plantilla']
  | typeof ACTA_SENTENCIA.plantilla
  | 'oficio-bancos.docx'
  | 'estado-civil.docx';

const cache = new Map<NombrePlantilla, Promise<ArrayBuffer>>();

/** Los .docx son zips: empiezan por "PK". Si el servidor devolvió otra cosa (p. ej. index.html), no es la plantilla. */
const esZip = (b: ArrayBuffer) => {
  const v = new Uint8Array(b, 0, 2);
  return v[0] === 0x50 && v[1] === 0x4b;
};

/**
 * Descarga una plantilla de Word (carpeta public/plantillas, servida junto a la aplicación).
 * Se guarda en memoria: se pide una sola vez por sesión de la página.
 */
export function cargarPlantilla(nombre: NombrePlantilla): Promise<ArrayBuffer> {
  let p = cache.get(nombre);
  if (!p) {
    p = (async () => {
      let res: Response;
      try {
        res = await fetch(`${import.meta.env.BASE_URL}plantillas/${nombre}`);
      } catch {
        throw new NetworkError();
      }
      const bytes = res.ok ? await res.arrayBuffer() : null;
      if (!bytes || !esZip(bytes)) throw new ApiError(500, `No se encontró la plantilla ${nombre}`);
      return bytes;
    })();
    cache.set(nombre, p);
    p.catch(() => cache.delete(nombre));
  }
  return p;
}
