import cors from 'cors';
import multer from 'multer';
import express, { type ErrorRequestHandler, type Express } from 'express';
import { config } from './config/env.js';
import type { Db } from './db/connection.js';
import { initSchema } from './db/schema.js';
import { requireAuth } from './modules/auth/middleware.js';
import { authRouter } from './modules/auth/routes.js';
import { createAuthService } from './modules/auth/service.js';
import { dashboardRouter } from './modules/dashboard/routes.js';
import { catalogosRouter } from './modules/procesos/catalogos.js';
import { procesosRouter } from './modules/procesos/routes.js';
import { HttpError } from './shared/http-error.js';

export interface AppOptions {
  db: Db;
  jwtSecret?: string;
  corsOrigins?: string[];
}

export function createApp({ db, jwtSecret = config.jwtSecret, corsOrigins = config.corsOrigins }: AppOptions): Express {
  initSchema(db);

  const app = express();
  app.use(cors({ origin: corsOrigins, exposedHeaders: ['Content-Disposition'] }));
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/auth', authRouter(createAuthService(db, jwtSecret), jwtSecret));
  app.use('/dashboard', requireAuth(jwtSecret), dashboardRouter(db));
  app.use('/catalogos', requireAuth(jwtSecret), catalogosRouter(db));
  app.use('/procesos', requireAuth(jwtSecret), procesosRouter(db));

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err instanceof multer.MulterError) {
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      res.status(tooBig ? 413 : 400).json({ error: tooBig ? 'El archivo supera el máximo de 20 MB' : 'Archivo inválido' });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'JSON inválido' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  };
  app.use(onError);

  return app;
}
