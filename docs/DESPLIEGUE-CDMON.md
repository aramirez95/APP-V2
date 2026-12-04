# Publicar LBS en cdmon (hosting estático, sin API)

Desde que el Excel y los Word se generan en el navegador ([MIGRACION-API.md](MIGRACION-API.md)), LBS se compone solo de:

- **Archivos estáticos** (la carpeta `web/dist`), que van en el hosting de cdmon.
- **Supabase**, donde ya están las cuentas y los datos (no hay que desplegar nada allí).

No hace falta Node, ni la API Express, ni Caddy, ni un equipo siempre encendido.

> **Qué se verificó y qué no.** El contenido de `dist`, el `.htaccess` y la política de seguridad se probaron en Chrome con la aplicación real (inicio de sesión, tablero, descarga de Excel, informe y oficio, recarga en rutas internas). **No se probó en el panel real de cdmon**: los nombres de menús y carpetas de abajo son orientativos, y lo que dependa de su servidor (que el `.htaccess` esté permitido, los módulos `mod_rewrite` y `mod_headers`, el certificado SSL) hay que confirmarlo allí.

## 1. Qué necesitas

| Qué | Detalle |
|---|---|
| **Un dominio o subdominio** | La aplicación debe publicarse en la **raíz** (`https://app.tudominio.com/` o `https://tudominio.com/`), no en una subcarpeta (`/lbs/`). |
| **Hosting de cdmon con Apache** | Basta el plan más sencillo: solo sirve archivos. Debe permitir `.htaccess` (el hosting de cdmon es LAMP). |
| **Certificado SSL (HTTPS)** | Obligatorio: la aplicación maneja contraseñas. Se activa desde el panel de cdmon. |
| **Acceso FTP o gestor de archivos** | Para subir los archivos. |
| **Proyecto de Supabase** | El que ya usas. Necesitas su **URL** y su **clave pública** (anon/publishable). Nunca la `service_role`. |
| **Un equipo con Node.js 22.9 o superior y Git** | Solo para compilar, una vez por versión. Puede ser el tuyo. |

## 2. Compilar la aplicación

En tu computador, con la rama `main` actualizada:

```
git checkout main && git pull
cd web
npm ci
```

Crea o edita `web/.env` con los valores del proyecto de Supabase (Project Settings → API):

```
VITE_SUPABASE_URL=https://<ref-del-proyecto>.supabase.co
VITE_SUPABASE_ANON_KEY=<clave-anon-o-publishable>
```

- **No pongas** `VITE_DOCUMENTOS=api` ni `VITE_API_URL`: no hay API. Si tu `web/.env` actual tiene `VITE_API_URL=http://localhost:3001`, bórrala para evitar confusiones.
- Todo lo que empieza por `VITE_` queda **dentro de los archivos públicos**: por eso solo va la clave pública.

Compila:

```
npm run build
```

Se genera `web/dist` (unos 2 MB, 18 archivos), con `index.html`, `assets/`, `plantillas/` y el archivo oculto **`.htaccess`**.

## 3. Configurar Supabase para el dominio

En el panel de Supabase → **Authentication → URL Configuration**:

- **Site URL:** `https://tu-dominio.com`
- **Redirect URLs:** añade `https://tu-dominio.com/**`

Si en Authentication se exige confirmar el correo, configura un servidor de correo propio (**SMTP**): el que trae Supabase tiene un límite muy bajo de correos por hora.

## 4. Subir los archivos a cdmon

1. Entra al panel de cdmon, elige el dominio y abre el **gestor de archivos** o los datos de **FTP**.
2. Ve a la carpeta pública del dominio (suele llamarse `public_html`, `www` o `htdocs`; confírmalo en el panel).
3. Sube **el contenido** de `web/dist` (no la carpeta `dist` en sí), de modo que `index.html` quede directamente en esa carpeta.
4. **Asegúrate de que se subió `.htaccess`.** Los archivos que empiezan por punto están ocultos: en tu cliente FTP activa "mostrar archivos ocultos" (en FileZilla: Servidor → Forzar mostrar archivos ocultos). Sin él, al recargar una página interna saldrá un error 404.

Quedará así:

```
public_html/
  .htaccess
  index.html
  favicon.svg
  assets/        (JavaScript, estilos y tipografías)
  plantillas/    (informe-secretarial.docx, oficio-civil.docx)
```

