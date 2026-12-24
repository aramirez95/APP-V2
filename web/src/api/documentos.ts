import type { Tipo } from '../lib/tipos';
import { TIPOS } from '../lib/tipos';
import {
  IDENTIFICADA,
  OFICIOS_PERTENENCIA,
  esPertenencia,
  partesFecha,
  textosPartes,
  type DatosPertenencia,
} from '../lib/documentos/texto-pertenencia';
import { ACTA_SENTENCIA, OFICIOS_SENTENCIA, fechaCorrida, type DatosSentencia } from '../lib/documentos/texto-sentencia';
import { esEjecutivoSingular, type DatosOficioBancos } from '../lib/documentos/texto-bancos';
import { MIME_EXCEL, MIME_WORD, guardarArchivo, nombreSeguro } from '../lib/documentos/archivo';
import { cargarPlantilla } from '../lib/documentos/plantillas';
import { ApiError, rpc } from './client';
import { filtrosRpc } from './filtros';
import type { Filtros, ModoImportacion, Proceso, ResultadoImportacion } from './types';

// Excel y Word generados EN EL NAVEGADOR (modo por defecto). Los datos siguen yendo directamente a Supabase
// (funciones SQL con RLS); no interviene ningún servidor propio. Las librerías pesadas (ExcelJS, JSZip)
// se cargan al primer uso, para no aumentar el peso del tablero.
// Para volver a usar la API Express: compilar con VITE_DOCUMENTOS=api (ver docs/MIGRACION-API.md).

const PAGINA_EXPORTACION = 200;
const MAX_EXCEL_BYTES = 20 * 1024 * 1024;
const MAX_ASUNTO = 300;
const MAX_CONTENIDO = 10_000;
const MAX_NUMERO_OFICIO = 30;
const MAX_DESTINATARIO = 150;
export const MAX_CUERPO_INFORME = 5_000;

const normalizar = (radicado: string) => radicado.trim().replace(/\s+/g, ' ');

async function obtener(tipo: Tipo, radicado: string): Promise<Proceso> {
  const proceso = await rpc<Proceso | null>('obtener_proceso', { p_tipo: tipo, p_radicado: normalizar(radicado) });
  if (!proceso) throw new ApiError(404, 'Proceso no encontrado');
  return proceso;
}

/** Texto editado del informe: si se envía no puede estar vacío ni pasar del máximo. */
export function validarCuerpoInforme(cuerpo: string | undefined): string | undefined {
  if (cuerpo === undefined) return undefined;
  const t = cuerpo.trim();
  if (t === '') throw new ApiError(400, '"cuerpo" es obligatorio');
  if (t.length > MAX_CUERPO_INFORME) throw new ApiError(400, `"cuerpo" no puede superar ${MAX_CUERPO_INFORME} caracteres`);
  return t;
}

/** `cuerpo` es el texto que la persona revisó o editó; sin él se usa el propuesto. */
export async function informeSecretarial(tipo: Tipo, radicado: string, cuerpo?: string): Promise<void> {
  const texto = validarCuerpoInforme(cuerpo);
  const proceso = await obtener(tipo, radicado);
  const [{ generarInformeSecretarial }, plantilla] = await Promise.all([
    import('../lib/documentos/informe'),
    cargarPlantilla('informe-secretarial.docx'),
  ]);
  const bytes = await generarInformeSecretarial(proceso, plantilla, new Date(), texto);
  guardarArchivo(bytes, `informe-secretarial-${nombreSeguro(proceso.radicado)}.docx`, MIME_WORD);
}

export interface DatosOficio {
  numero: string;
  asunto: string;
  contenido: string;
  cargo: string;
  entidad: string;
  dependencia: string;
  correo: string;
  ciudad: string;
}

