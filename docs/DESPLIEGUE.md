# Guía de despliegue – LBS en Windows 11

> **Novedad:** desde la migración de [MIGRACION-API.md](MIGRACION-API.md), el Excel y los Word se generan en el navegador, así que **la API de Node (servicio `LBS-API`, `/api` en Caddy, `CORS_ORIGIN`, `VITE_API_URL`) ya no es necesaria** con la configuración por defecto: basta servir los archivos de `web\dist` y tener Supabase. Esta guía describe el despliegue completo con API, que sigue siendo válido y es el que hay que usar para volver atrás (`VITE_DOCUMENTOS=api`). Para publicar solo los archivos estáticos (p. ej. en cdmon) sigue [DESPLIEGUE-CDMON.md](DESPLIEGUE-CDMON.md).

Esta guía describe cómo usar un equipo con **Windows 11** como servidor de LBS. Los pasos de compilación, arranque de la API y el script de respaldo se probaron en local (macOS); los comandos específicos de Windows (servicios, firewall, tareas programadas, Caddy) son la receta estándar y deben validarse en tu equipo.

## 1. Arquitectura

Todo se sirve desde **una sola dirección**, con Caddy como servidor web:

| Ruta | Qué atiende |
|---|---|
| `http(s)://servidor/` | Frontend (archivos estáticos de `web\dist`) |
| `http(s)://servidor/api/...` | API de Node (`127.0.0.1:3000`); Caddy quita el prefijo `/api` |

- **API:** Node.js, instalada como servicio de Windows con NSSM.
- **Cuentas y datos:** **Supabase** (Auth + PostgreSQL con RLS; ver [MIGRACION-SUPABASE.md](MIGRACION-SUPABASE.md)). El navegador de cada usuario se conecta **directamente** a Supabase (`https://<ref>.supabase.co`) para iniciar sesión y leer/guardar procesos; la API de este equipo solo importa/exporta Excel y genera Word. Los equipos de los usuarios y este servidor necesitan salida a Internet hacia Supabase.
- **Caddy:** también como servicio. Sirve el frontend y reenvía `/api` a la API.
- **Plantillas Word:** carpeta `templates\` junto a `dist\`; la API las lee en tiempo de ejecución.

Al usar un solo origen no hay problemas de CORS. La API solo escucha en el equipo; los usuarios llegan únicamente a Caddy.

> Con Postgres pueden correr varias instancias de la API a la vez, pero el límite de intentos de login se cuenta por instancia.

Estructura de carpetas que usa esta guía:

```
C:\lbs\
  app\        código (repositorio)
  web\        frontend compilado (copia de app\web\dist)
  backups\    copias de seguridad
  caddy\      caddy.exe y Caddyfile
  nssm\       nssm.exe
```

## 2. Requisitos y decisiones previas

- Windows 11 Pro o Home, **siempre encendido** y con la suspensión desactivada (Configuración → Sistema → Energía → "Suspender: Nunca").
- **IP fija** para el equipo: reserva la IP en el router (reserva DHCP) o configúrala en Windows.
- Windows Update puede reiniciar el equipo: los servicios arrancan solos, pero define un horario activo (Configuración → Windows Update → Opciones avanzadas → Horas activas).
- Un **administrador local** para instalar y configurar.
- **¿Solo red interna o acceso desde Internet?**
  - **Red interna (oficina):** usa HTTP en el puerto 80 (sección 8, opción A). El tráfico, incluidas las contraseñas, viaja sin cifrar dentro de la red local; acéptalo solo si es una red de confianza.
  - **Internet:** necesitas un dominio apuntando a tu IP pública, redirección de los puertos 80 y 443 en el router, y HTTPS automático con Caddy (opción B). Expón el equipo a Internet solo si sabes mantenerlo actualizado.

## 3. Instalar las herramientas

PowerShell **como administrador**:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install CaddyServer.Caddy     # o descarga caddy.exe desde caddyserver.com
winget install NSSM.NSSM             # o descárgalo desde nssm.cc
```

Cierra y vuelve a abrir PowerShell, y comprueba: `node -v` (debe ser 20 o superior), `git --version`, `caddy version`, `nssm version`.

