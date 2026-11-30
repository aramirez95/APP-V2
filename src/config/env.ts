const enProduccion = process.env.NODE_ENV === 'production';

const supabaseUrl = process.env.SUPABASE_URL || undefined;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY || undefined;
if (enProduccion && (!supabaseUrl || !supabaseAnonKey)) {
  throw new Error('SUPABASE_URL y SUPABASE_ANON_KEY son obligatorias en producción');
}

const ssl = process.env.DATABASE_SSL;
if (ssl !== undefined && !['disable', 'require', 'verify'].includes(ssl)) {
  throw new Error('DATABASE_SSL debe ser disable, require o verify');
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  /** Proyecto de Supabase (Project Settings → API). La clave es la pública (anon o publishable). */
  supabaseUrl,
  supabaseAnonKey,
  // Orígenes permitidos para CORS (separados por coma). Por defecto, el servidor de desarrollo de Vite.
  corsOrigins: (process.env.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  /** Carpeta del frontend compilado que la API sirve como estáticos (si existe). */
  webDist: process.env.WEB_DIST ?? 'web/dist',
  // Solo para los scripts de administración (esquema, migración, respaldos, superadmin); la API no la usa.
  databaseUrl: process.env.DATABASE_URL || undefined,
  databaseSsl: ssl as 'disable' | 'require' | 'verify' | undefined,
  databaseSslCa: process.env.DATABASE_SSL_CA,
};
