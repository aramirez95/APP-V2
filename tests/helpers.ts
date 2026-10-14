import request from 'supertest';
import type { Express } from 'express';

/** Registra un usuario y devuelve su token JWT. */
export async function registrarUsuario(app: Express, email: string): Promise<string> {
  const res = await request(app).post('/auth/register').send({ email, password: 'clave-segura-1', nombre: 'Test' });
  if (res.status !== 201) throw new Error(`No se pudo registrar ${email}: ${res.status}`);
  return res.body.token as string;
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
