import request from 'supertest';
import type { Express } from 'express';
import type { Db } from '../src/db/connection.js';

/** Registra un usuario, lo aprueba (como lo haría un superadmin) y devuelve su token JWT. */
export async function registrarUsuario(app: Express, db: Db, email: string): Promise<string> {
  const password = 'clave-segura-1';
  const res = await request(app).post('/auth/register').send({ email, password, nombre: 'Test' });
  if (res.status !== 201) throw new Error(`No se pudo registrar ${email}: ${res.status}`);
  db.prepare("UPDATE users SET estado = 'aprobado' WHERE email = ?").run(email);
  const login = await request(app).post('/auth/login').send({ email, password });
  if (login.status !== 200) throw new Error(`No se pudo ingresar ${email}: ${login.status}`);
  return login.body.token as string;
}

/** Cliente HTTP que envía el token en cada petición. */
export function clienteAutenticado(app: Express, token: string) {
  const auth = `Bearer ${token}`;
  return {
    get: (url: string) => request(app).get(url).set('Authorization', auth),
    post: (url: string) => request(app).post(url).set('Authorization', auth),
    put: (url: string) => request(app).put(url).set('Authorization', auth),
    delete: (url: string) => request(app).delete(url).set('Authorization', auth),
  };
}
