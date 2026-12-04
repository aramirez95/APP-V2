# LBS – acceso a datos y API

LBS tiene dos superficies:

1. **Supabase** (desde el navegador con `supabase-js`): cuentas con **Supabase Auth**, y datos con **funciones RPC** y lecturas de tablas. Todo pasa por las políticas **RLS** de [supabase/schema.sql](../supabase/schema.sql).
2. **API Express** (este repositorio, *opcional desde la migración*): importar y exportar Excel y generar documentos Word. **Por defecto esas operaciones ya se hacen en el navegador** ([MIGRACION-API.md](MIGRACION-API.md)); la API se conserva para poder volver atrás (`VITE_DOCUMENTOS=api`). Recibe el token de Supabase del usuario y consulta la base **con ese token**, así que tiene exactamente sus permisos.

**Tipos de proceso:** `civil`, `penal`, `tutela`.

---

## 1. Cuentas (Supabase Auth)

| Acción | `supabase-js` |
|---|---|
| Registro | `supabase.auth.signUp({ email, password, options: { data: { nombre } } })` |
| Inicio de sesión | `supabase.auth.signInWithPassword({ email, password })` |
| Cierre de sesión | `supabase.auth.signOut()` |
| Cambios de sesión | `supabase.auth.onAuthStateChange(...)` |

- Al registrarse, un trigger crea el perfil en `public.profiles` con `rol = 'usuario'` y `estado = 'pendiente'`. De los metadatos del registro solo se toma `nombre`: nadie puede darse otro rol o estado al registrarse.
- Una cuenta **pendiente** o **rechazada** puede autenticarse en Supabase, pero RLS no le muestra ni le deja tocar ningún dato. La interfaz lee el perfil tras el login y, si no está aprobada, cierra la sesión y explica el motivo.
- Rechazar una cuenta corta su acceso en la siguiente consulta, aunque su token siga vigente.
- El primer `superadmin` se asigna desde el servidor con `npm run superadmin`. Después, un superadmin puede cambiar el nombre y el rol de las demás cuentas desde la pantalla **Usuarios** (`actualizar_perfil_usuario`). Nadie puede quitarse su propio rol de superadmin, así que siempre queda al menos uno.
- **Bloqueo:** un superadmin puede bloquear una cuenta aprobada (no a otro superadmin). Desde ese momento RLS, las RPC y la API la tratan como no autorizada, aunque su sesión de Supabase siga vigente; la app la cierra al volver a la pestaña. Sus procesos siguen a su nombre hasta que se reasignan.
- **Cierre por inactividad:** tras 5 minutos sin actividad (ratón, teclado, desplazamiento o toque) en ninguna pestaña, la app cierra la sesión; un minuto antes avisa con «Seguir conectado». También se aplica al volver con una sesión guardada tras más de ese tiempo. Se ajusta con `VITE_INACTIVIDAD_MINUTOS` (en `web/.env`, al compilar).
- **Reasignación:** solo un superadmin cambia el dueño de un proceso, y solo a una cuenta aprobada: uno o varios desde los listados del tablero, o todos los de una cuenta desde **Usuarios**. Cambiar el dueño no altera la fecha de actualización del proceso.

### Perfil (`public.profiles`)
`{ id (uuid), email, nombre, rol: 'superadmin' | 'usuario', estado: 'pendiente' | 'aprobado' | 'rechazado', created_at }`

- **Lectura:** cada usuario ve su propio perfil; el superadmin ve todos.
- **Escritura:** nadie, ni siquiera el superadmin, escribe directamente en esta tabla.

---

## 2. Datos (Supabase: RPC y tablas)

### Permisos (RLS)

| | Sin sesión | Pendiente / rechazado | Aprobado | Superadmin |
|---|---|---|---|---|
| Ver procesos, detalle y partes | ✗ | ✗ | todos | todos |
| Crear procesos | ✗ | ✗ | ✓, quedan a su nombre | ✓ |
| Modificar o eliminar procesos | ✗ | ✗ | los suyos y los que no tienen dueño | igual |
| Ver perfiles | ✗ | el suyo | el suyo | todos |
| Cambiar el estado de cuentas | ✗ | ✗ | ✗ | ✓, salvo otros superadmin |
| Cambiar nombre y rol de cuentas | ✗ | ✗ | ✗ | ✓, salvo su propio rol |

Un proceso sin dueño (anterior a la autenticación) pasa a ser de quien lo modifica. El dueño no se puede cambiar ni suplantar: lo fija un trigger.

Desde el navegador las tablas **solo se leen**. Cualquier `insert`, `update` o `delete` directo responde `42501`. Para escribir hay que usar `guardar_proceso`, `eliminar_procesos` o `importar_procesos`: validan los datos y comprueban la aprobación y la propiedad (son `SECURITY DEFINER`, con `auth.uid()`).

