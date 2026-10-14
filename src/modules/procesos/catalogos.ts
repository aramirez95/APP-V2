import { Router } from 'express';
import type { Db } from '../../db/connection.js';
import { Contador, obtenerResumen } from '../dashboard/service.js';
import { HttpError } from '../../shared/http-error.js';
import { DETALLE_TABLAS, ROLES, SIN_CLASIFICACION, SIN_ESTADO, SIN_JURISDICCION, TIPOS, type Tipo } from './types.js';

/**
 * Valores para construir formularios y filtros en la interfaz.
 * Los de estado y jurisdicción salen de los datos existentes y se pueden pasar tal cual
 * como filtro en GET /procesos/:tipo.
 */
export function catalogosRouter(db: Db): Router {
  const router = Router();

  router.get('/', (req, res) => {
    if (!req.user) throw new HttpError(401, 'Token requerido');
    const r = obtenerResumen(db, req.user.id, 'todos');
    const clasificaciones = new Contador(SIN_CLASIFICACION);
    const filas = db
      .prepare('SELECT TRIM(clasificacion) AS valor, COUNT(*) AS total FROM procesos GROUP BY TRIM(clasificacion)')
      .all() as { valor: string | null; total: number }[];
    for (const f of filas) clasificaciones.sumar(f.valor, f.total);
    res.json({
      tipos: TIPOS,
      roles: ROLES,
      detalle: Object.fromEntries(TIPOS.map((t) => [t, DETALLE_TABLAS[t]?.columnas ?? []])) as Record<Tipo, readonly string[]>,
      estados: r.porEstado.map((e) => e.estado),
      jurisdicciones: r.porJurisdiccion.map((j) => j.jurisdiccion),
      estadosPorTipo: Object.fromEntries(TIPOS.map((t) => [t, r.estadoPorTipo[t].map((e) => e.estado)])),
      clasificaciones: clasificaciones.lista().map((c) => c.etiqueta),
      etiquetasVacias: { estado: SIN_ESTADO, jurisdiccion: SIN_JURISDICCION, clasificacion: SIN_CLASIFICACION },
    });
  });

  return router;
}
