import bcrypt from 'bcryptjs';
import type { Db } from '../../db/connection.js';
import { normalizarEmail } from './service.js';

const BCRYPT_ROUNDS = 10;

/** Crea el superadmin, o promueve y restablece la contraseña si ese email ya existe. */
export async function asegurarSuperadmin(
  db: Db,
  { email, password, nombre }: { email: string; password: string; nombre: string },
): Promise<'creado' | 'actualizado'> {
  const correo = normalizarEmail(email);
  const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const existe = db.prepare('SELECT id FROM users WHERE email = ?').get(correo);
  if (existe) {
    db.prepare("UPDATE users SET password_hash = ?, rol = 'superadmin', estado = 'aprobado' WHERE email = ?").run(hash, correo);
    return 'actualizado';
  }
  db.prepare("INSERT INTO users (email, password_hash, nombre, rol, estado) VALUES (?, ?, ?, 'superadmin', 'aprobado')").run(
    correo,
    hash,
    nombre,
  );
  return 'creado';
}
