// Uso: DATABASE_URL=... [SQLITE_PATH=data/lbs.db] npm run db:migrar-sqlite
// Copia una sola vez los datos de la base SQLite anterior a Supabase: usuarios a Supabase Auth (con su
// contraseña) y procesos a las tablas de LBS. Requiere el esquema aplicado (npm run db:migrar).
import { existsSync } from 'node:fs';
import Database from 'better-sqlite3';
import { abrirAdmin } from '../db/connection.js';
import { cargarDatos, leerSqlite } from '../db/datos.js';

const origen = process.env.SQLITE_PATH ?? 'data/lbs.db';
if (!existsSync(origen)) {
  console.error(`No existe la base SQLite ${origen} (define SQLITE_PATH).`);
  process.exit(1);
}

// Solo lectura: la base original no se modifica.
const sqlite = new Database(origen, { readonly: true, fileMustExist: true });
const db = abrirAdmin();
try {
  const conteo = await cargarDatos(db, leerSqlite(sqlite));
  console.log('Migración completada. Filas copiadas:');
  console.table(conteo);
} catch (err) {
  console.error(`Migración cancelada (no se escribió nada): ${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  sqlite.close();
  await db.close();
}
