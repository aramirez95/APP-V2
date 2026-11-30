import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from 'express';
import { procesosRouter } from './modules/procesos/routes.js';
import type { ClienteDatos, FabricaDatos } from './shared/datos.js';
import { HttpError } from './shared/http-error.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Acceso a datos con la sesión de quien llama; solo presente tras conSesion. */
      datos?: ClienteDatos;
    }
  }
}

export interface AppOptions {
  /** Crea el cliente de datos con el token del usuario (Supabase en producción, Postgres local en pruebas). */
  datos: FabricaDatos;
  corsOrigins?: string[];
  /** URL de Supabase: el navegador se conecta a ella, así que la política CSP debe permitirla. */
  supabaseUrl?: string;
  /** Carpeta del frontend compilado; si existe, se sirve con fallback a index.html (SPA). */
  webDist?: string;
}

/**
 * Exige un token Bearer válido de una cuenta aprobada antes de procesar la petición (p. ej. antes de
 * recibir y leer un Excel de 20 MB). Lo comprueba Supabase (firma, caducidad) con es_aprobado();
 * después, cada consulta se hace con ese mismo token y RLS decide qué puede hacer el usuario.
 */
function conSesion(fabrica: FabricaDatos): RequestHandler {
  return async (req, _res, next) => {
    const match = req.headers.authorization?.match(/^Bearer\s+(\S+)$/i);
    if (!match?.[1]) throw new HttpError(401, 'Token requerido');
    const datos = fabrica(match[1]);
    if (!(await datos.rpc<boolean>('es_aprobado', {}))) throw new HttpError(403, 'Tu cuenta no está autorizada');
    req.datos = datos;
    next();
  };
}

export function createApp({ datos, corsOrigins = [], supabaseUrl, webDist }: AppOptions): Express {
  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // El frontend habla con Supabase (REST y Auth) además de con esta API.
          connectSrc: ["'self'", ...(supabaseUrl ? [supabaseUrl] : [])],
        },
      },
    }),
  );
  app.use(cors({ origin: corsOrigins, exposedHeaders: ['Content-Disposition'] }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/procesos', conSesion(datos), procesosRouter());

  if (webDist && existsSync(resolve(webDist, 'index.html'))) {
    const raiz = resolve(webDist);
    app.use(express.static(raiz, { index: 'index.html' }));
    // Rutas del frontend (/tablero, /registros/…): las resuelve React Router. Solo para navegación del
    // navegador (Accept: text/html); las peticiones de datos a rutas inexistentes reciben un 404 JSON.
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.accepts(['json', 'html']) !== 'html') return next();
      res.sendFile(resolve(raiz, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'No encontrado' });
  });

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
    if ((err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({ error: 'La petición es demasiado grande' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Error interno' });
  };
  app.use(onError);

  return app;
}
