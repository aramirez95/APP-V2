import ExcelJS from 'exceljs';
import {
  DETALLE_TABLAS,
  normalizarRadicado,
  type Parte,
  type ParteCampo,
  type Proceso,
  type ProcesoInput,
  type Tipo,
} from './modelo';

const CAMPOS_5: ParteCampo[] = ['tipo_identificacion', 'identificacion', 'nombre', 'telefono', 'email'];
const CAMPOS_6: ParteCampo[] = [
  'tipo_identificacion',
  'identificacion',
  'tarjeta_profesional',
  'nombre',
  'telefono',
  'email',
];

interface GrupoParte {
  rol: string;
  orden: number;
  col: number;
  campos: ParteCampo[];
}

interface HojaSpec {
  tipo: Tipo;
  /** Prefijo (en mayúsculas, sin espacios sobrantes) con el que se reconoce la hoja. */
  nombre: string;
  columnas: {
    radicado: number;
    estado: number;
    jurisdiccion: number;
    clasificacion: number;
    subclasificacion: number;
    observaciones: number;
  };
  detalle: Record<string, number>;
  partes: GrupoParte[];
}

// Posiciones de columna (1 = A) según la plantilla "TABLA REGISTROS APP nueva.xlsx".
const SPECS: HojaSpec[] = [
  {
    tipo: 'civil',
    nombre: 'CIVIL',
    columnas: { radicado: 1, estado: 2, jurisdiccion: 3, clasificacion: 4, subclasificacion: 6, observaciones: 37 },
    detalle: {
      auto_seguir_adelante: 5,
      sin_acta_audiencia: 38,
      para_entrar_despacho: 39,
      actuacion_pendiente_secretaria: 40,
      posible_desistimiento_tacito: 41,
      al_despacho: 42,
    },
    partes: [
      { rol: 'demandante', orden: 1, col: 7, campos: CAMPOS_5 },
      { rol: 'demandante', orden: 2, col: 12, campos: CAMPOS_5 },
      { rol: 'demandante', orden: 3, col: 17, campos: CAMPOS_5 },
      { rol: 'demandado', orden: 1, col: 22, campos: CAMPOS_5 },
      { rol: 'demandado', orden: 2, col: 27, campos: CAMPOS_5 },
      { rol: 'demandado', orden: 3, col: 32, campos: CAMPOS_5 },
    ],
  },
  {
    tipo: 'penal',
    nombre: 'GARANTIAS',
    columnas: { radicado: 1, estado: 2, jurisdiccion: 3, clasificacion: 4, subclasificacion: 5, observaciones: 36 },
    detalle: {
      radicado_noticia: 6,
      delito: 7,
      denunciado: 8,
      actas_pendientes: 37,
      audiencia_pendiente: 38,
    },
    partes: [
      { rol: 'denunciante', orden: 1, col: 9, campos: CAMPOS_5 },
      { rol: 'victima', orden: 1, col: 14, campos: CAMPOS_5 },
      { rol: 'apoderado_victima', orden: 1, col: 19, campos: CAMPOS_6 },
      { rol: 'procesado', orden: 1, col: 25, campos: CAMPOS_5 },
      { rol: 'apoderado_procesado', orden: 1, col: 30, campos: CAMPOS_6 },
    ],
  },
  {
    tipo: 'tutela',
    nombre: 'TUTELAS',
    columnas: { radicado: 1, estado: 2, jurisdiccion: 3, clasificacion: 4, subclasificacion: 5, observaciones: 16 },
    detalle: {},
    partes: [
      { rol: 'accionante', orden: 1, col: 6, campos: CAMPOS_5 },
      { rol: 'accionado', orden: 1, col: 11, campos: CAMPOS_5 },
    ],
  },
];

export interface ErrorFila {
  hoja: string;
  fila: number;
  mensaje: string;
}

export interface ResultadoExcel {
  procesos: ProcesoInput[];
  /** Tipos cuya hoja estaba presente en el archivo. */
  tiposPresentes: Tipo[];
  errores: ErrorFila[];
}

function textoCelda(value: ExcelJS.CellValue): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return textoCelda(value.richText.map((r) => r.text).join(''));
    if ('result' in value) return textoCelda(value.result as ExcelJS.CellValue);
    if ('text' in value) return textoCelda(value.text as ExcelJS.CellValue);
    if ('error' in value) return null;
    return null;
  }
  const s = String(value).trim();
  return s === '' ? null : s;
}

function normalizarNombreHoja(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toUpperCase();
}

