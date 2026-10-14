import { Router, type Request } from 'express';
import multer from 'multer';
import type { Db } from '../../db/connection.js';
import { HttpError } from '../../shared/http-error.js';
import { leerExcel } from './excel.js';
import {
  eliminarProceso,
  exigirPropietario,
  guardarProceso,
  importar,
  listarPorTipo,
  obtenerProceso,
  buscarId,
  type ModoImportacion,
} from './service.js';
import { TIPOS, isTipo, normalizarRadicado, type Tipo } from './types.js';
import { parseProcesoBody, parseRadicados } from './validation.js';

const MODOS: readonly ModoImportacion[] = ['upsert', 'sync', 'eliminar'];

function tipoDe(req: Request): Tipo {
  const tipo = req.params.tipo;
  if (typeof tipo !== 'string' || !isTipo(tipo)) {
    throw new HttpError(404, `Tipo de proceso desconocido; válidos: ${TIPOS.join(', ')}`);
  }
  return tipo;
}

function usuarioId(req: Request): number {
  if (!req.user) throw new HttpError(401, 'Token requerido');
  return req.user.id;
}

function radicadoDe(req: Request): string {
  return normalizarRadicado(String(req.params.radicado));
}

export function procesosRouter(db: Db): Router {
  const router = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

  // Todos los procesos agrupados por tipo.
  router.get('/', (_req, res) => {
    const out: Record<string, unknown> = {};
    for (const tipo of TIPOS) out[tipo] = listarPorTipo(db, tipo);
    res.json(out);
  });

  // Importación masiva desde Excel (campo multipart "archivo").
  router.post('/importar', upload.single('archivo'), async (req, res) => {
    const modo = (req.query.modo ?? 'upsert') as ModoImportacion;
    if (!MODOS.includes(modo)) throw new HttpError(400, `"modo" debe ser uno de: ${MODOS.join(', ')}`);
    if (!req.file) throw new HttpError(400, 'Adjunta el Excel en el campo "archivo"');

    let leido;
    try {
      leido = await leerExcel(req.file.buffer);
    } catch {
      throw new HttpError(400, 'El archivo no es un Excel (.xlsx) válido');
    }
    if (leido.tiposPresentes.length === 0) {
      throw new HttpError(400, 'El Excel no contiene hojas reconocibles (CIVIL, GARANTIAS Y CONOCIMIENTO, TUTELAS)');
    }

    const resumen = importar(db, leido.procesos, leido.tiposPresentes, modo, usuarioId(req));
    res.json({ modo, hojas: leido.tiposPresentes, ...resumen, errores: leido.errores });
  });

  router.get('/:tipo', (req, res) => {
    const tipo = tipoDe(req);
    const limit = req.query.limit === undefined ? undefined : Number(req.query.limit);
    const offset = req.query.offset === undefined ? undefined : Number(req.query.offset);
    for (const [n, v] of [['limit', limit], ['offset', offset]] as const) {
      if (v !== undefined && (!Number.isInteger(v) || v < 0)) throw new HttpError(400, `"${n}" inválido`);
    }
    const opts: { limit?: number; offset?: number } = {};
    if (limit !== undefined) opts.limit = limit;
    if (offset !== undefined) opts.offset = offset;
    res.json({ tipo, ...listarPorTipo(db, tipo, opts) });
  });

  router.get('/:tipo/:radicado', (req, res) => {
    const proceso = obtenerProceso(db, tipoDe(req), radicadoDe(req));
    if (!proceso) throw new HttpError(404, 'Proceso no encontrado');
    res.json(proceso);
  });

  router.post('/:tipo', (req, res) => {
    const tipo = tipoDe(req);
    const input = parseProcesoBody(tipo, req.body);
    if (buscarId(db, tipo, input.radicado) !== undefined) {
      throw new HttpError(409, `Ya existe el proceso ${input.radicado}`);
    }
    db.transaction(() => guardarProceso(db, input, usuarioId(req)))();
    res.status(201).json(obtenerProceso(db, tipo, input.radicado));
  });

  router.put('/:tipo/:radicado', (req, res) => {
    const tipo = tipoDe(req);
    const radicado = radicadoDe(req);
    if (buscarId(db, tipo, radicado) === undefined) throw new HttpError(404, 'Proceso no encontrado');
    const input = parseProcesoBody(tipo, req.body, radicado);
    db.transaction(() => guardarProceso(db, input, usuarioId(req)))();
    res.json(obtenerProceso(db, tipo, radicado));
  });

  router.delete('/:tipo/:radicado', (req, res) => {
    const tipo = tipoDe(req);
    const radicado = radicadoDe(req);
    if (buscarId(db, tipo, radicado) === undefined) throw new HttpError(404, 'Proceso no encontrado');
    exigirPropietario(db, tipo, radicado, usuarioId(req));
    eliminarProceso(db, tipo, radicado);
    res.status(204).end();
  });

  // Eliminación masiva: { "radicados": ["...", "..."] }
  router.delete('/:tipo', (req, res) => {
    const tipo = tipoDe(req);
    const radicados = parseRadicados(req.body);
    const userId = usuarioId(req);
    let eliminados = 0;
    db.transaction(() => {
      // Todo o nada: un proceso ajeno cancela la operación completa con 403.
      for (const r of radicados) {
        exigirPropietario(db, tipo, r, userId);
        if (eliminarProceso(db, tipo, r)) eliminados++;
      }
    })();
    res.json({ eliminados });
  });

  return router;
}
