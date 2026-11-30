// Uso: DATABASE_URL=... [BACKUP_DIR=backups] [BACKUP_KEEP_DAYS=30] npm run respaldar   (o node dist/scripts/respaldar.js)
// Respaldo lógico de todos los datos en JSON (instantánea coherente, segura con la API en marcha) y borrado de copias antiguas.
// Incluye las cuentas (con su hash de contraseña): guárdalo como información sensible.
// Complementa (no sustituye) los respaldos de Supabase. Se restaura con `npm run restaurar`.
import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { abrirAdmin } from '../db/connection.js';
import { exportarDatos, type Respaldo } from '../db/datos.js';

const destino = process.env.BACKUP_DIR ?? 'backups';
const conservarDias = Number(process.env.BACKUP_KEEP_DAYS ?? 30);
const PATRON = /^lbs-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.json\.gz$/;

const db = abrirAdmin();
let datos;
try {
  datos = await exportarDatos(db);
} finally {
  await db.close();
}
// Sin usuarios casi seguro es la base equivocada (p. ej. falta DATABASE_URL): no se guarda ni se borran copias anteriores.
if (datos.users.length === 0) {
  console.error('La base no tiene usuarios: respaldo cancelado. Revisa DATABASE_URL.');
  process.exit(1);
}

mkdirSync(destino, { recursive: true });
const creado = new Date().toISOString();
// Fecha y hora en el nombre: varias copias en el mismo día (p. ej. antes de una actualización) no se pisan.
const archivo = join(destino, `lbs-${creado.slice(0, 19).replace(/:/g, '-')}Z.json.gz`);
const respaldo: Respaldo = { formato: 'lbs-respaldo', version: 2, creado, datos };
writeFileSync(archivo, gzipSync(JSON.stringify(respaldo)), { flag: 'wx' });
console.log(`Copia creada: ${archivo} (${datos.procesos.length} procesos, ${datos.users.length} usuarios)`);

if (conservarDias > 0) {
  const limite = Date.now() - conservarDias * 24 * 60 * 60 * 1000;
  for (const f of readdirSync(destino)) {
    const ruta = join(destino, f);
    if (PATRON.test(f) && statSync(ruta).mtimeMs < limite) {
      unlinkSync(ruta);
      console.log(`Copia antigua eliminada: ${f}`);
    }
  }
}