`better-sqlite3` (módulo nativo) solo se usa para la migración única desde la base SQLite anterior. Si en la sección 5 `npm ci` falla al compilarlo, instala las herramientas de compilación:

```powershell
winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

## 4. Obtener el código

```powershell
mkdir C:\lbs, C:\lbs\backups, C:\lbs\web, C:\lbs\caddy, C:\lbs\nssm
cd C:\lbs
git clone <URL-DEL-REPOSITORIO> app
cd app
git checkout main        # o la rama que vayas a desplegar
```

Copia `nssm.exe` y `caddy.exe` a `C:\lbs\nssm` y `C:\lbs\caddy` si el instalador los dejó en otra ruta (`where.exe nssm`, `where.exe caddy`).

## 5. Compilar la API y el frontend

```powershell
cd C:\lbs\app
npm ci                   # incluye devDependencies: son necesarias para compilar
npm run build            # genera dist\

cd web
npm ci
$env:VITE_API_URL = "http://192.168.1.50/api"     # la dirección con la que los usuarios abrirán la app + /api
$env:VITE_SUPABASE_URL = "https://<ref>.supabase.co"
$env:VITE_SUPABASE_ANON_KEY = "<clave-anon-o-publishable>"   # la PÚBLICA, nunca la service_role
npm run build
robocopy dist C:\lbs\web /MIR
```

- `VITE_API_URL`, `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` se fijan **al compilar** (o en `web\.env`, ver `web\.env.example`). `VITE_API_URL` debe coincidir con la dirección pública de la app (sin barra final). Si cambian, hay que volver a compilar el frontend.
- Si `npm` avisa de scripts de instalación sin aprobar (`better-sqlite3`, `esbuild`), apruébalos con `npm install-scripts approve <paquete>` y repite `npm ci`.
- `robocopy` devuelve códigos 0–7 en éxito; no es un error.

## 6. Variables de entorno de la API

La API ya no guarda secretos propios: actúa con el token de cada usuario y solo necesita la dirección y la clave **pública** del proyecto de Supabase (Project Settings → API).

Registra la API como servicio con NSSM (cambia los valores):

```powershell
$nssm = "C:\lbs\nssm\nssm.exe"
& $nssm install LBS-API "C:\Program Files\nodejs\node.exe" "dist\server.js"
& $nssm set LBS-API AppDirectory C:\lbs\app
& $nssm set LBS-API AppEnvironmentExtra `
  "NODE_ENV=production" `
  "PORT=3000" `
  "SUPABASE_URL=https://<ref>.supabase.co" `
  "SUPABASE_ANON_KEY=<clave-anon-o-publishable>" `
  "CORS_ORIGIN=http://192.168.1.50"
& $nssm set LBS-API Start SERVICE_AUTO_START
& $nssm set LBS-API AppStdout C:\lbs\api.log
& $nssm set LBS-API AppStderr C:\lbs\api.log
& $nssm set LBS-API AppRotateFiles 1
& $nssm set LBS-API AppRotateBytes 5000000
& $nssm start LBS-API
```

| Variable | Descripción |
|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | **Obligatorias en producción.** Proyecto y clave pública (anon o publishable). **Nunca** la `service_role`/secret key. |
| `CORS_ORIGIN` | Origen del frontend, con `http://` o `https://` y sin barra final. Debe coincidir exactamente con lo que los usuarios escriben en el navegador. |

Comprueba que responde: `curl.exe http://127.0.0.1:3000/health` → `{"status":"ok"}`. Los errores quedan en `C:\lbs\api.log`.

Los scripts de administración (esquema, migración, respaldos, superadmin) sí usan una conexión directa a la base: `DATABASE_URL` (Supabase → Connect → *Session pooler*), con `DATABASE_SSL=verify` y `DATABASE_SSL_CA=C:\lbs\supabase-ca.crt` (certificado de Database → SSL Configuration). Contiene la contraseña de la base: defínela solo en la sesión de PowerShell que ejecuta el script o como variable de sistema para la tarea de respaldo (sección 11), nunca en el servicio de la API.

