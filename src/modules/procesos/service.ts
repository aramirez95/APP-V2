import type { Db } from '../../db/connection.js';
import { HttpError } from '../../shared/http-error.js';
import {
  DETALLE_TABLAS,
  SIN_ESTADO,
  SIN_CLASIFICACION,
  SIN_JURISDICCION,
  type Parte,
  type Proceso,
  type ProcesoInput,
  type Tipo,
} from './types.js';

type Fila = Omit<Proceso, 'detalle' | 'partes'>;

export interface ResumenImportacion {
  creados: number;
  actualizados: number;
  eliminados: number;
}

export type ModoImportacion = 'upsert' | 'sync' | 'eliminar';

export function buscarId(db: Db, tipo: Tipo, radicado: string): number | undefined {
  const row = db.prepare('SELECT id FROM procesos WHERE tipo = ? AND radicado = ?').get(tipo, radicado) as
    | { id: number }
    | undefined;
  return row?.id;
}

/** Propietario de un proceso: undefined si no existe, null si es anterior a la autenticación. */
export function propietario(db: Db, tipo: Tipo, radicado: string): number | null | undefined {
  const row = db.prepare('SELECT user_id FROM procesos WHERE tipo = ? AND radicado = ?').get(tipo, radicado) as
    | { user_id: number | null }
    | undefined;
  return row?.user_id;
}

/**
 * Lanza 403 si el proceso pertenece a otro usuario. Los procesos sin propietario
 * (anteriores a la autenticación) pueden ser modificados o eliminados por cualquiera.
 */
export function exigirPropietario(
  db: Db,
  tipo: Tipo,
  radicado: string,
  userId: number,
  accion: 'modificar' | 'eliminar',
): void {
  const dueño = propietario(db, tipo, radicado);
  if (dueño !== undefined && dueño !== null && dueño !== userId) {
    throw new HttpError(403, `No puedes ${accion} el proceso ${radicado}: pertenece a otro usuario`);
  }
}

/**
 * Inserta o reemplaza por completo un proceso (campos, detalle y partes).
 * El propietario se fija al crear; al actualizar solo se asigna si el proceso no tenía uno.
 * Modificar un proceso de otro usuario lanza 403.
 */
