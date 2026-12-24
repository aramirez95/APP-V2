import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import type { ClienteDatos } from '../../shared/datos.js';
import { HttpError } from '../../shared/http-error.js';
import { generarExcel, leerExcel } from './excel.js';
import { generarInformeSecretarial } from './informe.js';
import { generarOficioCivil } from './oficio.js';
import { TIPOS, isTipo, normalizarRadicado, type Proceso, type Tipo } from './types.js';
import { parseInformeBody, parseOficioBody } from './validation.js';

// El resto de operaciones (listar, crear, editar, eliminar) las hace el navegador directamente con
// supabase-js. Aquí solo queda lo que necesita el servidor: leer/escribir Excel y generar Word.

type ModoImportacion = 'upsert' | 'sync' | 'eliminar';
const MODOS: readonly ModoImportacion[] = ['upsert', 'sync', 'eliminar'];
const PAGINA_EXPORTACION = 200;
const FILTROS = ['q', 'radicado', 'nombre', 'identificacion', 'estado', 'jurisdiccion', 'clasificacion', 'subclasificacion', 'auto_seguir_adelante'] as const;

function textoQuery(req: Request, nombre: string): string | undefined {
  const v = req.query[nombre];
  if (v === undefined) return undefined;
  if (typeof v !== 'string') throw new HttpError(400, `"${nombre}" debe ser un único valor`);
  return v;
}

/** Filtros de búsqueda para buscar_procesos: los mismos nombres que acepta la función SQL. */
function filtrosDe(req: Request): Record<string, string | boolean> {
  const f: Record<string, string | boolean> = {};
  for (const campo of FILTROS) {
    const v = textoQuery(req, campo);
    if (v !== undefined) f[campo] = v;
  }
  const mios = textoQuery(req, 'mios');
  if (mios !== undefined && mios !== 'true' && mios !== 'false') throw new HttpError(400, '"mios" debe ser true o false');
  if (mios === 'true') f.mios = true;
  return f;
}

function tipoDe(req: Request): Tipo {
  const tipo = req.params.tipo;
  if (typeof tipo !== 'string' || !isTipo(tipo)) {
    throw new HttpError(404, `Tipo de proceso desconocido; válidos: ${TIPOS.join(', ')}`);
  }
  return tipo;
}

function datosDe(req: Request): ClienteDatos {
  if (!req.datos) throw new HttpError(401, 'Token requerido');
  return req.datos;
}

async function obtener(req: Request, tipo: Tipo): Promise<Proceso> {
  const proceso = await datosDe(req).rpc<Proceso | null>('obtener_proceso', {
    p_tipo: tipo,
    p_radicado: normalizarRadicado(String(req.params.radicado)),
  });
  if (!proceso) throw new HttpError(404, 'Proceso no encontrado');
  return proceso;
}

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const nombreSeguro = (s: string) => s.replace(/[^\w-]+/g, '_');

export function procesosRouter(): Router {
  const router = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

  // Exportación a Excel con el mismo formato que la importación. ?tipo= para una sola hoja.
  router.get('/exportar', async (req, res) => {
    const filtros = filtrosDe(req);
    const tipoParam = textoQuery(req, 'tipo');
    if (tipoParam !== undefined && !isTipo(tipoParam)) {
      throw new HttpError(400, `"tipo" debe ser uno de: ${TIPOS.join(', ')}`);
    }
    const tipos = tipoParam === undefined ? TIPOS : [tipoParam as Tipo];
    const porTipo: Partial<Record<Tipo, Proceso[]>> = {};
    for (const t of tipos) {
      // buscar_procesos devuelve como máximo 200 por llamada: se piden páginas hasta completar el total.
      const items: Proceso[] = [];
      for (;;) {
        const r = await datosDe(req).rpc<{ total: number; items: Proceso[] }>('buscar_procesos', {
          p_tipo: t,
          p_filtros: filtros,
          p_limit: PAGINA_EXPORTACION,
          p_offset: items.length,
        });
        items.push(...r.items);
        if (r.items.length === 0 || items.length >= r.total) break;
      }
      porTipo[t] = items;
    }
    const buffer = await generarExcel(porTipo);
    res
      .status(200)
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .set('Content-Disposition', `attachment; filename="procesos-${tipoParam ?? 'todos'}.xlsx"`)
      .send(buffer);
  });

  // Importación masiva desde Excel (campo multipart "archivo"); se guarda todo o nada en la base.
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

    const resumen = await datosDe(req).rpc<{ creados: number; actualizados: number; eliminados: number }>(
      'importar_procesos',
      { p_procesos: leido.procesos, p_tipos: leido.tiposPresentes, p_modo: modo },
    );
    res.json({ modo, hojas: leido.tiposPresentes, ...resumen, errores: leido.errores });
  });

  // Informe secretarial en Word, rellenado con los datos del proceso.
  // GET: texto propuesto. POST con { cuerpo }: el mismo informe con el texto que la persona revisó o editó.
  const informe = async (req: Request, res: Response, cuerpo?: string) => {
    const proceso = await obtener(req, tipoDe(req));
    const buffer = await generarInformeSecretarial(proceso, new Date(), cuerpo);
    res
      .status(200)
      .type(WORD)
      .set('Content-Disposition', `attachment; filename="informe-secretarial-${nombreSeguro(proceso.radicado)}.docx"`)
      .send(buffer);
  };
  router.get('/:tipo/:radicado/informe-secretarial', (req, res) => informe(req, res));
  router.post('/:tipo/:radicado/informe-secretarial', (req, res) => informe(req, res, parseInformeBody(req.body)));

  // Oficio en Word de un proceso civil; el usuario aporta número, asunto y contenido.
  router.post('/civil/:radicado/oficio', async (req, res) => {
    const datos = parseOficioBody(req.body);
    const proceso = await obtener(req, 'civil');
    const buffer = await generarOficioCivil(proceso, datos);
    const nombre = `oficio-${nombreSeguro(datos.numero || 'sin-numero')}-${nombreSeguro(proceso.radicado)}.docx`;
    res.status(200).type(WORD).set('Content-Disposition', `attachment; filename="${nombre}"`).send(buffer);
  });

  return router;
}