## 5. Activar HTTPS

1. En el panel de cdmon, activa el **certificado SSL** del dominio y comprueba que `https://tu-dominio.com` abre.
2. Después edita `.htaccess` y **quita los `#`** de las líneas marcadas para (a) redirigir todo a HTTPS y (b) `Strict-Transport-Security`. Hazlo solo con el certificado funcionando: si no, el sitio dejaría de abrir.

## 6. Verificar

Abre `https://tu-dominio.com` y comprueba:

1. Aparece la pantalla de acceso y puedes entrar con tu usuario.
2. El tablero muestra los indicadores, los gráficos y las tablas.
3. **Recarga la página** estando en `/tablero` y en `/usuarios`: no debe dar 404.
4. **Exportar Excel**, **Informe** y **Oficio** descargan sus archivos.
5. Prueba una **carga masiva** con un Excel pequeño de prueba, en modo "Agregar y actualizar".
6. Registra un usuario de prueba, apruébalo desde **Usuarios**, y vuelve a entrar con él.

## 7. Publicar una versión nueva

```
git pull
cd web && npm ci && npm run build
```

Sube de nuevo el contenido de `web/dist`, sobrescribiendo. Los archivos de `assets/` cambian de nombre en cada compilación, así que puedes borrar los antiguos para no acumular. Si alguien ve la versión anterior, que recargue con `Ctrl+F5`.

Si hubo cambios en la base de datos (`supabase/schema.sql`), aplícalos **antes** de publicar la versión nueva: `npm run db:migrar` desde tu equipo (usa `DATABASE_URL`, ver [MIGRACION-SUPABASE.md](MIGRACION-SUPABASE.md)).

## 8. Copias de seguridad

Los datos están en Supabase. Además de sus respaldos (los descargables son de los planes de pago), conviene una copia propia:

```
npm run respaldar
```

Se ejecuta desde tu equipo (con `DATABASE_URL`) y guarda un `.json.gz` en `backups/`. Hazla de forma periódica y guarda una copia fuera del equipo. Detalles en [DESPLIEGUE.md](DESPLIEGUE.md), sección 11.

## 9. Problemas frecuentes

| Síntoma | Causa probable |
|---|---|
| **404 al recargar** `/tablero` | No se subió `.htaccess`, o el hosting no permite `mod_rewrite`. Consulta a soporte de cdmon. |
| **Página en blanco** | Abre la consola del navegador (F12). Si dice que algo "violates the Content Security Policy": usas un dominio propio de Supabase (cámbialo en `connect-src` del `.htaccess`). |
| **"No se pudo conectar con el servidor"** | `VITE_SUPABASE_URL` incorrecta al compilar. Corrígela en `web/.env` y recompila. |
| **"Confirma tu email antes de ingresar"** | Authentication tiene activada la confirmación y el usuario no abrió el enlace. Reenvíalo desde Supabase → Authentication → Users. |
| **Informe u Oficio dicen "No se encontró la plantilla"** | Falta la carpeta `plantillas/` en el servidor, o no se subió completa. |
| **"Demasiados intentos"** al entrar | Límite de Supabase Auth por IP: súbelo en Authentication → Rate Limits. |
| **Error 500 tras subir `.htaccess`** | El servidor no admite alguna directiva. Todas van dentro de `<IfModule>`, pero si ocurre, renombra el archivo temporalmente y pide a soporte qué módulos están activos. |
| **Sigue viendo la versión antigua** | Caché del navegador: `Ctrl+F5`. |

## 10. Preguntas para el soporte de cdmon

Si algo no funciona, estas son las preguntas concretas:

1. ¿Mi plan permite `.htaccess` con `mod_rewrite` y `mod_headers`?
2. ¿Cómo activo el certificado SSL (Let's Encrypt) del dominio?
3. ¿Cuál es la carpeta pública del dominio y cómo accedo por FTP/SFTP?

## 11. Volver atrás

- **Aplicación:** guarda la carpeta `dist` de cada versión publicada; para volver, vuelve a subirla.
- **API Express (Excel y Word por servidor):** solo si algún día se necesita, ver el apartado "Rollback" de [MIGRACION-API.md](MIGRACION-API.md). Requeriría un servidor aparte para la API, porque el hosting de cdmon no ejecuta Node.
