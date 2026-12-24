import type { Tipo } from '../lib/tipos';
import { MIME_WORD, guardarArchivo } from '../lib/documentos/archivo';
import { cargarPlantilla } from '../lib/documentos/plantillas';
import { agregarObservacion, lineaObservacion, type DatosEstado } from '../lib/documentos/texto-estados';
import { partesFecha } from '../lib/documentos/texto-pertenencia';
import { ApiError } from './client';
import { actualizarProceso, obtenerProceso, type CuerpoProceso } from './procesos';

export interface ItemEstado {
  radicado: string;
  fechaProvidencia: string;
  descripcion: string;
}
export interface SolicitudEstado {
  numero: number;
  fechaEstado: string;
  items: ItemEstado[];
}

const TIPO: Tipo = 'civil';

/** Mismas reglas que valida la pantalla. */
export function validarEstado(d: SolicitudEstado): SolicitudEstado {
  if (!Number.isInteger(d.numero) || d.numero < 1 || d.numero > 9999) throw new ApiError(400, '"numero" debe ser un número entero entre 1 y 9999');
  if (!partesFecha(d.fechaEstado ?? '')) throw new ApiError(400, '"fechaEstado" debe ser una fecha válida');
  if (!Array.isArray(d.items) || d.items.length === 0) throw new ApiError(400, 'Elige al menos un proceso');
  if (d.items.length > 200) throw new ApiError(400, 'Un estado no puede tener más de 200 procesos');
  const vistos = new Set<string>();
  const items = d.items.map((it) => {
    const descripcion = (it.descripcion ?? '').trim();
    if (!partesFecha(it.fechaProvidencia ?? '')) throw new ApiError(400, `La fecha de la providencia de ${it.radicado} no es válida`);
    if (descripcion === '') throw new ApiError(400, `Falta la descripción de la providencia de ${it.radicado}`);
    if (descripcion.length > 500) throw new ApiError(400, `La descripción de ${it.radicado} no puede superar 500 caracteres`);
    if (vistos.has(it.radicado)) throw new ApiError(400, `El proceso ${it.radicado} está repetido`);
    vistos.add(it.radicado);
    return { radicado: it.radicado, fechaProvidencia: it.fechaProvidencia, descripcion };
  });
  return { numero: d.numero, fechaEstado: d.fechaEstado, items };
}

export interface ResultadoEstado {
  /** Procesos cuyas observaciones no se pudieron actualizar (el documento no se genera si hay alguno). */
  fallidos: { radicado: string; motivo: string }[];
}

/**
 * Agrega a las observaciones de cada proceso la fecha y la descripción de su providencia y, si todo se guardó,
 * genera y descarga el estado (.docx). Repetir la operación no duplica las observaciones.
 */
export async function generarEstado(solicitud: SolicitudEstado): Promise<ResultadoEstado> {
  const d = validarEstado(solicitud);
  const providencias: DatosEstado['providencias'] = [];
  const fallidos: ResultadoEstado['fallidos'] = [];
  for (const it of d.items) {
    try {
      const actual = await obtenerProceso(TIPO, it.radicado);
      const observaciones = agregarObservacion(actual.observaciones, lineaObservacion(it.fechaProvidencia, it.descripcion));
      const guardado =
        observaciones === (actual.observaciones ?? '').trim()
          ? actual
          : await actualizarProceso(TIPO, it.radicado, { ...actual, observaciones } as unknown as CuerpoProceso);
      providencias.push({ proceso: guardado, fechaProvidencia: it.fechaProvidencia, descripcion: it.descripcion });
    } catch (e) {
      fallidos.push({ radicado: it.radicado, motivo: (e as Error).message });
    }
  }
  if (fallidos.length > 0) return { fallidos };
  const [{ generarEstadoCivil }, plantilla] = await Promise.all([
    import('../lib/documentos/estados'),
    cargarPlantilla('estado-civil.docx'),
  ]);
  const bytes = await generarEstadoCivil(plantilla, { numero: d.numero, fechaEstado: d.fechaEstado, providencias });
  guardarArchivo(bytes, `estado-${String(d.numero).padStart(3, '0')}-${d.fechaEstado}.docx`, MIME_WORD);
  return { fallidos: [] };
}
