// Uso: SUPERADMIN_EMAIL=... SUPERADMIN_PASSWORD=... [SUPERADMIN_NOMBRE=...] npm run superadmin
import { config } from '../config/env.js';
import { openDb } from '../db/connection.js';
import { initSchema } from '../db/schema.js';
import { asegurarSuperadmin } from '../modules/auth/superadmin.js';

const email = process.env.SUPERADMIN_EMAIL;
const password = process.env.SUPERADMIN_PASSWORD;
if (!email || !password) {
  console.error('Define SUPERADMIN_EMAIL y SUPERADMIN_PASSWORD');
  process.exit(1);
}
if (password.length < 8) {
  console.error('La contraseña debe tener al menos 8 caracteres');
  process.exit(1);
}

const db = openDb(config.dbPath);
initSchema(db);
const resultado = await asegurarSuperadmin(db, { email, password, nombre: process.env.SUPERADMIN_NOMBRE ?? 'Superadmin' });
console.log(`Superadmin ${resultado}: ${email}`);