### Errores
Las funciones lanzan errores con código `PT4xx`, que PostgREST devuelve con ese estado HTTP. El mensaje viene en `error.message` de `supabase-js`.

| Código | Significado |
|---|---|
| `PT400` | Datos inválidos (rol de parte, orden, filtros, etc.) |
| `PT403` | Cuenta no autorizada, o proceso de otro usuario |
| `PT404` | Proceso o usuario inexistente |
| `PT409` | El proceso ya existe |
| `42501` | Operación no permitida (escrituras directas en tablas, funciones sin permiso) |

### Forma de un proceso
```json
{
  "id": 1,
  "tipo": "civil",
  "radicado": "2587540890012005 00025",
  "estado": "Secretaria",
  "jurisdiccion": "Civil",
  "clasificacion": "Ejecutivo",
  "subclasificacion": "Ejecutivo Singular",
  "observaciones": "8 Archivos PDF",
  "user_id": "3f1c…-uuid",
  "detalle": { "auto_seguir_adelante": "Si", "al_despacho": "SI" },
  "partes": [
    { "rol": "demandante", "orden": 1, "tipo_identificacion": "NIT", "identificacion": "8909039388",
      "tarjeta_profesional": null, "nombre": "Bancolombia SA", "telefono": null, "email": null }
  ],
  "created_at": "2026-10-13T20:00:00+00:00",
  "updated_at": "2026-10-13T20:00:00+00:00"
}
```
`user_id` es el uuid de Supabase Auth del dueño, o `null`. Las fechas son ISO 8601 en UTC.

| Tipo | Campos de `detalle` | Roles de `partes` |
|---|---|---|
| `civil` | `auto_seguir_adelante`, `sin_acta_audiencia`, `para_entrar_despacho`, `actuacion_pendiente_secretaria`, `posible_desistimiento_tacito`, `al_despacho` | `demandante`, `demandado` |
| `penal` | `radicado_noticia`, `delito`, `denunciado`, `actas_pendientes`, `audiencia_pendiente` | `denunciante`, `victima`, `apoderado_victima`, `procesado`, `apoderado_procesado` |
| `tutela` | (ninguno) | `accionante`, `accionado` |

### Funciones RPC (`supabase.rpc(nombre, args)`)

| Función | Argumentos | Devuelve |
|---|---|---|
| `buscar_procesos` | `p_tipo`, `p_filtros` (objeto, opcional), `p_limit` (1–200, por defecto 50), `p_offset` | `{ total, items: Proceso[] }` ordenado por radicado |
| `obtener_proceso` | `p_tipo`, `p_radicado` | `Proceso` o `null` |
| `guardar_proceso` | `p_tipo`, `p_proceso` (campos, `detalle`, `partes`), `p_radicado` (solo al modificar) | `Proceso` guardado |
| `eliminar_procesos` | `p_tipo`, `p_radicados` (lista) | nº de procesos borrados |
| `importar_procesos` | `p_procesos`, `p_tipos`, `p_modo` | `{ creados, actualizados, eliminados }` (la usa la API al importar Excel) |
| `resumen_procesos` | `p_tipos` y `p_filtros` opcionales (los mismos filtros que `buscar_procesos`) | filas `{ tipo, estado, jurisdiccion, propio, total }`. Sin argumentos cuenta todo (catálogos); con filtros, lo que muestra el tablero |
| `clasificaciones_procesos` | — | filas `{ valor, total }` |
| `cambiar_estado_usuario` | `p_id`, `p_estado` (`pendiente`, `aprobado`, `rechazado`, `bloqueado`) | perfil actualizado (solo superadmin; nunca a otro superadmin). Desbloquear = volver a `aprobado` |
| `actualizar_perfil_usuario` | `p_id`, `p_nombre` y/o `p_rol` (`null` = sin cambio) | perfil actualizado (solo superadmin; ascender aprueba la cuenta) |
| `reasignar_procesos` | `p_tipo`, `p_radicados` (1–1000), `p_destino` | cuántos cambiaron de dueño (solo superadmin; destino aprobado; todo o nada: un radicado inexistente → 404) |
| `reasignar_procesos_de_usuario` | `p_origen`, `p_destino` | cuántos procesos de `p_origen` pasaron a `p_destino` (solo superadmin) |
| `procesos_por_propietario` | — | `[{user_id, total}]` |
| `procesos_por_anio` | `p_tipos` y `p_filtros` opcionales | `[{anio, total}]` según el año del radicado, con los mismos filtros |

