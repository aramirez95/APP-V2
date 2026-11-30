# Migración a Supabase (Auth + RLS)

Esta guía es para quien hace el cambio de la versión anterior de LBS a Supabase. Esa versión guardaba los datos en SQLite (`data/lbs.db`) y gestionaba las contraseñas con JWT y bcrypt propios. La nueva usa **Supabase Auth** para las cuentas, **PostgreSQL con RLS** para los datos y permisos, y el frontend habla directamente con Supabase. El cambio se hace una sola vez.

## 1. Qué cambia

| | Antes | Ahora |
|---|---|---|
| Cuentas | Tabla `users`, bcrypt y JWT propios | Supabase Auth (`auth.users`) + `public.profiles` (nombre, rol, estado) |
| Contraseñas | Hash bcrypt en `users` | **El mismo hash**, copiado a Supabase Auth: nadie tiene que cambiar su contraseña |
| Permisos | Código de la API | Políticas RLS y funciones SQL ([supabase/schema.sql](../supabase/schema.sql)) |
| Lectura y escritura de datos | `fetch` a la API Express | `supabase-js` desde el navegador |
| API Express | Todo | Solo Excel (importar y exportar) y Word (Informe, Oficio), con el token del usuario |
| Ids de usuario | Enteros | uuid de Supabase Auth (se reasigna el dueño de cada proceso) |
| Primer superadmin | `npm run superadmin` con contraseña | Registrarse en la app y después `npm run superadmin` (solo el email) |

Las reglas no cambian:
- Las cuentas nuevas quedan pendientes y las aprueba un superadmin.
- Solo los usuarios aprobados ven procesos.
- Cada usuario modifica solo los suyos o los que no tienen dueño.
- Las operaciones masivas son "todo o nada".

Con los datos reales (677 procesos, 1.635 partes y 3 cuentas), la migración y las funciones SQL devuelven exactamente los mismos listados y búsquedas que la versión anterior.

## 2. Crear el proyecto de Supabase