/** Mismos requisitos que antes aplicaba la API: asunto y contenido obligatorios, con sus máximos. */
export function validarOficio(d: DatosOficio): DatosOficio {
  const texto = (valor: unknown, campo: string, max: number, obligatorio: boolean): string => {
    const t = typeof valor === 'string' ? valor.trim() : '';
    if (t === '') {
      if (obligatorio) throw new ApiError(400, `"${campo}" es obligatorio`);
      return '';
    }
    if (t.length > max) throw new ApiError(400, `"${campo}" no puede superar ${max} caracteres`);
    return t;
  };
  const correo = (c: string): string => {
    if (c !== '' && !/^\S+@\S+\.\S+$/.test(c)) throw new ApiError(400, '"correo" no es un correo válido');
    return c;
  };
  return {
    numero: texto(d.numero, 'numero', MAX_NUMERO_OFICIO, false),
    asunto: texto(d.asunto, 'asunto', MAX_ASUNTO, true),
    contenido: texto(d.contenido, 'contenido', MAX_CONTENIDO, true),
    cargo: texto(d.cargo, 'cargo', MAX_DESTINATARIO, true),
    entidad: texto(d.entidad, 'entidad', MAX_DESTINATARIO, true),
    dependencia: texto(d.dependencia, 'dependencia', MAX_DESTINATARIO, false),
    correo: correo(texto(d.correo, 'correo', MAX_DESTINATARIO, false)),
    ciudad: texto(d.ciudad, 'ciudad', MAX_DESTINATARIO, true),
  };
}

/** Datos que se piden para los oficios de pertenencia; mismas reglas que valida la pantalla. */
export function validarPertenencia(d: DatosPertenencia, conDocumentos: boolean): DatosPertenencia {
  const fmi = (d.fmi ?? '').trim();
  if (fmi === '') throw new ApiError(400, '"fmi" es obligatorio');
  if (fmi.length > 50) throw new ApiError(400, '"fmi" no puede superar 50 caracteres');
  const expedicion = (d.expedicion ?? '').trim();
  if (expedicion.length > 100) throw new ApiError(400, '"expedicion" no puede superar 100 caracteres');
  if (!Number.isInteger(d.primerOficio) || d.primerOficio < 1 || d.primerOficio > 99_990) {
    throw new ApiError(400, '"primerOficio" debe ser un número entero entre 1 y 99990');
  }
  if (!partesFecha(d.fechaAuto ?? '')) throw new ApiError(400, '"fechaAuto" debe ser una fecha válida');
  if (conDocumentos && !(IDENTIFICADA as readonly string[]).includes(d.identificada)) {
    throw new ApiError(400, '"identificada" es obligatorio');
  }
  return { primerOficio: d.primerOficio, fechaAuto: d.fechaAuto, fmi, expedicion, identificada: d.identificada };
}

/** Datos del registro de la sentencia; mismas reglas que valida la pantalla. */
export function validarSentencia(d: DatosSentencia): DatosSentencia {
  const req = (v: string | undefined, campo: string, max: number): string => {
    const t = (v ?? '').trim();
    if (t === '') throw new ApiError(400, `"${campo}" es obligatorio`);
    if (t.length > max) throw new ApiError(400, `"${campo}" no puede superar ${max} caracteres`);
    return t;
  };
  const opc = (v: string | undefined, campo: string, max: number): string => {
    const t = (v ?? '').trim();
    if (t.length > max) throw new ApiError(400, `"${campo}" no puede superar ${max} caracteres`);
    return t;
  };
  if (!Number.isInteger(d.primerOficio) || d.primerOficio < 1 || d.primerOficio > 99_990) {
    throw new ApiError(400, '"primerOficio" debe ser un número entero entre 1 y 99990');
  }
  for (const [campo, v] of [['fechaSentencia', d.fechaSentencia], ['fechaInscripcion', d.fechaInscripcion]] as const) {
    try {
      fechaCorrida(v ?? '');
    } catch {
      throw new ApiError(400, `"${campo}" debe ser una fecha válida`);
    }
  }
  const largo = 4000;
  const base = {
    primerOficio: d.primerOficio,
    fechaSentencia: d.fechaSentencia,
    fechaInscripcion: d.fechaInscripcion,
    sentenciaTexto: req(d.sentenciaTexto, 'sentenciaTexto', largo),
    expedicion: opc(d.expedicion, 'expedicion', 100),
    fmiMayor: req(d.fmiMayor, 'fmiMayor', 50),
    predioMayor: req(d.predioMayor, 'predioMayor', 500),
    linderosMayor: req(d.linderosMayor, 'linderosMayor', largo),
    linderosMenor: req(d.linderosMenor, 'linderosMenor', largo),
    inscripcionOficio: req(d.inscripcionOficio, 'inscripcionOficio', 50),
    foliosDemanda: req(d.foliosDemanda, 'foliosDemanda', 50),
    foliosCertificado: req(d.foliosCertificado, 'foliosCertificado', 50),
    catastroOficina: req(d.catastroOficina, 'catastroOficina', 100),
    incluirActa: !!d.incluirActa,
  };
  if (!base.incluirActa) {
    return { ...base, actaTexto: '', horaInicio: '', horaFin: '', juez: '', secretarioCargo: '', secretario: '' };
  }
  return {
    ...base,
    actaTexto: req(d.actaTexto, 'actaTexto', 20000),
    horaInicio: req(d.horaInicio, 'horaInicio', 20),
    horaFin: req(d.horaFin, 'horaFin', 20),
    juez: req(d.juez, 'juez', 100),
    secretarioCargo: req(d.secretarioCargo, 'secretarioCargo', 100),
    secretario: req(d.secretario, 'secretario', 100),
  };
}

