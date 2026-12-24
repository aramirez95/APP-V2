# LBS – Gestor de procesos jurídicos

SPA (React 19 + Vite) con **Supabase** (Auth + PostgreSQL con RLS) y una API pequeña (Express 5 + TypeScript) para gestionar procesos civiles, penales y de tutela. Incluye importación y exportación Excel, documentos Word, tablero y aprobación de cuentas por un superadmin.

## Arquitectura

| Pieza | Qué hace |
|---|---|
| **Supabase Auth** | Registro, inicio de sesión y sesiones (`signUp`, `signInWithPassword`, `onAuthStateChange`). |
| **Supabase Postgres** | Datos y reglas de negocio: tablas, políticas RLS y funciones RPC en [supabase/schema.sql](supabase/schema.sql). |
| **Frontend** (`web/`) | Habla directamente con Supabase mediante `supabase-js`, usando solo la clave pública. |
| **Excel y Word** (`web/src/lib/documentos/`) | Importar y exportar Excel y generar Word (Informe secretarial, Oficio) se hace **en el navegador**: no hace falta ningún servidor propio. Ver [docs/MIGRACION-API.md](docs/MIGRACION-API.md). |
| **API Express** (`src/`, *opcional*) | Hacía lo anterior en un servidor. Se conserva para poder volver atrás (`VITE_DOCUMENTOS=api`) y es lo único que sirve si se quiere ese modo. Consulta Supabase con el token del usuario, así que tiene sus mismos permisos. |

La seguridad no depende del frontend. Las políticas RLS impiden ver datos sin una cuenta aprobada y modificar procesos ajenos, aunque alguien use la API REST de Supabase directamente. Las pruebas de [tests/rls.test.ts](tests/rls.test.ts) lo verifican. Detalles en [docs/API.md](docs/API.md).

## Requisitos
- Node.js >= 22.9
- Un proyecto de Supabase (o `npx supabase start` en local, con Docker)

## Instalación
```bash
npm install            # API y scripts (raíz)
cd web && npm install  # frontend
```

## Configuración

1. **Esquema:** aplica [supabase/schema.sql](supabase/schema.sql) con `DATABASE_URL=… npm run db:migrar`, o pégalo en el SQL Editor de Supabase. Se puede repetir en cada actualización.
2. **Variables de la API:** ver [.env.example](.env.example).

   | Variable | Descripción |
   |---|---|
   | `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Proyecto y clave **pública** (anon o publishable). **Obligatorias en producción.** |
   | `PORT` | Puerto HTTP (por defecto `3000`) |
   | `CORS_ORIGIN` | Orígenes permitidos, separados por coma (por defecto `http://localhost:5173`) |
   | `WEB_DIST` | Carpeta del frontend compilado que se sirve si existe (por defecto `web/dist`) |
   | `DATABASE_URL`, `DATABASE_SSL`, `DATABASE_SSL_CA` | **Solo para los scripts de administración** (esquema, migración, respaldos, superadmin). La API no los usa. |

3. **Variables del frontend:** van en `web/.env`; ver [web/.env.example](web/.env.example).

   | Variable | Descripción |
   |---|---|
   | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Proyecto y clave **pública**. Nunca la `service_role`. |
   | `VITE_DOCUMENTOS` | `navegador` (por defecto): Excel y Word en el navegador. `api`: usa la API Express (rollback) |
   | `VITE_API_URL` | Solo con `VITE_DOCUMENTOS=api`: URL de la API Express (vacío = mismo origen) |

4. **Supabase Auth:** en Authentication → Providers → Email decide si exiges confirmar el email. La app funciona de las dos formas. En URL Configuration pon la dirección de la app como *Site URL*.

## Primer superadmin
Las cuentas nuevas quedan pendientes hasta que un superadmin las apruebe. Para crear el primero:
1. Regístrate en la app.
2. Ejecuta:
   ```bash
   SUPERADMIN_EMAIL=admin@ejemplo.com DATABASE_URL=… npm run superadmin
   ```

Después, ese administrador puede editar el nombre y el rol de las demás cuentas en la pantalla **Usuarios**.

## Perfiles

| Perfil | Qué puede hacer |
|---|---|
| **Administrador** (`superadmin`) | Todo: procesos de cualquier responsable (ver, crear, modificar, eliminar, importar), aprobar y bloquear cuentas, restablecer contraseñas, cambiar roles, reasignar y eliminar usuarios. |
| **Funcionario** (`funcionario`) | Ver, crear, modificar, eliminar e importar los procesos de **todos**, sin cambiar su responsable. No administra cuentas ni reasigna procesos. |
| **Usuario** (`usuario`, el de las cuentas nuevas) | Solo consulta, y únicamente lo que busca: sin buscar por radicado, nombre o identificación no ve procesos. No crea, modifica, elimina ni importa. |

Esto lo aplica la base de datos (RLS y funciones de [supabase/schema.sql](supabase/schema.sql)), no solo la interfaz: el perfil *usuario* ni siquiera puede leer las tablas directamente. La sincronización masiva de Excel («sync») sigue limitada a los procesos propios, para no borrar los ajenos por error.

Las contraseñas las gestiona Supabase Auth. El superadmin puede restablecer la de cualquier usuario desde **Usuarios**, y cada usuario puede cambiar la suya en **Mi cuenta**.

## Desarrollo
```bash
npm run dev            # API con recarga en :3000
cd web && npm run dev  # frontend en :5173
```

## Pruebas y build
```bash
npm run typecheck && npm test          # API, RLS y funciones SQL sobre PGlite (Postgres embebido)
cd web && npm test && npm run build    # frontend (Supabase simulado)
npm run build                          # API -> dist/
```
Para probar contra un Postgres real, por ejemplo `npx supabase start`:
```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm test
```
**¡Esto borra los datos de esa base!**

## Producción
```bash
npm run build && (cd web && npm run build)
node --env-file=.env dist/server.js    # sirve también web/dist
```

## Respaldos
Además de los respaldos de Supabase, `npm run respaldar` exporta perfiles, cuentas (con el hash de la contraseña) y procesos a `backups/lbs-<fecha-hora>.json.gz`. Variables: `BACKUP_DIR`, `BACKUP_KEEP_DAYS`. El respaldo se restaura en un proyecto vacío con `npm run restaurar -- <archivo>`. **Trata los respaldos como información sensible.**

## Documentación
- [docs/API.md](docs/API.md): Supabase (Auth, RLS, RPC) y API Express.
- [docs/MIGRACION-API.md](docs/MIGRACION-API.md): Excel y Word en el navegador, y cómo volver a la API.
- [docs/DESPLIEGUE-CDMON.md](docs/DESPLIEGUE-CDMON.md): publicar solo los archivos estáticos en un hosting como cdmon (sin API).
- [docs/MIGRACION-SUPABASE.md](docs/MIGRACION-SUPABASE.md): migración desde la versión con SQLite y autenticación propia.
- [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md): servidor Windows 11.
