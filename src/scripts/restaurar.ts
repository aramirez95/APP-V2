// Uso: DATABASE_URL=... npm run restaurar -- backups/lbs-AAAA-MM-DDTHH-MM-SSZ.json.gz
// Carga un respaldo de `npm run respaldar` en una base con el esquema aplicado y SIN datos
// (p. ej. un proyecto de Supabase nuevo). Nunca mezcla ni sobrescribe datos existentes.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { abrirAdmin } from '../db/connection.js';
import { cargarDatos, type Respaldo } from '../db/datos.js';

const archivo = process.argv[2];
if (!archivo) {
  console.error('Indica el archivo de respaldo: npm run restaurar -- <archivo.json.gz>');
  process.exit(1);
}
const bruto = readFileSync(archivo);
const respaldo = JSON.parse((archivo.endsWith('.gz') ? gunzipSync(bruto) : bruto).toString('utf8')) as Respaldo;
if (respaldo.formato !== 'lbs-respaldo' || respaldo.version !== 2) {
  console.error('El archivo no es un respaldo de LBS reconocible (versión 2, Supabase Auth).');
  process.exit(1);
}

const db = abrirAdmin();
try {
  const conteo = await cargarDatos(db, respaldo.datos);
  console.log(`Respaldo del ${respaldo.creado} restaurado:`);
  console.table(conteo);
} catch (err) {
  console.error(`Restauración cancelada (no se escribió nada): ${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