## 7. Primer superadmin

Las cuentas nuevas quedan **pendientes** hasta que un superadmin las apruebe, así que el primero se asciende por consola:

1. Abre la app y **regístrate** con el email del administrador (confirma el correo si Supabase lo pide).
2. Ejecuta el script compilado:

```powershell
cd C:\lbs\app
$env:DATABASE_URL = "<CADENA-DE-CONEXION-SUPABASE>"
$env:DATABASE_SSL = "verify"; $env:DATABASE_SSL_CA = "C:\lbs\supabase-ca.crt"
$env:SUPERADMIN_EMAIL = "admin@ejemplo.com"
node dist\scripts\crear-superadmin.js
Remove-Item Env:DATABASE_URL             # no dejar la contraseña de la base en la sesión
```

3. Vuelve a cargar la app: ya verás la pantalla **Usuarios**. Las contraseñas las gestiona Supabase Auth: el superadmin puede restablecerlas desde **Usuarios** y cada usuario cambia la suya en **Mi cuenta**.

## 8. Caddy (servidor web y proxy)

Crea `C:\lbs\caddy\Caddyfile`. Elige **una** opción.

**Opción A – Red interna, HTTP** (cambia nada más; escucha en el puerto 80):

```caddyfile
{
	auto_https off
}

:80 {
	encode gzip

	handle_path /api/* {
		request_body {
			max_size 25MB
		}
		reverse_proxy 127.0.0.1:3000
	}

	handle {
		root * C:\lbs\web
		try_files {path} /index.html
		file_server
	}
}
```

**Opción B – Internet, HTTPS automático** (necesita dominio y puertos 80/443 abiertos hacia el equipo; Caddy obtiene y renueva el certificado solo):

```caddyfile
app.ejemplo.com {
	encode gzip

	handle_path /api/* {
		request_body {
			max_size 25MB
		}
		reverse_proxy 127.0.0.1:3000
	}

	handle {
		root * C:\lbs\web
		try_files {path} /index.html
		file_server
	}
}
```

En la opción B, `CORS_ORIGIN` debe ser `https://app.ejemplo.com` y `VITE_API_URL` debe ser `https://app.ejemplo.com/api` (compila el frontend con esos valores).

Valida y registra el servicio:

```powershell
C:\lbs\caddy\caddy.exe validate --config C:\lbs\caddy\Caddyfile
& $nssm install LBS-Web C:\lbs\caddy\caddy.exe "run --config C:\lbs\caddy\Caddyfile"
& $nssm set LBS-Web AppDirectory C:\lbs\caddy
& $nssm set LBS-Web Start SERVICE_AUTO_START
& $nssm set LBS-Web AppStdout C:\lbs\caddy\caddy.log
& $nssm set LBS-Web AppStderr C:\lbs\caddy\caddy.log
& $nssm start LBS-Web
```

Si tras reiniciar Caddy el puerto 80 está ocupado, comprueba qué lo usa: `netstat -ano | findstr :80` (IIS u otros servicios web de Windows suelen ser la causa).

## 9. Firewall de Windows

Abre solo los puertos que usa Caddy. El 3000 **no** debe abrirse: la API solo se usa desde el propio equipo.

```powershell
# Opción A (red interna)
New-NetFirewallRule -DisplayName "LBS HTTP" -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow -Profile Private
# Opción B (Internet): además
New-NetFirewallRule -DisplayName "LBS HTTPS" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow
```

`-Profile Private` limita la regla a redes marcadas como "Privada" en Windows. Si la red del equipo está marcada como "Pública", cámbiala en Configuración → Red e Internet, o la regla no aplicará.

## 10. Verificación posterior al despliegue

1. En el servidor: `curl.exe http://127.0.0.1:3000/health` → `{"status":"ok"}`.
2. Desde **otro equipo** de la red: `http://192.168.1.50/` muestra la pantalla de acceso.
3. `http://192.168.1.50/api/health` → `{"status":"ok"}`.
4. Entra con el superadmin, registra un usuario de prueba (en otra ventana privada) y apruébalo en la pantalla de usuarios.
5. Crea un proceso civil y prueba **Informe** y **Oficio**: deben descargar un `.docx`.
6. Importa un Excel pequeño.
7. Reinicia el equipo y confirma que todo vuelve solo (sin iniciar sesión en Windows).

