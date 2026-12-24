import type { Proceso } from './modelo';
import { partesFecha } from './texto-pertenencia';

// Oficio de embargo a bancos de un proceso ejecutivo singular. Va aparte de oficio-bancos.ts para poder usarlo
// en la pantalla sin cargar JSZip.

export interface EntidadOficio {
  nombre: string;
  /** Correo al que se comunica la medida. */
  correo: string;
}

export interface DatosOficioBancos {
  /** Número del oficio (se escribe con cinco cifras). */
  numero: number;
  /** Fecha del auto que decretó la medida, AAAA-MM-DD. */
  fechaAuto: string;
  /** Límite de la medida cautelar, en pesos. */
  limite: number;
  /** Número del archivo digital donde está el memorial con las entidades (p. ej. "004"). */
  archivoMemorial: string;
  entidades: EntidadOficio[];
}

const plano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Procesos civiles ejecutivos de subclasificación singular. */
export function esEjecutivoSingular(p: Pick<Proceso, 'tipo' | 'clasificacion' | 'subclasificacion'>): boolean {
  const t = plano(`${p.clasificacion ?? ''} ${p.subclasificacion ?? ''}`);
  return p.tipo === 'civil' && t.includes('ejecutivo') && t.includes('singular');
}

/** 14500000 → "$14.500.000". */
export function pesos(n: number): string {
  return `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/** Radicado como se escribe en este oficio: 2587540890012026 00181 00. */
export function radicadoEjecutivo(radicado: string): string {
  const d = radicado.replace(/\s+/g, '');
  if (!/^\d{21}(\d{2})?$/.test(d)) return radicado.trim();
  return `${d.slice(0, 16)} ${d.slice(16, 21)} ${d.slice(21) || '00'}`;
}

/** "C.C." para cédula (o sin tipo); el resto de documentos (NIT…) tal cual. */
function etiqueta(tipo: string | null): string {
  const t = plano((tipo ?? '').trim());
  return t === '' || t === 'cedula' || t === 'cc' ? 'C.C.' : (tipo ?? '').trim();
}

const unir = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

/** Textos de los marcadores del oficio (sin los bancos, que se escriben aparte). */
export function valoresOficioBancos(proceso: Proceso, d: DatosOficioBancos, hoy: Date): Record<string, string> {
  const con = (rol: string) => proceso.partes.filter((p) => p.rol === rol && (p.nombre ?? '').trim() !== '');
  const linea = (p: Proceso['partes'][number]) =>
    `${p.nombre!.trim()}${(p.identificacion ?? '').trim() ? ` ${etiqueta(p.tipo_identificacion)} ${p.identificacion!.trim()}` : ''}`;
  const demandantes = con('demandante').map(linea);
  const ejecutados = con('demandado');
  const f = partesFecha(d.fechaAuto);
  if (!f) throw new RangeError(`Fecha inválida: ${d.fechaAuto}`);
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return {
    oficio: String(d.numero).padStart(5, '0'),
    fecha: `${hoy.getDate()} de ${meses[hoy.getMonth()]} de ${hoy.getFullYear()}`,
    radicado: radicadoEjecutivo(proceso.radicado),
    demandante: demandantes.length ? demandantes.join(' y ') : '(sin registrar)',
    demandados: ejecutados.length ? ejecutados.map(linea).join('\n') : '(sin registrar)',
    ejecutado: ejecutados.length ? unir(ejecutados.map((p) => p.nombre!.trim())) : '(sin registrar)',
    ejecutado_doc: unir(
      ejecutados.filter((p) => (p.identificacion ?? '').trim() !== '').map((p) => `${etiqueta(p.tipo_identificacion)} ${p.identificacion!.trim()}`),
    ) || '(sin registrar)',
    fecha_auto: `${String(f.d).padStart(2, '0')}/${String(f.m).padStart(2, '0')}/${f.a}`,
    limite: pesos(d.limite),
    archivo_memorial: d.archivoMemorial.trim(),
  };
}
