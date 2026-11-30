// Uso: DATABASE_URL=... npm run db:migrar   (o node dist/scripts/migrar.js)
// Aplica supabase/schema.sql (tablas, RLS, funciones). Es idempotente: se repite sin riesgo tras cada actualización.
import { abrirAdmin, aplicarEsquema } from '../db/connection.js';

const db = abrirAdmin();
try {
  await aplicarEsquema(db);
  console.log('Esquema aplicado: supabase/schema.sql');
} finally {
  await db.close();
}
