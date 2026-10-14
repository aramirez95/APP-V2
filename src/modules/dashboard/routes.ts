import { Router } from 'express';
import type { Db } from '../../db/connection.js';
import { HttpError } from '../../shared/http-error.js';
import { obtenerResumen, type Alcance } from './service.js';

const ALCANCES: readonly Alcance[] = ['todos', 'mios'];

export function dashboardRouter(db: Db): Router {
  const router = Router();

  router.get('/', (req, res) => {
    if (!req.user) throw new HttpError(401, 'Token requerido');
    const alcance = req.query.alcance ?? 'todos';
    if (typeof alcance !== 'string' || !ALCANCES.includes(alcance as Alcance)) {
      throw new HttpError(400, `"alcance" debe ser uno de: ${ALCANCES.join(', ')}`);
    }
    res.json(obtenerResumen(db, req.user.id, alcance as Alcance));
  });

  return router;
}
