import type { Proceso } from './modelo';
import { fechasAuto, partesFecha, textosPartes } from './texto-pertenencia';

// Texto de los oficios y el acta del registro de la sentencia de pertenencia. Va aparte de sentencia.ts para
// poder usarlo en la pantalla sin cargar JSZip.

export interface DatosSentencia {
  /** Número del primer oficio; los demás siguen en orden. */
  primerOficio: number;
  /** Fecha de la sentencia (y de la audiencia), AAAA-MM-DD. */
  fechaSentencia: string;
  /** Parte resolutiva de la sentencia, tal como se transcribe en los oficios. */
  sentenciaTexto: string;
  /** Cédula del demandante: ciudad de expedición (opcional). */
  expedicion: string;
  /** Predio de mayor extensión: FMI y descripción («denominado finca … ubicado en …»). */
  fmiMayor: string;
  predioMayor: string;
  linderosMayor: string;
  linderosMenor: string;
  /** Oficio con el que se inscribió la demanda (número y fecha), que se cita y se anexa. */
  inscripcionOficio: string;
  fechaInscripcion: string;
  foliosDemanda: string;
  foliosCertificado: string;
  catastroOficina: string;
  /** Acta de la audiencia: se incluye solo si `incluirActa`. */
  incluirActa: boolean;
  actaTexto: string;
  horaInicio: string;
  horaFin: string;
  juez: string;
  secretarioCargo: string;
  secretario: string;
}

/** Los cinco oficios, en orden de numeración, y el acta. */
export const OFICIOS_SENTENCIA = [
  { plantilla: 'sentencia-1-orip-cancela.docx', nombre: 'ORIP Facatativa Cancela inscripcion demanda' },
  { plantilla: 'sentencia-2-orip-inscribe.docx', nombre: 'ORIP Facatativa Inscripcion sentencia' },
  { plantilla: 'sentencia-3-orip-apertura.docx', nombre: 'ORIP Facatativa Apertura folio' },
  { plantilla: 'sentencia-4-igac.docx', nombre: 'IGAC Nueva cedula catastral' },
  { plantilla: 'sentencia-5-catastro.docx', nombre: 'Oficina de Catastro Nueva cedula catastral' },
] as const;
export const ACTA_SENTENCIA = { plantilla: 'sentencia-acta.docx', nombre: 'Acta audiencia instruccion y juzgamiento' } as const;

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "4 de marzo de 2020" y "4/03/2020" (sin cero a la izquierda en el día, como en los oficios). */
export function fechaCorrida(iso: string): { larga: string; corta: string } {
  const f = partesFecha(iso);
  if (!f) throw new RangeError(`Fecha inválida: ${iso}`);
  return {
    larga: `${f.d} de ${MESES[f.m - 1]} de ${f.a}`,
    corta: `${f.d}/${String(f.m).padStart(2, '0')}/${f.a}`,
  };
}

/** Radicado como lo escriben estos oficios: 25 875 40 89 001 2017 00135 00 (y sin la instancia en el acta). */
export function radicadoSentencia(radicado: string, conInstancia = true): string {
  const d = radicado.replace(/\s+/g, '');
  if (!/^\d{21}(\d{2})?$/.test(d)) return radicado.trim();
  const base = `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)} ${d.slice(9, 12)} ${d.slice(12, 16)} ${d.slice(16, 21)}`;
  return conInstancia ? `${base} ${d.slice(21) || '00'}` : base;
}

/** "14:35" → "2:35 p.m."; "09:00" → "9:00 a.m."; otra cosa, tal cual. */
export function horaCorrida(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm.trim();
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'a.m.' : 'p.m.'}`;
}

/** Textos de los marcadores de las plantillas (todos menos el número del oficio). */
export function valoresSentencia(proceso: Proceso, d: DatosSentencia, hoy: Date): Record<string, string> {
  const con = (rol: string) => proceso.partes.filter((p) => p.rol === rol && (p.nombre ?? '').trim() !== '');
  const t = textosPartes(proceso, { expedicion: '', identificada: '' });
  const dem = con('demandante');
  // En estos oficios la cédula se escribe "C.C. 79.135.181 de Bogotá".
  const docs = dem
    .filter((p) => (p.identificacion ?? '').trim() !== '')
    .map((p) => {
      const tipo = (p.tipo_identificacion ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
      const etiqueta = tipo === '' || tipo === 'cedula' || tipo === 'cc' ? 'C.C.' : p.tipo_identificacion!.trim();
      return `${etiqueta} ${p.identificacion!.trim()}${d.expedicion.trim() ? ` de ${d.expedicion.trim()}` : ''}`;
    });
  const dos = con('demandado').map((p) => p.nombre!.trim());
  const hoyIso = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
  const s = fechaCorrida(d.fechaSentencia);
  const i = fechaCorrida(d.fechaInscripcion);
  const unir = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);
  return {
    fecha_oficio: fechasAuto(hoyIso).letras,
    radicado: radicadoSentencia(proceso.radicado),
    radicado_acta: radicadoSentencia(proceso.radicado, false),
    demandante: t.demandante,
    demandante_doc: unir(docs),
    demandados: dos.length ? dos.join('\n') : '(sin registrar)',
    demandados_linea: dos.length ? unir(dos) : '(sin registrar)',
    sentencia_larga: s.larga,
    sentencia_corta: s.corta,
    sentencia_texto: d.sentenciaTexto.trim(),
    fmi_mayor: d.fmiMayor.trim(),
    predio_mayor: d.predioMayor.trim(),
    linderos_mayor: d.linderosMayor.trim(),
    linderos_menor: d.linderosMenor.trim(),
    inscripcion_oficio: d.inscripcionOficio.trim(),
    inscripcion_larga: i.larga,
    inscripcion_corta: i.corta,
    folios_demanda: d.foliosDemanda.trim(),
    folios_certificado: d.foliosCertificado.trim(),
    catastro_oficina: d.catastroOficina.trim(),
    acta_texto: d.actaTexto.trim(),
    hora_inicio: horaCorrida(d.horaInicio),
    hora_fin: horaCorrida(d.horaFin),
    juez: d.juez.trim(),
    secretario_cargo: d.secretarioCargo.trim(),
    secretario: d.secretario.trim(),
  };
}
