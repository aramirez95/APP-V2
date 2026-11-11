import { Router, type Request } from 'express';
import multer from 'multer';
import type { Db } from '../../db/connection.js';
import { HttpError } from '../../shared/http-error.js';
import { generarExcel, leerExcel } from './excel.js';
import { generarInformeSecretarial } from './informe.js';
import { generarOficioCivil } from './oficio.js';
import {
  eliminarProceso,
  exigirPropietario,
  guardarProceso,
  importar,
  listarPorTipo,
  obtenerProceso,
  buscarId,
  type Filtros,
  type ModoImportacion,
  type Paginacion,
} from './service.js';
import { TIPOS, isTipo, normalizarRadicado, type Proceso, type Tipo } from './types.js';
import { parseOficioBody, parseProcesoBody, parseRadicados } from './validation.js';

const MODOS: readonly ModoImportacion[] = ['upsert', 'sync', 'eliminar'];
const LIMITE_POR_DEFECTO = 50;
const LIMITE_MAXIMO = 200;

function textoQuery(req: Request, nombre: string): string | undefined {
  const v = req.query[nombre];
  if (v === undefined) return undefined;
  if (typeof v !== 'string') throw new HttpError(400, `"${nombre}" debe ser un único valor`);
  return v;
}

function enteroQuery(req: Request, nombre: string, defecto: number, min: number, max?: number): number {
  const v = textoQuery(req, nombre);
  if (v === undefined) return defecto;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || (max !== undefined && n > max)) {
    const rango = max === undefined ? `>= ${min}` : `entre ${min} y ${max}`;
    throw new HttpError(400, `"${nombre}" debe ser un entero ${rango}`);
  }
  return n;
}

/** Filtros de búsqueda comunes: q, radicado, nombre, identificacion, estado, jurisdiccion, clasificacion y mios=true. */
function filtrosDe(req: Request): Filtros {
  const f: Filtros = {};
  const q = textoQuery(req, 'q');
  const estado = textoQuery(req, 'estado');
  const jurisdiccion = textoQuery(req, 'jurisdiccion');
  if (q !== undefined) f.q = q;
  for (const campo of ['clasificacion', 'radicado', 'identificacion', 'nombre'] as const) {
    const v = textoQuery(req, campo);
    if (v !== undefined) f[campo] = v;
  }
  if (estado !== undefined) f.estado = estado;
  if (jurisdiccion !== undefined) f.jurisdiccion = jurisdiccion;
  const mios = textoQuery(req, 'mios');
  if (mios !== undefined && mios !== 'true' && mios !== 'false') {
    throw new HttpError(400, '"mios" debe ser true o false');
  }
  if (mios === 'true') f.userId = usuarioId(req);
  return f;
}

function paginacionDe(req: Request): Required<Paginacion> {
  return {
    limit: enteroQuery(req, 'limit', LIMITE_POR_DEFECTO, 1, LIMITE_MAXIMO),
    offset: enteroQuery(req, 'offset', 0, 0),
  };
}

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

  // Todos los procesos agrupados por tipo (misma paginación y filtros que GET /:tipo, aplicados a cada tipo).
  router.get('/', (req, res) => {
    const filtros = filtrosDe(req);
    const { limit, offset } = paginacionDe(req);
    const out: Record<string, unknown> = {};
    for (const tipo of TIPOS) out[tipo] = { ...listarPorTipo(db, tipo, filtros, { limit, offset }), limit, offset };
    res.json(out);
  });

  // Exportación a Excel con el mismo formato que la importación. ?tipo= para una sola hoja.
  router.get('/exportar', async (req, res) => {
    const filtros = filtrosDe(req);
    const tipoParam = textoQuery(req, 'tipo');
    if (tipoParam !== undefined && !isTipo(tipoParam)) {
      throw new HttpError(400, `"tipo" debe ser uno de: ${TIPOS.join(', ')}`);
    }
    const tipos = tipoParam === undefined ? TIPOS : [tipoParam as Tipo];
    const porTipo: Partial<Record<Tipo, Proceso[]>> = {};
    for (const t of tipos) porTipo[t] = listarPorTipo(db, t, filtros).items;

    const buffer = await generarExcel(porTipo);
    res
      .status(200)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .set('Content-Disposition', `attachment; filename="procesos-${tipoParam ?? 'todos'}.xlsx"`)
      .send(buffer);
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
    const { limit, offset } = paginacionDe(req);
    res.json({ tipo, ...listarPorTipo(db, tipo, filtrosDe(req), { limit, offset }), limit, offset });
  });

  router.get('/:tipo/:radicado', (req, res) => {
    const proceso = obtenerProceso(db, tipoDe(req), radicadoDe(req));
    if (!proceso) throw new HttpError(404, 'Proceso no encontrado');
    res.json(proceso);
  });

  // Informe secretarial en Word, rellenado con los datos del proceso.
  router.get('/:tipo/:radicado/informe-secretarial', async (req, res) => {
    const proceso = obtenerProceso(db, tipoDe(req), radicadoDe(req));
    if (!proceso) throw new HttpError(404, 'Proceso no encontrado');
    const buffer = await generarInformeSecretarial(proceso);
    const nombre = `informe-secretarial-${proceso.radicado.replace(/[^\w-]+/g, '_')}.docx`;
    res
      .status(200)
      .type('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      .set('Content-Disposition', `attachment; filename="${nombre}"`)
      .send(buffer);
  });

  // Oficio en Word de un proceso civil; el usuario aporta número, asunto y contenido.
  router.post('/civil/:radicado/oficio', async (req, res) => {
    const proceso = obtenerProceso(db, 'civil', radicadoDe(req));
    if (!proceso) throw new HttpError(404, 'Proceso no encontrado');
    const datos = parseOficioBody(req.body);
    const buffer = await generarOficioCivil(proceso, datos);
    const nombre = `oficio-${(datos.numero || 'sin-numero').replace(/[^\w-]+/g, '_')}-${proceso.radicado.replace(/[^\w-]+/g, '_')}.docx`;
    res
      .status(200)
      .type('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      .set('Content-Disposition', `attachment; filename="${nombre}"`)
      .send(buffer);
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
    exigirPropietario(db, tipo, radicado, usuarioId(req), 'eliminar');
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
        exigirPropietario(db, tipo, r, userId, 'eliminar');
        if (eliminarProceso(db, tipo, r)) eliminados++;
      }
    })();
    res.json({ eliminados });
  });

  return router;
}
