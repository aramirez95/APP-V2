import { randomBytes } from 'node:crypto';

const enProduccion = process.env.NODE_ENV === 'production';
const enTest = process.env.NODE_ENV === 'test';

let jwtSecret = process.env.JWT_SECRET;
if (jwtSecret !== undefined && jwtSecret.length < 32) {
  throw new Error('JWT_SECRET debe tener al menos 32 caracteres');
}
if (!jwtSecret) {
  if (enProduccion) throw new Error('JWT_SECRET es obligatorio en producción');
  // Nunca hay un secreto conocido: sin JWT_SECRET se usa uno aleatorio por proceso (las sesiones no sobreviven a un reinicio).
  jwtSecret = randomBytes(32).toString('hex');
  if (!enTest) console.warn('JWT_SECRET no definido: se usa un secreto aleatorio temporal.');
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  dbPath: process.env.DB_PATH ?? 'data/lbs.db',
  // Orígenes permitidos para CORS (separados por coma). Por defecto, el servidor de desarrollo de Vite.
  corsOrigins: (process.env.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  jwtSecret,
  // Intentos máximos por IP y ventana en /auth/login y /auth/register (0 = sin límite; desactivado en tests).
  authRateLimitMax: Number(process.env.AUTH_RATE_LIMIT_MAX ?? (enTest ? 0 : 20)),
  authRateLimitWindowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS ?? 15 * 60 * 1000),
  // Cantidad de proxies de confianza delante de la API (para que el límite use la IP real del cliente).
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
};