/** Genera los cinco oficios del registro de la sentencia (y el acta) de un proceso de pertenencia en un .zip. */
export async function oficiosSentencia(radicado: string, datos: DatosSentencia): Promise<void> {
  const proceso = await obtener('civil', radicado);
  if (!esPertenencia(proceso)) throw new ApiError(400, 'El proceso no es de pertenencia');
  const d = validarSentencia(datos);
  const nombres = [...OFICIOS_SENTENCIA.map((o) => o.plantilla), ...(d.incluirActa ? [ACTA_SENTENCIA.plantilla] : [])];
  const [{ generarRegistroSentencia }, ...plantillas] = await Promise.all([
    import('../lib/documentos/sentencia'),
    ...nombres.map((n) => cargarPlantilla(n)),
  ]);
  const bytes = await generarRegistroSentencia(proceso, plantillas, d);
  guardarArchivo(bytes, `oficios-sentencia-${nombreSeguro(proceso.radicado)}.zip`, 'application/zip');
}

/** Datos del oficio de embargo a bancos; mismas reglas que valida la pantalla. */
export function validarOficioBancos(d: DatosOficioBancos): DatosOficioBancos {
  if (!Number.isInteger(d.numero) || d.numero < 1 || d.numero > 99_999) {
    throw new ApiError(400, '"numero" debe ser un número entero entre 1 y 99999');
  }
  if (!partesFecha(d.fechaAuto ?? '')) throw new ApiError(400, '"fechaAuto" debe ser una fecha válida');
  if (!Number.isFinite(d.limite) || d.limite <= 0 || d.limite > 1e13) throw new ApiError(400, '"limite" debe ser un valor mayor que cero');
  const archivo = (d.archivoMemorial ?? '').trim();
  if (archivo === '') throw new ApiError(400, '"archivoMemorial" es obligatorio');
  if (archivo.length > 20) throw new ApiError(400, '"archivoMemorial" no puede superar 20 caracteres');
  if (!Array.isArray(d.entidades) || d.entidades.length === 0) throw new ApiError(400, 'Elige al menos una entidad');
  if (d.entidades.length > 80) throw new ApiError(400, 'No se pueden incluir más de 80 entidades');
  const entidades = d.entidades.map((e) => {
    const nombre = (e.nombre ?? '').trim();
    const correo = (e.correo ?? '').trim();
    if (nombre === '' || nombre.length > 150) throw new ApiError(400, 'Cada entidad necesita un nombre (hasta 150 caracteres)');
    if (!/^\S+@\S+\.\S+$/.test(correo) || correo.length > 200) throw new ApiError(400, `El correo de ${nombre} no es válido`);
    return { nombre, correo };
  });
  return { numero: d.numero, fechaAuto: d.fechaAuto, limite: Math.round(d.limite), archivoMemorial: archivo, entidades };
}

/** Genera el oficio de embargo a los bancos elegidos para un proceso ejecutivo singular y lo descarga (.docx). */
export async function oficioBancos(radicado: string, datos: DatosOficioBancos): Promise<void> {
  const d = validarOficioBancos(datos);
  const proceso = await obtener('civil', radicado);
  if (!esEjecutivoSingular(proceso)) throw new ApiError(400, 'El proceso no es un ejecutivo singular');
  const [{ generarOficioBancos }, plantilla] = await Promise.all([
    import('../lib/documentos/oficio-bancos'),
    cargarPlantilla('oficio-bancos.docx'),
  ]);
  const bytes = await generarOficioBancos(proceso, plantilla, d);
  guardarArchivo(bytes, `oficio-${String(d.numero).padStart(5, '0')}-embargo-bancos-${nombreSeguro(proceso.radicado)}.docx`, MIME_WORD);
}

