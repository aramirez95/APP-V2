import type { Db } from '../../db/connection.js';
import { HttpError } from '../../shared/http-error.js';
import {
  DETALLE_TABLAS,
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

/** Lanza 403 si el proceso existe y no pertenece al usuario. */
export function exigirPropietario(db: Db, tipo: Tipo, radicado: string, userId: number): void {
  const dueño = propietario(db, tipo, radicado);
  if (dueño !== undefined && dueño !== userId) {
    throw new HttpError(403, `No puedes eliminar el proceso ${radicado}: pertenece a otro usuario`);
  }
}

/**
 * Inserta o reemplaza por completo un proceso (campos, detalle y partes).
 * El propietario se fija al crear y no cambia al actualizar.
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
    id = existente;
    db.prepare(
      `UPDATE procesos SET estado = ?, jurisdiccion = ?, clasificacion = ?, subclasificacion = ?,
         observaciones = ?, updated_at = datetime('now') WHERE id = ?`,
    ).run(p.estado, p.jurisdiccion, p.clasificacion, p.subclasificacion, p.observaciones, id);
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
  if (filas.length === 0) return [];

  const partesPorProceso = new Map<number, Parte[]>();
  const partes = db
    .prepare(
      `SELECT pa.* FROM partes pa JOIN procesos p ON p.id = pa.proceso_id
       WHERE p.tipo = ? ORDER BY pa.proceso_id, pa.id`,
    )
    .all(tipo) as (Parte & { id: number; proceso_id: number })[];
  for (const { id: _id, proceso_id, ...parte } of partes) {
    const lista = partesPorProceso.get(proceso_id) ?? [];
    lista.push(parte);
    partesPorProceso.set(proceso_id, lista);
  }

  const detalles = new Map<number, Record<string, string | null>>();
  const def = DETALLE_TABLAS[tipo];
  if (def) {
    const rows = db.prepare(`SELECT * FROM ${def.tabla}`).all() as ({ proceso_id: number } & Record<
      string,
      string | null
    >)[];
    for (const { proceso_id, ...resto } of rows) detalles.set(proceso_id, resto);
  }

  return filas.map((f) => ({
    ...f,
    detalle: detalles.get(f.id) ?? {},
    partes: partesPorProceso.get(f.id) ?? [],
  }));
}

export function listarPorTipo(
  db: Db,
  tipo: Tipo,
  opts: { limit?: number; offset?: number } = {},
): { total: number; items: Proceso[] } {
  const total = (db.prepare('SELECT COUNT(*) AS n FROM procesos WHERE tipo = ?').get(tipo) as { n: number }).n;
  const limit = opts.limit ?? -1;
  const filas = db
    .prepare('SELECT * FROM procesos WHERE tipo = ? ORDER BY radicado LIMIT ? OFFSET ?')
    .all(tipo, limit, opts.offset ?? 0) as Fila[];
  const todos = hidratar(db, tipo, filas);
  return { total, items: todos };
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
        exigirPropietario(db, p.tipo, p.radicado, userId);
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
