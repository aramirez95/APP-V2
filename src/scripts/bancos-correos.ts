// Uso: npm run db:bancos-correos
// Carga en public.bancos los correos de supabase/datos/bancos-correos.sql (solo en bancos sin correos cargados).
import { readFileSync } from 'node:fs';
import { abrirAdmin } from '../db/connection.js';

const db = abrirAdmin();
try {
  const sql = readFileSync(new URL('../../supabase/datos/bancos-correos.sql', import.meta.url), 'utf8');
  await db.exec(sql);
  console.log('Correos de bancos cargados: supabase/datos/bancos-correos.sql');
} finally {
  await db.close();
}
