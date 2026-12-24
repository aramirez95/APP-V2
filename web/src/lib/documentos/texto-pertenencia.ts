import type { Parte, Proceso } from './modelo';

// Texto de los oficios de pertenencia. Va aparte de pertenencia.ts para poder usarlo en la pantalla
// (botón y validación) sin cargar JSZip.

export const IDENTIFICADA = ['identificada', 'identificado', 'identificadas', 'identificados'] as const;
export type Identificada = (typeof IDENTIFICADA)[number];

export interface DatosPertenencia {
  /** Número del primer oficio; los demás siguen en orden (p. ej. 387 a 392). */
  primerOficio: number;
  /** Fecha del auto admisorio, AAAA-MM-DD. */
  fechaAuto: string;
  /** Folio de matrícula inmobiliaria, p. ej. "156-118914". */
  fmi: string;
  /** Ciudad de expedición de la cédula del demandante (opcional), p. ej. "Bogotá". */
  expedicion: string;
  /** Cómo se redacta «identificada con…» (según el género y número de los demandantes). */
  identificada: Identificada | '';
}

/** Los seis oficios, en orden de numeración: plantilla y nombre del archivo que se entrega. */
export const OFICIOS_PERTENENCIA = [
  { plantilla: 'pertenencia-1-ant.docx', nombre: 'Agencia Nacional de Tierras' },
  { plantilla: 'pertenencia-2-uariv.docx', nombre: 'Unidad de Victimas' },
  { plantilla: 'pertenencia-3-snr.docx', nombre: 'Superintendencia de Notariado y Registro' },
  { plantilla: 'pertenencia-4-igac.docx', nombre: 'IGAC' },
  { plantilla: 'pertenencia-5-catastro.docx', nombre: 'Agencia Catastral' },
  { plantilla: 'pertenencia-6-orip.docx', nombre: 'ORIP Facatativa' },
] as const;

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Procesos civiles cuya subclasificación es Pertenencia (sin importar mayúsculas ni tildes). */
export function esPertenencia(p: Pick<Proceso, 'tipo' | 'subclasificacion'>): boolean {
  return p.tipo === 'civil' && sinTildes(p.subclasificacion ?? '').includes('pertenencia');
}

const UNIDADES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce',
  'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós',
  'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos',
  'ochocientos', 'novecientos'];

/** Número entero de 0 a 9999 en letras (minúsculas): 26 → "veintiséis", 2026 → "dos mil veintiséis". */
export function numeroEnLetras(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 9999) throw new RangeError(`Número fuera de rango: ${n}`);
  if (n < 30) return UNIDADES[n]!;
  if (n < 100) {
    const d = Math.floor(n / 10), u = n % 10;
    return u === 0 ? DECENAS[d]! : `${DECENAS[d]} y ${UNIDADES[u]}`;
  }
  if (n === 100) return 'cien';
  if (n < 1000) {
    const resto = n % 100;
    return `${CENTENAS[Math.floor(n / 100)]}${resto ? ` ${numeroEnLetras(resto)}` : ''}`;
  }
  const miles = Math.floor(n / 1000), resto = n % 1000;
  const m = miles === 1 ? 'mil' : `${numeroEnLetras(miles)} mil`;
  return `${m}${resto ? ` ${numeroEnLetras(resto)}` : ''}`;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Descompone AAAA-MM-DD; null si no es una fecha real. */
export function partesFecha(iso: string): { d: number; m: number; a: number } | null {
  const mm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!mm) return null;
  const a = Number(mm[1]), m = Number(mm[2]), d = Number(mm[3]);
  const f = new Date(a, m - 1, d);
  return f.getFullYear() === a && f.getMonth() === m - 1 && f.getDate() === d ? { d, m, a } : null;
}

/** Las tres formas en que los oficios escriben la fecha del auto. */
export function fechasAuto(iso: string): { letras: string; corta: string; larga: string } {
  const f = partesFecha(iso);
  if (!f) throw new RangeError(`Fecha inválida: ${iso}`);
  const dd = String(f.d).padStart(2, '0');
  return {
    letras: `${f.d === 1 ? 'primero' : numeroEnLetras(f.d)} (${f.d}) de ${MESES[f.m - 1]} de ${numeroEnLetras(f.a)} (${f.a})`,
    corta: `${dd}/${String(f.m).padStart(2, '0')}/${f.a}`,
    larga: `${dd} de ${MESES[f.m - 1]} del ${f.a}`,
  };
}

/** Radicado como lo escriben los oficios: 25875 40 89 001 2025 00001 00 (21 o 23 dígitos); otro formato, tal cual. */
export function radicadoOficio(radicado: string): string {
  const d = radicado.replace(/\s+/g, '');
  if (!/^\d{21}(\d{2})?$/.test(d)) return radicado.trim();
  return `${d.slice(0, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)} ${d.slice(9, 12)} ${d.slice(12, 16)} ${d.slice(16, 21)} ${d.slice(21) || '00'}`;
}

const unir = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

/** "C.C 35.507.065" (las cédulas se escriben así en los oficios); otros documentos con su tipo (NIT, …). */
function documento(p: Parte): string {
  const id = (p.identificacion ?? '').trim();
  const t = sinTildes(p.tipo_identificacion ?? '').trim();
  return `${t === '' || t === 'cedula' || t === 'cc' ? 'C.C' : (p.tipo_identificacion ?? '').trim()} ${id}`;
}

export interface TextosPartes {
  demandante: string;
  demandanteDoc: string;
  demandados: string;
  /** "demandante X, identificada con la C.C N expedida en Y, y como demandados Z" */
  clausula: string;
  nDemandantes: number;
  /** Hay documentos de identidad de los demandantes (entonces hace falta «identificada»). */
  conDocumentos: boolean;
}

export function textosPartes(proceso: Proceso, datos: Pick<DatosPertenencia, 'expedicion' | 'identificada'>): TextosPartes {
  const con = (rol: string) => proceso.partes.filter((p) => p.rol === rol && (p.nombre ?? '').trim() !== '');
  const dem = con('demandante');
  const dos = con('demandado');
  const nombres = (xs: Parte[]) => unir(xs.map((p) => p.nombre!.trim()));
  const docs = dem.filter((p) => (p.identificacion ?? '').trim() !== '').map(documento);
  const demandante = dem.length ? nombres(dem) : '(sin registrar)';
  const demandados = dos.length ? nombres(dos) : '(sin registrar)';
  const colectivo = dos.length > 1 || /herederos|personas|\sy\s/i.test(demandados);
  const plural = dem.length > 1;
  const ident =
    docs.length > 0
      ? `, ${datos.identificada || (plural ? 'identificados' : 'identificada')} con ${docs.length === 1 && docs[0]!.startsWith('C.C') ? `la ${docs[0]}` : unir(docs)}` +
        (datos.expedicion.trim() ? ` expedid${plural ? 'as' : 'a'} en ${datos.expedicion.trim()}` : '')
      : '';
  return {
    demandante,
    demandanteDoc: unir(docs),
    demandados,
    clausula: `${plural ? 'demandantes' : 'demandante'} ${demandante}${ident}, y como ${colectivo ? 'demandados' : 'demandado'} ${demandados}`,
    nDemandantes: dem.length,
    conDocumentos: docs.length > 0,
  };
}