export async function leerExcel(buffer: ArrayBuffer | Uint8Array): Promise<ResultadoExcel> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);

  const resultado: ResultadoExcel = { procesos: [], tiposPresentes: [], errores: [] };

  for (const spec of SPECS) {
    const ws = wb.worksheets.find((w) => normalizarNombreHoja(w.name).startsWith(spec.nombre));
    if (!ws) continue;
    resultado.tiposPresentes.push(spec.tipo);

    const vistos = new Set<string>();
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const cell = (col: number) => textoCelda(row.getCell(col).value);

      const radicadoRaw = cell(spec.columnas.radicado);
      if (!radicadoRaw) {
        const hayDatos = Array.from({ length: ws.columnCount }, (_, i) => cell(i + 1)).some((v) => v !== null);
        if (hayDatos) resultado.errores.push({ hoja: ws.name.trim(), fila: r, mensaje: 'Fila sin radicado' });
        continue;
      }
      const radicado = normalizarRadicado(radicadoRaw);
      if (vistos.has(radicado)) {
        resultado.errores.push({ hoja: ws.name.trim(), fila: r, mensaje: `Radicado duplicado: ${radicado}` });
        continue;
      }
      vistos.add(radicado);

      const partes: Parte[] = [];
      for (const g of spec.partes) {
        const valores = g.campos.map((_, i) => cell(g.col + i));
        if (valores.every((v) => v === null)) continue;
        const parte = {
          rol: g.rol,
          orden: g.orden,
          tipo_identificacion: null,
          identificacion: null,
          tarjeta_profesional: null,
          nombre: null,
          telefono: null,
          email: null,
        } as Parte;
        g.campos.forEach((campo, i) => {
          parte[campo] = valores[i] ?? null;
        });
        partes.push(parte);
      }

      const detalle: Record<string, string | null> = {};
      for (const [campo, col] of Object.entries(spec.detalle)) detalle[campo] = cell(col);

      resultado.procesos.push({
        tipo: spec.tipo,
        radicado,
        estado: cell(spec.columnas.estado),
        jurisdiccion: cell(spec.columnas.jurisdiccion),
        clasificacion: cell(spec.columnas.clasificacion),
        subclasificacion: cell(spec.columnas.subclasificacion),
        observaciones: cell(spec.columnas.observaciones),
        detalle,
        partes,
      });
    }
  }

  // Garantía de coherencia con el esquema de detalle.
  for (const p of resultado.procesos) {
    const permitido = DETALLE_TABLAS[p.tipo]?.columnas ?? [];
    for (const k of Object.keys(p.detalle)) if (!permitido.includes(k)) delete p.detalle[k];
  }

  return resultado;
}

const NOMBRES_HOJA: Record<Tipo, string> = {
  civil: 'CIVIL',
  penal: 'GARANTIAS Y CONOCIMIENTO',
  tutela: 'TUTELAS',
};

/**
 * Genera un .xlsx con la misma disposición de columnas que lee leerExcel,
 * de modo que lo exportado se puede volver a importar sin cambios.
 */
export async function generarExcel(porTipo: Partial<Record<Tipo, Proceso[]>>): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();

  for (const spec of SPECS) {
    const procesos = porTipo[spec.tipo];
    if (!procesos) continue;
    const ws = wb.addWorksheet(NOMBRES_HOJA[spec.tipo]);

    const columnas = new Map<number, { titulo: string; valor: (p: Proceso) => string | null }>();
    const c = spec.columnas;
    columnas.set(c.radicado, { titulo: 'RADICADO', valor: (p) => p.radicado });
    columnas.set(c.estado, { titulo: 'ESTADO', valor: (p) => p.estado });
    columnas.set(c.jurisdiccion, { titulo: 'JURISDICCIÓN', valor: (p) => p.jurisdiccion });
    columnas.set(c.clasificacion, { titulo: 'CLASIFICACIÓN', valor: (p) => p.clasificacion });
    columnas.set(c.subclasificacion, { titulo: 'SUBCLASIFICACIÓN', valor: (p) => p.subclasificacion });
    columnas.set(c.observaciones, { titulo: 'OBSERVACIONES', valor: (p) => p.observaciones });
    for (const [campo, col] of Object.entries(spec.detalle)) {
      columnas.set(col, { titulo: campo.replace(/_/g, ' ').toUpperCase(), valor: (p) => p.detalle[campo] ?? null });
    }
    for (const g of spec.partes) {
      g.campos.forEach((campo, i) => {
        columnas.set(g.col + i, {
          titulo: `${g.rol} ${g.orden} ${campo}`.replace(/_/g, ' ').toUpperCase(),
          valor: (p) => p.partes.find((x) => x.rol === g.rol && x.orden === g.orden)?.[campo] ?? null,
        });
      });
    }

    const ancho = Math.max(...columnas.keys());
    const cabecera = ws.getRow(1);
    for (const [col, def] of columnas) cabecera.getCell(col).value = def.titulo;
    cabecera.font = { bold: true };
    cabecera.commit();

    procesos.forEach((p, i) => {
      const fila = ws.getRow(i + 2);
      for (const [col, def] of columnas) {
        const v = def.valor(p);
        if (v !== null) fila.getCell(col).value = v;
      }
      fila.commit();
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.columns = Array.from({ length: ancho }, (_, i) => ({ width: i === 0 ? 26 : 18 }));
  }

  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}