export function guardarProceso(db: Db, p: ProcesoInput, userId: number): 'creado' | 'actualizado' {
  const existente = buscarId(db, p.tipo, p.radicado);
  let id: number;
  if (existente === undefined) {
    const info = db
      .prepare(
        `INSERT INTO procesos (tipo, radicado, estado, jurisdiccion, clasificacion, subclasificacion, observaciones, user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(p.tipo, p.radicado, p.estado, p.jurisdiccion, p.clasificacion, p.subclasificacion, p.observaciones, userId);
    id = Number(info.lastInsertRowid);
  } else {
    exigirPropietario(db, p.tipo, p.radicado, userId, 'modificar');
    id = existente;
    db.prepare(
      `UPDATE procesos SET estado = ?, jurisdiccion = ?, clasificacion = ?, subclasificacion = ?,
         observaciones = ?, user_id = COALESCE(user_id, ?), updated_at = datetime('now') WHERE id = ?`,
    ).run(p.estado, p.jurisdiccion, p.clasificacion, p.subclasificacion, p.observaciones, userId, id);
  }

  const detalle = DETALLE_TABLAS[p.tipo];
  if (detalle) {
    const cols = detalle.columnas;
    db.prepare(
      `INSERT OR REPLACE INTO ${detalle.tabla} (proceso_id, ${cols.join(', ')})
       VALUES (?, ${cols.map(() => '?').join(', ')})`,
    ).run(id, ...cols.map((c) => p.detalle[c] ?? null));
  }

  db.prepare('DELETE FROM partes WHERE proceso_id = ?').run(id);
  const insertParte = db.prepare(
    `INSERT INTO partes (proceso_id, rol, orden, tipo_identificacion, identificacion, tarjeta_profesional, nombre, telefono, email)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const x of p.partes) {
    insertParte.run(
      id,
      x.rol,
      x.orden,
      x.tipo_identificacion,
      x.identificacion,
      x.tarjeta_profesional,
      x.nombre,
      x.telefono,
      x.email,
    );
  }

  return existente === undefined ? 'creado' : 'actualizado';
}

export function eliminarProceso(db: Db, tipo: Tipo, radicado: string): boolean {
  return db.prepare('DELETE FROM procesos WHERE tipo = ? AND radicado = ?').run(tipo, radicado).changes > 0;
}

function hidratar(db: Db, tipo: Tipo, filas: Fila[]): Proceso[] {
  const partesPorProceso = new Map<number, Parte[]>();
  const detalles = new Map<number, Record<string, string | null>>();
  const def = DETALLE_TABLAS[tipo];

  // Por bloques para no superar el máximo de variables de SQLite en exportaciones grandes.
  for (let i = 0; i < filas.length; i += 500) {
    const ids = filas.slice(i, i + 500).map((f) => f.id);
    const marcas = ids.map(() => '?').join(', ');

    const partes = db
      .prepare(`SELECT * FROM partes WHERE proceso_id IN (${marcas}) ORDER BY proceso_id, id`)
      .all(...ids) as (Parte & { id: number; proceso_id: number })[];
    for (const { id: _id, proceso_id, ...parte } of partes) {
      const lista = partesPorProceso.get(proceso_id) ?? [];
      lista.push(parte);
      partesPorProceso.set(proceso_id, lista);
    }

    if (def) {
      const rows = db
        .prepare(`SELECT * FROM ${def.tabla} WHERE proceso_id IN (${marcas})`)
        .all(...ids) as ({ proceso_id: number } & Record<string, string | null>)[];
      for (const { proceso_id, ...resto } of rows) detalles.set(proceso_id, resto);
    }
  }

  return filas.map((f) => ({
    ...f,
    detalle: detalles.get(f.id) ?? {},
    partes: partesPorProceso.get(f.id) ?? [],
  }));
}

export interface Filtros {
  /** Texto a buscar en radicado y en nombre o identificación de las partes. */
  q?: string;
  /** Estado (sin distinguir mayúsculas); SIN_ESTADO selecciona los vacíos. */
  estado?: string;
  jurisdiccion?: string;
  clasificacion?: string;
  /** Fragmento del radicado (ignora espacios y mayúsculas). */
  radicado?: string;
  /** Fragmento del número de identificación de alguna de las partes (ignora puntos y espacios). */
  identificacion?: string;
  /** Fragmento del nombre de alguna de las partes. */
  nombre?: string;
  /** Solo procesos de este usuario. */
  userId?: number;
}

export interface Paginacion {
  limit?: number;
  offset?: number;
}

const minusculas = (s: string) => s.trim().toLocaleLowerCase('es');

function construirWhere(tipo: Tipo, f: Filtros): { where: string; params: (string | number)[] } {
  const cond = ['tipo = ?'];
  const params: (string | number)[] = [tipo];

  const campoVacio = (campo: 'estado' | 'jurisdiccion' | 'clasificacion', valor: string | undefined, sinValor: string) => {
    if (valor === undefined || valor.trim() === '') return;
    if (minusculas(valor) === minusculas(sinValor)) {
      cond.push(`(${campo} IS NULL OR TRIM(${campo}) = '')`);
    } else {
      cond.push(`lower_es(TRIM(${campo})) = ?`);
      params.push(minusculas(valor));
    }
  };
  campoVacio('estado', f.estado, SIN_ESTADO);
  campoVacio('jurisdiccion', f.jurisdiccion, SIN_JURISDICCION);
  campoVacio('clasificacion', f.clasificacion, SIN_CLASIFICACION);

  const sinEspacios = (s: string) => minusculas(s).replace(/\s+/g, '');
  const soloDigitos = (s: string) => minusculas(s).replace(/[\s.,]/g, '');
  if (f.radicado !== undefined && f.radicado.trim() !== '') {
    cond.push(`instr(replace(lower_es(radicado), ' ', ''), ?) > 0`);
    params.push(sinEspacios(f.radicado));
  }
  if (f.identificacion !== undefined && f.identificacion.trim() !== '') {
    cond.push(`EXISTS (SELECT 1 FROM partes pa WHERE pa.proceso_id = procesos.id
      AND instr(replace(replace(replace(lower_es(pa.identificacion), '.', ''), ',', ''), ' ', ''), ?) > 0)`);
    params.push(soloDigitos(f.identificacion));
  }
  if (f.nombre !== undefined && f.nombre.trim() !== '') {
    cond.push(`EXISTS (SELECT 1 FROM partes pa WHERE pa.proceso_id = procesos.id
      AND instr(lower_es(pa.nombre), ?) > 0)`);
    params.push(minusculas(f.nombre));
  }

  if (f.q !== undefined && f.q.trim() !== '') {
    const q = minusculas(f.q);
    cond.push(`(instr(lower_es(radicado), ?) > 0 OR EXISTS (
      SELECT 1 FROM partes pa WHERE pa.proceso_id = procesos.id
        AND (instr(lower_es(pa.nombre), ?) > 0 OR instr(lower_es(pa.identificacion), ?) > 0)))`);
    params.push(q, q, q);
  }
  if (f.userId !== undefined) {
    cond.push('user_id = ?');
    params.push(f.userId);
  }
  return { where: cond.join(' AND '), params };
}

export function listarPorTipo(
  db: Db,
  tipo: Tipo,
  filtros: Filtros = {},
  { limit, offset }: Paginacion = {},
): { total: number; items: Proceso[] } {
  const { where, params } = construirWhere(tipo, filtros);
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM procesos WHERE ${where}`).get(...params) as { n: number }).n;
  const filas = db
    .prepare(`SELECT * FROM procesos WHERE ${where} ORDER BY radicado LIMIT ? OFFSET ?`)
    .all(...params, limit ?? -1, offset ?? 0) as Fila[];
  return { total, items: hidratar(db, tipo, filas) };
}

export function obtenerProceso(db: Db, tipo: Tipo, radicado: string): Proceso | undefined {
  const fila = db.prepare('SELECT * FROM procesos WHERE tipo = ? AND radicado = ?').get(tipo, radicado) as
    | Fila
    | undefined;
  return fila ? hidratar(db, tipo, [fila])[0] : undefined;
}

export function importar(
  db: Db,
  procesos: ProcesoInput[],
  tiposPresentes: Tipo[],
  modo: ModoImportacion,
  userId: number,
): ResumenImportacion {
  const resumen: ResumenImportacion = { creados: 0, actualizados: 0, eliminados: 0 };

  db.transaction(() => {
    if (modo === 'eliminar') {
      // Todo o nada: si alguno es de otro usuario se lanza 403 y la transacción se revierte.
      for (const p of procesos) {
        exigirPropietario(db, p.tipo, p.radicado, userId, 'eliminar');
        if (eliminarProceso(db, p.tipo, p.radicado)) resumen.eliminados++;
      }
      return;
    }

    for (const p of procesos) {
      if (guardarProceso(db, p, userId) === 'creado') resumen.creados++;
      else resumen.actualizados++;
    }

    if (modo === 'sync') {
      for (const tipo of tiposPresentes) {
        const enArchivo = new Set(procesos.filter((p) => p.tipo === tipo).map((p) => p.radicado));
        // La sincronización solo puede afectar a los procesos del propio usuario.
        const enDb = db.prepare('SELECT radicado FROM procesos WHERE tipo = ? AND user_id = ?').all(tipo, userId) as {
          radicado: string;
        }[];
        for (const { radicado } of enDb) {
          if (!enArchivo.has(radicado) && eliminarProceso(db, tipo, radicado)) resumen.eliminados++;
        }
      }
    }
  })();

  return resumen;
}