## 11. Copias de seguridad

Los datos están en Supabase. Supabase hace respaldos diarios en los planes de pago (Pro: 7 días; con *Point in Time Recovery*, restauración a cualquier minuto); **el plan gratuito no incluye respaldos descargables**. En cualquier plan conviene además una copia propia, fuera de Supabase, con el script del proyecto: exporta todas las tablas a un `.json.gz` (instantánea coherente, segura con la API en marcha) y borra las de más de 30 días.

Prueba manual:

```powershell
cd C:\lbs\app
$env:DATABASE_URL = "<CADENA-DE-CONEXION-SUPABASE>"; $env:BACKUP_DIR = "C:\lbs\backups"
node dist\scripts\respaldar.js
```

Programa una copia diaria a las 2:00 (PowerShell como administrador):

```powershell
$accion = New-ScheduledTaskAction -Execute "C:\Program Files\nodejs\node.exe" `
  -Argument "dist\scripts\respaldar.js" -WorkingDirectory "C:\lbs\app"
$disparador = New-ScheduledTaskTrigger -Daily -At 2am
$cfg = New-ScheduledTaskSettingsSet -StartWhenAvailable
Register-ScheduledTask -TaskName "LBS Respaldo" -Action $accion -Trigger $disparador -Settings $cfg -User "SYSTEM" -RunLevel Highest
# Variables de sistema que usa la tarea (DATABASE_URL contiene la contraseña: solo administradores pueden leerlas)
[Environment]::SetEnvironmentVariable("DATABASE_URL", "<CADENA-DE-CONEXION-SUPABASE>", "Machine")
[Environment]::SetEnvironmentVariable("DATABASE_SSL", "verify", "Machine")
[Environment]::SetEnvironmentVariable("DATABASE_SSL_CA", "C:\lbs\supabase-ca.crt", "Machine")
[Environment]::SetEnvironmentVariable("BACKUP_DIR", "C:\lbs\backups", "Machine")
```

Variables opcionales: `BACKUP_KEEP_DAYS` (por defecto 30; 0 desactiva el borrado). Cada copia lleva fecha y hora en el nombre (`lbs-2026-11-29T02-00-00Z.json.gz`), así que una copia manual no se pisa con la diaria. Si la base no tiene usuarios (p. ej. `DATABASE_URL` apunta a otro proyecto), el script falla sin guardar ni borrar nada.

**Copia fuera del equipo:** copia `C:\lbs\backups` a un disco externo o a la nube (OneDrive, por ejemplo, apuntando una carpeta sincronizada como `BACKUP_DIR`).

**Restaurar:** en un proyecto de Supabase **vacío** con el esquema aplicado (`node dist\scripts\migrar.js`), ejecuta `node dist\scripts\restaurar.js C:\lbs\backups\<archivo>.json.gz` y apunta `DATABASE_URL` del servicio a ese proyecto. El script nunca mezcla datos con una base que ya los tenga. Prueba la restauración al menos una vez.

## 12. Actualizar a una nueva versión

PowerShell como administrador:

```powershell
cd C:\lbs\app
node dist\scripts\respaldar.js               # copia previa (con DATABASE_URL y BACKUP_DIR definidos)
git pull
npm ci
npm run build
node dist\scripts\migrar.js                  # vuelve a aplicar supabase\schema.sql (idempotente; con DATABASE_URL)
C:\lbs\nssm\nssm.exe restart LBS-API

