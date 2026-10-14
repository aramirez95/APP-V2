import { describe, expect, it } from 'vitest';
import { openDb } from '../src/db/connection.js';
import { initSchema } from '../src/db/schema.js';

describe('initSchema', () => {
  it('es idempotente y migra bases sin la columna user_id', () => {
    const db = openDb(':memory:');
    db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT, nombre TEXT, created_at TEXT);
             CREATE TABLE procesos (id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT NOT NULL, radicado TEXT NOT NULL,
               estado TEXT, jurisdiccion TEXT, clasificacion TEXT, subclasificacion TEXT, observaciones TEXT,
               created_at TEXT, updated_at TEXT, UNIQUE (tipo, radicado));
             INSERT INTO procesos (tipo, radicado) VALUES ('civil', 'viejo');`);

    initSchema(db);
    initSchema(db);

    const cols = (db.prepare('PRAGMA table_info(procesos)').all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain('user_id');
    expect(db.prepare('SELECT user_id FROM procesos').get()).toEqual({ user_id: null });
  });
});