1. En [supabase.com](https://supabase.com), crea un proyecto (**New project**) en la región más cercana a los usuarios. Guarda la contraseña de la base.
2. En **Project Settings → API**, anota la **URL** y la **clave pública**: `anon` o `publishable` (`sb_publishable_…`). **No uses la `service_role`/secret key** en ninguna variable de LBS.
3. En **Connect → Session pooler**, copia la cadena de conexión. Es la `DATABASE_URL` que usan los scripts. Si la contraseña tiene caracteres especiales, codifícalos (`@` → `%40`) y no añadas `?sslmode=`.
4. En **Database → SSL Configuration**, descarga el certificado. Úsalo con `DATABASE_SSL=verify` y `DATABASE_SSL_CA=<ruta>`.
5. **Authentication → Providers → Email:**
   - Si dejas activado *Confirm email*, los usuarios nuevos confirman su correo y además esperan la aprobación del superadmin.
   - Los usuarios migrados ya quedan confirmados.
   - El correo integrado de Supabase tiene un límite bajo de envíos por hora. Para producción, configura SMTP propio en **Authentication → Emails → SMTP Settings**.
6. **Authentication → URL Configuration:** pon como *Site URL* la dirección con la que se abre la app.
7. **Plan:**
   - El gratuito pausa el proyecto tras 7 días sin actividad y no incluye respaldos descargables.
   - Para producción se recomienda Pro.

## 3. Aplicar el esquema

```bash
DATABASE_URL='postgresql://postgres.<ref>:<clave>@aws-0-<region>.pooler.supabase.com:5432/postgres' \
DATABASE_SSL=verify DATABASE_SSL_CA=./supabase-ca.crt npm run db:migrar
```
Otra opción es pegar `supabase/schema.sql` en el **SQL Editor**. Es idempotente: tras cada actualización de LBS vuelve a aplicarlo.

Comprueba:
- **Table Editor:** existen `profiles`, `procesos`, `proceso_civil`, `proceso_penal` y `partes`, todas con *RLS enabled*.
- **Advisors → Security Advisor:** no hay avisos de RLS desactivado.

## 4. Copiar los datos (corte)

1. **Detén la versión anterior** para que nadie escriba durante la copia (`nssm stop LBS-API` en Windows).
2. **Copia `data/lbs.db`.** Es la vuelta atrás.
3. **Ejecuta la migración:**

   ```bash
   DATABASE_URL='…' DATABASE_SSL=verify DATABASE_SSL_CA=./supabase-ca.crt \
   SQLITE_PATH=data/lbs.db npm run db:migrar-sqlite
   ```

   Qué hace el script:
   - Lee la base SQLite en **solo lectura** y escribe todo en una transacción. Si algo falla, Supabase queda como estaba.
   - Crea cada cuenta en Supabase Auth con su hash bcrypt y el email confirmado. Su perfil conserva nombre, rol, estado y fecha de alta.
   - Copia los procesos con su dueño ya convertido a uuid, y conserva los ids de los procesos.
   - Se niega a escribir si ya hay perfiles o procesos en el destino. Si ya existe una cuenta con el mismo email en Supabase Auth (por ejemplo, creada desde el panel), bórrala antes.
   - Rechaza cuentas con rol o estado no válidos, o sin hash bcrypt, e indica cuáles.

4. **Compara los totales** que imprime con los del tablero de la versión anterior.

## 5. Poner en marcha la nueva versión

1. Actualiza y compila:
   ```bash
   git pull && npm ci && npm run build && (cd web && npm ci && npm run build)
   ```
   El frontend necesita `web/.env` con `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` y `VITE_API_URL` **al compilar**.
2. En el servicio de la API:
   - **Quita** `JWT_SECRET`, `DB_PATH`, `DATABASE_URL` y las variables `AUTH_RATE_LIMIT_*`.
   - **Añade** `SUPABASE_URL` y `SUPABASE_ANON_KEY` (ver [.env.example](../.env.example) y [DESPLIEGUE.md](DESPLIEGUE.md)).
3. Arranca y prueba:
   - Entra con una cuenta existente y su contraseña de siempre.
   - Comprueba que el tablero muestra los mismos totales.
   - Busca, edita, descarga el Informe y el Oficio, e importa un Excel pequeño.
   - Con el superadmin, aprueba una cuenta de prueba.

**Las sesiones abiertas antes del cambio se pierden:** todos los usuarios inician sesión de nuevo, con la misma contraseña.

## 6. Vuelta atrás

Si algo falla antes de abrir el acceso a todos:
1. Detén la API.
2. Vuelve al commit anterior (`git checkout <commit>`, `npm ci`, `npm run build`).
3. Restaura las variables anteriores (`JWT_SECRET`, `DB_PATH`) y arranca.

Lo que se haya escrito en Supabase después del corte **no** vuelve a SQLite.

## 7. Seguridad: qué revisar en Supabase

- **No hay ninguna clave secreta en el frontend ni en la API.** Si alguna vez se publicó la `service_role` key, regénérala en **Project Settings → API**.
- **RLS en todas las tablas de `public`:** lo comprueba el Security Advisor.
- **Tablas nuevas:** deben llevar `enable row level security`, sus políticas y el `revoke … from anon, authenticated`, como las existentes.
- **Funciones RPC nuevas:** deben ser `security invoker`. Si alguna necesita `security definer`, como `cambiar_estado_usuario`, tiene que comprobar ella misma los permisos.
- **Límite de tiempo:** Supabase corta las consultas del rol `authenticated` a los 8 s. Una importación de Excel muy grande (miles de filas) podría superarlo; la de 677 procesos tarda bastante menos. Si hiciera falta, se sube con `alter role authenticated set statement_timeout = '30s';`.

## 8. Desarrollo y pruebas

- `npm test` aplica el esquema real sobre **PGlite** (Postgres embebido), con una emulación mínima de Supabase: el esquema `auth`, `auth.uid()` y los roles `anon`/`authenticated` ([tests/supabase-shim.sql](../tests/supabase-shim.sql)). Las funciones se ejecutan con el rol `authenticated` y el JWT simulado, igual que PostgREST.
  - [tests/rls.test.ts](../tests/rls.test.ts) intenta, como cada tipo de usuario, lo que la interfaz no ofrece: leer sin sesión, ascenderse a superadmin, modificar procesos ajenos o suplantar al dueño.
- Contra un Supabase local (`npx supabase start`, con Docker):
  ```bash
  TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres npm test
  ```
  **Borra sus datos.**
- El frontend se prueba con Supabase simulado ([web/tests/mockApi.ts](../web/tests/mockApi.ts)).
