import { Router } from 'express';
import type { Db } from '../../db/connection.js';
import { HttpError } from '../../shared/http-error.js';
import { requireAuth } from './middleware.js';
import type { AuthService } from './service.js';

function cuerpo(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'El cuerpo debe ser un objeto JSON');
  }
  return body as Record<string, unknown>;
}

export function authRouter(auth: AuthService, jwtSecret: string, db: Db): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    const { email, password, nombre } = cuerpo(req.body);
    const result = await auth.register({ email, password, nombre } as Parameters<AuthService['register']>[0]);
    res.status(201).json(result);
  });

  router.post('/login', async (req, res) => {
    const { email, password } = cuerpo(req.body);
    const result = await auth.login({ email, password } as Parameters<AuthService['login']>[0]);
    res.json(result);
  });

  // Usuario del token actual (para que la interfaz recupere la sesión).
  router.get('/me', requireAuth(jwtSecret, db), (req, res) => {
    if (!req.user) throw new HttpError(401, 'Token requerido');
    res.json({ user: auth.perfil(req.user.id) });
  });

  return router;
}