Comportamiento de las funciones:
- **`guardar_proceso`:** valida y normaliza (recorta espacios, vacío → `null`, radicado con espacios simples). Reemplaza el detalle y las partes por completo y lo hace en una sola transacción. Sin `p_radicado` crea el proceso (`PT409` si ya existe). Con `p_radicado` lo modifica (`PT404` si no existe); en ese caso el radicado del argumento manda sobre el del cuerpo. Las partes sin `orden` se numeran por rol.
- **`eliminar_procesos` e `importar_procesos`:** son todo o nada. Si algún proceso es de otro usuario, lanzan `PT403` y no aplican nada.

**Filtros de `buscar_procesos`** (también los acepta `GET /procesos/exportar` como parámetros de URL):

| Clave | Descripción |
|---|---|
| `q` | Texto en el radicado o en el nombre o la identificación de las partes |
| `radicado` | Fragmento del radicado; ignora espacios y mayúsculas |
| `nombre` | Fragmento del nombre de alguna parte |
| `identificacion` | Fragmento de la identificación de alguna parte; ignora puntos y espacios |
| `estado`, `jurisdiccion`, `clasificacion` | Coincidencia exacta sin distinguir mayúsculas. `Sin estado`, `Sin jurisdicción` y `Sin clasificación` seleccionan los vacíos |
| `mios` | `true` limita a los procesos propios |

Los perfiles se leen con `supabase.from('profiles').select(...)`. Las tablas de procesos también se pueden leer con `from()`, pero la app usa las RPC porque devuelven cada proceso completo, con su detalle y sus partes.

---

## 3. API Express

Todas las rutas de `/procesos` exigen `Authorization: Bearer <access_token de Supabase>`. Antes de procesar nada (por ejemplo, antes de recibir un Excel), la API comprueba con Supabase que el token es válido (`401` si falta, es inválido o expiró) y que la cuenta está aprobada (`403`). Los errores tienen la forma `{ "error": "mensaje" }`. Las rutas inexistentes responden `404` en JSON.

- **CORS:** orígenes de `CORS_ORIGIN` (separados por comas). Se expone `Content-Disposition`.
- **Cabeceras de seguridad:** helmet, con una CSP que permite conectar con la propia API y con `SUPABASE_URL`.
- **Frontend:** si existe `WEB_DIST` (por defecto `web/dist`), la API sirve el frontend compilado, con fallback a `index.html` solo para la navegación del navegador.

### `GET /health`
Público. `200 { "status": "ok" }`.

### `GET /procesos/exportar`
Descarga un `.xlsx` con las hojas `CIVIL`, `GARANTIAS Y CONOCIMIENTO` y `TUTELAS`, con la misma disposición de columnas que la importación, así que se puede volver a importar. Parámetros: `tipo` (una sola hoja) y los filtros de `buscar_procesos`.

### `POST /procesos/importar?modo=upsert|sync|eliminar`
Carga masiva desde Excel (`multipart/form-data`, campo `archivo`, `.xlsx`, máx. 20 MB). Las hojas se reconocen por nombre (`CIVIL`, `GARANTIAS Y CONOCIMIENTO`, `TUTELAS`) y la columna A es el radicado. Se guarda todo en una transacción con `importar_procesos`.

| Modo | Efecto |
|---|---|
| `upsert` (por defecto) | Crea los radicados nuevos y actualiza los existentes. `403` (sin aplicar nada) si alguno es de otro usuario. |
| `sync` | Como `upsert`, y además elimina los procesos **propios** de las hojas presentes que no aparecen en el archivo. |
| `eliminar` | Elimina los radicados del archivo. `403` (sin borrar nada) si alguno es de otro usuario. |

`200`:
```json
{ "modo": "upsert", "hojas": ["civil", "penal", "tutela"], "creados": 4, "actualizados": 0, "eliminados": 0,
  "errores": [{ "hoja": "CIVIL", "fila": 3, "mensaje": "Fila sin radicado" }] }
```
- Las filas sin radicado y los radicados duplicados se reportan en `errores`, sin abortar la importación.
- `400`: falta el archivo, no es un Excel válido, no tiene hojas reconocibles o el modo es inválido.
- `413`: el archivo supera 20 MB.

### `GET /procesos/:tipo/:radicado/informe-secretarial`
Descarga el informe secretarial en Word con la fecha del día, el radicado y el cuerpo redactado según el tipo y las partes. Usa la plantilla `templates/informe-secretarial.docx` (marcadores `{{fecha}}`, `{{radicado}}`, `{{cuerpo}}`). `404` si el proceso no existe.

### `POST /procesos/civil/:radicado/oficio`
Solo procesos civiles. Genera un oficio en Word a partir de `templates/oficio-civil.docx`.

- **Cuerpo:**
  - `asunto`: obligatorio, máx. 300 caracteres.
  - `contenido`: obligatorio, máx. 10 000; una línea en blanco separa párrafos.
  - `numero`: opcional, máx. 30.
- **Errores:** `400` (campos faltantes o demasiado largos), `404` (proceso inexistente).