/** Genera los seis oficios de un proceso de pertenencia y descarga un .zip con ellos. */
export async function oficiosPertenencia(radicado: string, datos: DatosPertenencia): Promise<void> {
  const proceso = await obtener('civil', radicado);
  if (!esPertenencia(proceso)) throw new ApiError(400, 'El proceso no es de pertenencia');
  const d = validarPertenencia(datos, textosPartes(proceso, datos).conDocumentos);
  const [{ generarOficiosPertenencia }, ...plantillas] = await Promise.all([
    import('../lib/documentos/pertenencia'),
    ...OFICIOS_PERTENENCIA.map((o) => cargarPlantilla(o.plantilla)),
  ]);
  const bytes = await generarOficiosPertenencia(proceso, plantillas, d);
  guardarArchivo(bytes, `oficios-pertenencia-${nombreSeguro(proceso.radicado)}.zip`, 'application/zip');
}

export async function oficioCivil(radicado: string, datos: DatosOficio): Promise<void> {
  const d = validarOficio(datos);
  const proceso = await obtener('civil', radicado);
  const [{ generarOficioCivil }, plantilla] = await Promise.all([
    import('../lib/documentos/oficio'),
    cargarPlantilla('oficio-civil.docx'),
  ]);
  const bytes = await generarOficioCivil(proceso, d, plantilla);
  guardarArchivo(
    bytes,
    `oficio-${nombreSeguro(d.numero || 'sin-numero')}-${nombreSeguro(proceso.radicado)}.docx`,
    MIME_WORD,
  );
}

/** Exporta a Excel (un tipo o todos) lo que muestran los filtros, con el mismo formato que la importación. */
export async function exportarAExcel(filtros: Filtros, tipo?: Tipo): Promise<void> {
  const f = filtrosRpc(filtros);
  const porTipo: Partial<Record<Tipo, Proceso[]>> = {};
  for (const t of tipo ? [tipo] : TIPOS) {
    // buscar_procesos devuelve como máximo 200 por llamada: se piden páginas hasta completar el total.
    const items: Proceso[] = [];
    for (;;) {
      const r = await rpc<{ total: number; items: Proceso[] }>('buscar_procesos', {
        p_tipo: t,
        p_filtros: f,
        p_limit: PAGINA_EXPORTACION,
        p_offset: items.length,
      });
      items.push(...r.items);
      if (r.items.length === 0 || items.length >= r.total) break;
    }
    porTipo[t] = items;
  }
  const { generarExcel } = await import('../lib/documentos/excel');
  guardarArchivo(await generarExcel(porTipo), `procesos-${tipo ?? 'todos'}.xlsx`, MIME_EXCEL);
}

/** Lee el Excel en el navegador y lo guarda con importar_procesos (todo o nada; la base valida y comprueba propiedad). */
export async function importarDesdeExcel(archivo: File, modo: ModoImportacion): Promise<ResultadoImportacion> {
  if (archivo.size > MAX_EXCEL_BYTES) throw new ApiError(413, 'El archivo supera el máximo de 20 MB');
  const { leerExcel } = await import('../lib/documentos/excel');
  let leido;
  try {
    leido = await leerExcel(await archivo.arrayBuffer());
  } catch {
    throw new ApiError(400, 'El archivo no es un Excel (.xlsx) válido');
  }
  if (leido.tiposPresentes.length === 0) {
    throw new ApiError(400, 'El Excel no contiene hojas reconocibles (CIVIL, GARANTIAS Y CONOCIMIENTO, TUTELAS)');
  }
  const resumen = await rpc<{ creados: number; actualizados: number; eliminados: number }>('importar_procesos', {
    p_procesos: leido.procesos,
    p_tipos: leido.tiposPresentes,
    p_modo: modo,
  });
  return { modo, hojas: leido.tiposPresentes, ...resumen, errores: leido.errores };
}
