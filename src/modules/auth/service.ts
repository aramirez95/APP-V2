import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Db } from '../../db/connection.js';
import { HttpError } from '../../shared/http-error.js';

const TOKEN_TTL = '24h';
const BCRYPT_ROUNDS = 10;
const MIN_PASSWORD_LENGTH = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Hash de relleno: permite hacer la comparación aunque el email no exista y
// así no revelar por tiempo de respuesta qué correos están registrados.
const DUMMY_HASH = bcrypt.hashSync('no-such-user', BCRYPT_ROUNDS);

interface UserRow {
  id: number;
  email: string;
  password_hash: string;
  nombre: string;
}

export interface AuthUser {
  id: number;
  email: string;
  nombre: string;
}

export interface AuthResult {
  user: AuthUser;
  token: string;
}

function texto(value: unknown, campo: string): string {
  if (typeof value !== 'string') throw new HttpError(400, `"${campo}" es obligatorio y debe ser texto`);
  return value;
}

export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function createAuthService(db: Db, jwtSecret: string) {
  function firmar(row: UserRow): AuthResult {
    const user: AuthUser = { id: row.id, email: row.email, nombre: row.nombre };
    const token = jwt.sign({ email: user.email }, jwtSecret, {
      subject: String(user.id),
      expiresIn: TOKEN_TTL,
    });
    return { user, token };
  }

  async function register(input: { email: string; password: string; nombre: string }): Promise<AuthResult> {
    const email = normalizarEmail(texto(input.email, 'email'));
    const nombre = texto(input.nombre, 'nombre').trim();
    const password = texto(input.password, 'password');

    if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Email inválido');
    if (nombre === '') throw new HttpError(400, '"nombre" es obligatorio');
    if (password.length < MIN_PASSWORD_LENGTH) {
      throw new HttpError(400, `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`);
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    try {
      const info = db
        .prepare('INSERT INTO users (email, password_hash, nombre) VALUES (?, ?, ?)')
        .run(email, passwordHash, nombre);
      return firmar({ id: Number(info.lastInsertRowid), email, password_hash: passwordHash, nombre });
    } catch (err) {
      if ((err as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') {
        throw new HttpError(409, 'El email ya está registrado');
      }
      throw err;
    }
  }

  async function login(input: { email: string; password: string }): Promise<AuthResult> {
    const email = normalizarEmail(texto(input.email, 'email'));
    const password = texto(input.password, 'password');
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;

    const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !ok) throw new HttpError(401, 'Credenciales inválidas');
    return firmar(user);
  }

  function perfil(id: number): AuthUser {
    const row = db.prepare('SELECT id, email, nombre FROM users WHERE id = ?').get(id) as AuthUser | undefined;
    if (!row) throw new HttpError(401, 'Usuario inexistente');
    return row;
  }

  return { register, login, perfil };
}

export type AuthService = ReturnType<typeof createAuthService>;