cd web
npm ci
$env:VITE_API_URL = "http://192.168.1.50/api"
npm run build
robocopy dist C:\lbs\web /MIR
```

El esquema (tablas, políticas RLS y funciones) vive en `supabase\schema.sql` y la API **no** lo modifica: hay que volver a aplicarlo (con `migrar.js` o pegándolo en el SQL Editor de Supabase) antes de reiniciar. No hay vuelta atrás automática: por eso la copia previa es obligatoria.

**Rollback:** `git checkout <commit-anterior>`, repetir la compilación y, si hubo cambios de esquema, restaurar la copia previa.

## 13. Lista de comprobación

- [ ] Equipo con IP fija, sin suspensión y con horas activas de Windows Update definidas.
- [ ] `SUPABASE_URL` y la clave **pública** en el servicio `LBS-API` y al compilar el frontend; ninguna `service_role` en el equipo.
- [ ] Supabase: *Site URL* con la dirección de la app y SMTP propio si se exige confirmar el email.
- [ ] `CORS_ORIGIN` y `VITE_API_URL` coinciden con la dirección real que usan los usuarios.
- [ ] Servicios `LBS-API` y `LBS-Web` en inicio automático y verificados tras un reinicio.
- [ ] Firewall: solo puertos 80 (y 443 si hay HTTPS); el 3000 cerrado.
- [ ] HTTPS si la aplicación es accesible desde Internet.
- [ ] Superadmin creado con contraseña única y larga.
- [ ] Scripts de administración con `DATABASE_URL`, `DATABASE_SSL=verify` y el certificado de Supabase.
- [ ] Respaldo diario programado, copiado fuera del equipo y restauración probada.
- [ ] `templates\` presente junto a `dist\` en `C:\lbs\app`.
- [ ] `npm audit` revisado (quedan 2 avisos moderados de `uuid` vía `exceljs`, sin corrección sin cambios mayores).

## 14. Problemas frecuentes

| Síntoma | Causa probable |
|---|---|
| El servicio `LBS-API` se detiene al instante | Faltan `SUPABASE_URL` o `SUPABASE_ANON_KEY`. Mira `C:\lbs\api.log`. |
| "Credenciales inválidas" con la contraseña correcta tras migrar | La cuenta no se migró (revisa la salida de `db:migrar-sqlite`) o se creó otra con el mismo email en Supabase Auth. |
| "Confirma tu email" al entrar | *Confirm email* está activado en Supabase y el usuario no abrió el enlace. Reenvíalo desde Authentication → Users. |
| "No se pudo usar la base de datos: … ENOTFOUND / ETIMEDOUT" | El equipo no tiene IPv6 y se usó la conexión directa (`db.<ref>.supabase.co`): usa la cadena del *Session pooler*. |
| "… self-signed certificate in certificate chain" | `DATABASE_SSL=verify` sin `DATABASE_SSL_CA` o con otro certificado: descarga el de tu proyecto. |
| "… relation \"users\" does not exist" | Faltan las migraciones: `node dist\scripts\migrar.js`. |
| Error al instalar `better-sqlite3` | Faltan las herramientas de compilación (sección 3) o los scripts de instalación no están aprobados. Solo hace falta para migrar desde SQLite. |
| Funciona en el servidor pero no desde otros equipos | Firewall sin regla para el puerto 80, o la red está marcada como "Pública" (la regla es solo para "Privada"). |
| La pantalla carga pero muestra "No se pudo conectar con el servidor" | El navegador no llega a Supabase (`VITE_SUPABASE_URL` incorrecto al compilar o sin salida a Internet), o —solo al importar/descargar— `VITE_API_URL` incorrecto o `CORS_ORIGIN` no coincide con la dirección del navegador. |
| "Demasiados intentos" al entrar o registrarse | Límite de Supabase Auth por IP: con todos detrás de la misma IP pública, súbelo en Authentication → Rate Limits. |
| Subir un Excel falla con 413 | `max_size` de Caddy menor que el archivo (el máximo de la API es 20 MB). |
| Recargar una página interna da 404 | Falta `try_files {path} /index.html` en el Caddyfile. |
| Caddy no arranca por el puerto 80 | Otro servicio (IIS, etc.) lo usa: `netstat -ano \| findstr :80`. |
| Error al generar Informe u Oficio | Falta la carpeta `templates\` junto a `dist\`, o el servicio no tiene acceso a ella. |
| `nssm` no se reconoce | Cierra y vuelve a abrir PowerShell tras instalar, o usa la ruta completa `C:\lbs\nssm\nssm.exe`. |
