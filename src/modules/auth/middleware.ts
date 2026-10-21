import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import type { Db } from '../../db/connection.js';
import { HttpError } from '../../shared/http-error.js';
import type { AuthUser } from './service.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Usuario autenticado; solo presente tras pasar por requireAuth. */
      user?: Pick<AuthUser, 'id' | 'email'> & Partial<Pick<AuthUser, 'rol'>>;
    }
  }
}

/**
 * Valida el JWT. Con `db`, además comprueba en cada petición que el usuario siga existiendo y aprobado,
 * de modo que rechazar una cuenta corta su acceso aunque conserve un token vigente.
 */
export function requireAuth(jwtSecret: string, db?: Db): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    const match = header?.match(/^Bearer\s+(\S+)$/i);
    if (!match?.[1]) throw new HttpError(401, 'Token requerido');

    let payload: jwt.JwtPayload;
    try {
      const decoded = jwt.verify(match[1], jwtSecret, { algorithms: ['HS256'] });
      if (typeof decoded === 'string') throw new Error('payload inválido');
      payload = decoded;
    } catch {
      throw new HttpError(401, 'Token inválido o expirado');
    }

    const id = Number(payload.sub);
    if (!Number.isInteger(id) || typeof payload.email !== 'string') {
      throw new HttpError(401, 'Token inválido o expirado');
    }
    if (db) {
      const row = db.prepare('SELECT email, rol, estado FROM users WHERE id = ?').get(id) as
        | Pick<AuthUser, 'email' | 'rol' | 'estado'>
        | undefined;
      if (!row || row.estado !== 'aprobado') throw new HttpError(401, 'Token inválido o expirado');
      req.user = { id, email: row.email, rol: row.rol };
    } else {
      req.user = { id, email: payload.email };
    }
    next();
  };
}

/** Debe ir después de requireAuth con `db`. */
export const requireSuperadmin: RequestHandler = (req, _res, next) => {
  if (req.user?.rol !== 'superadmin') throw new HttpError(403, 'Requiere permisos de superadministrador');
  next();
};
