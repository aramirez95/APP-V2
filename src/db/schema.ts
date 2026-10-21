import type { Db } from './connection.js';

export function initSchema(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      nombre        TEXT NOT NULL,
      rol           TEXT NOT NULL DEFAULT 'usuario' CHECK (rol IN ('superadmin', 'usuario')),
      estado        TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aprobado', 'rechazado')),
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS procesos (
      id              INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo            TEXT NOT NULL CHECK (tipo IN ('civil', 'penal', 'tutela')),
      radicado        TEXT NOT NULL,
      estado          TEXT,
      jurisdiccion    TEXT,
      clasificacion   TEXT,
      subclasificacion TEXT,
      observaciones   TEXT,
      user_id         INTEGER REFERENCES users(id),
      created_at      TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (tipo, radicado)
    );

    CREATE TABLE IF NOT EXISTS proceso_civil (
      proceso_id                      INTEGER PRIMARY KEY REFERENCES procesos(id) ON DELETE CASCADE,
      auto_seguir_adelante            TEXT,
      sin_acta_audiencia              TEXT,
      para_entrar_despacho            TEXT,
      actuacion_pendiente_secretaria  TEXT,
      posible_desistimiento_tacito    TEXT,
      al_despacho                     TEXT
    );

    CREATE TABLE IF NOT EXISTS proceso_penal (
      proceso_id           INTEGER PRIMARY KEY REFERENCES procesos(id) ON DELETE CASCADE,
      radicado_noticia     TEXT,
      delito               TEXT,
      denunciado           TEXT,
      actas_pendientes     TEXT,
      audiencia_pendiente  TEXT
    );

    CREATE TABLE IF NOT EXISTS partes (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      proceso_id          INTEGER NOT NULL REFERENCES procesos(id) ON DELETE CASCADE,
      rol                 TEXT NOT NULL,
      orden               INTEGER NOT NULL DEFAULT 1,
      tipo_identificacion TEXT,
      identificacion      TEXT,
      tarjeta_profesional TEXT,
      nombre              TEXT,
      telefono            TEXT,
      email               TEXT,
      UNIQUE (proceso_id, rol, orden)
    );

    CREATE INDEX IF NOT EXISTS idx_procesos_tipo_estado ON procesos(tipo, estado);
    CREATE INDEX IF NOT EXISTS idx_partes_identificacion ON partes(identificacion);
  `);

  // Migración para bases anteriores a la autorización de cuentas: los usuarios que ya existían conservan su acceso.
  const colsUsuarios = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
  if (!colsUsuarios.some((c) => c.name === 'rol')) {
    db.exec("ALTER TABLE users ADD COLUMN rol TEXT NOT NULL DEFAULT 'usuario'");
  }
  if (!colsUsuarios.some((c) => c.name === 'estado')) {
    db.exec("ALTER TABLE users ADD COLUMN estado TEXT NOT NULL DEFAULT 'aprobado'");
  }

  // Migración para bases creadas antes de que existiera el propietario.
  const columnas = db.prepare('PRAGMA table_info(procesos)').all() as { name: string }[];
  if (!columnas.some((c) => c.name === 'user_id')) {
    db.exec('ALTER TABLE procesos ADD COLUMN user_id INTEGER REFERENCES users(id)');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_procesos_user ON procesos(user_id)');
}
