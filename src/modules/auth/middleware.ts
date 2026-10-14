import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { HttpError } from '../../shared/http-error.js';
import type { AuthUser } from './service.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Usuario autenticado; solo presente tras pasar por requireAuth. */
      user?: Pick<AuthUser, 'id' | 'email'>;
    }
  }
}

export function requireAuth(jwtSecret: string): RequestHandler {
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
    req.user = { id, email: payload.email };
    next();
  };
}
