import { Router, type Request, type Response } from 'express';
import type { Db } from '../../db/connection.js';
import { HttpError } from '../../shared/http-error.js';
import type { AuthUser, EstadoUsuario } from '../auth/service.js';

const ESTADOS: readonly EstadoUsuario[] = ['pendiente', 'aprobado', 'rechazado'];

export function adminRouter(db: Db): Router {
  const router = Router();

  // Lista de usuarios; ?estado=pendiente|aprobado|rechazado para filtrar.
  router.get('/usuarios', (req, res) => {
    const estado = req.query.estado;
    if (estado !== undefined && (typeof estado !== 'string' || !ESTADOS.includes(estado as EstadoUsuario))) {
      throw new HttpError(400, `"estado" debe ser uno de: ${ESTADOS.join(', ')}`);
    }
    const filas = (
      estado === undefined
        ? db.prepare('SELECT id, email, nombre, rol, estado, created_at FROM users ORDER BY created_at DESC, id DESC').all()
        : db
            .prepare('SELECT id, email, nombre, rol, estado, created_at FROM users WHERE estado = ? ORDER BY created_at DESC, id DESC')
            .all(estado)
    ) as AuthUser[];
    res.json({ items: filas });
  });

  function cambiarEstado(estado: EstadoUsuario) {
    return (req: Request, res: Response) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) throw new HttpError(400, 'Id de usuario inválido');
      const user = db.prepare('SELECT id, rol FROM users WHERE id = ?').get(id) as { id: number; rol: string } | undefined;
      if (!user) throw new HttpError(404, 'Usuario no encontrado');
      if (user.rol === 'superadmin') throw new HttpError(400, 'No se puede modificar a un superadministrador');
      db.prepare('UPDATE users SET estado = ? WHERE id = ?').run(estado, id);
      res.json(db.prepare('SELECT id, email, nombre, rol, estado, created_at FROM users WHERE id = ?').get(id));
    };
  }
  router.post('/usuarios/:id/aprobar', cambiarEstado('aprobado'));
  router.post('/usuarios/:id/rechazar', cambiarEstado('rechazado'));

  return router;
}
