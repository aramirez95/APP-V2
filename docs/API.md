# LBS API

API REST del gestor de procesos jurídicos. Todas las respuestas son JSON.

- **Autenticación:** `Authorization: Bearer <token>` (JWT, expira a las 24 h). Solo `/health` y `/auth/*` son públicos.
- **Errores:** `{ "error": "mensaje" }` con el código HTTP correspondiente.
- **Tipos de proceso:** `civil`, `penal`, `tutela`.
- **CORS:** se permiten los orígenes de la variable de entorno `CORS_ORIGIN` (lista separada por comas; por defecto `http://localhost:5173`). El header `Content-Disposition` está expuesto para las descargas.
- **JWT_SECRET:** obligatorio en producción (mín. 32 caracteres). Sin él, fuera de producción se usa un secreto aleatorio por proceso.
- **Límite de intentos:** `/auth/login` y `/auth/register` responden 429 tras `AUTH_RATE_LIMIT_MAX` (20) intentos por IP en `AUTH_RATE_LIMIT_WINDOW_MS` (15 min). Detrás de un proxy, define `TRUST_PROXY` (nº de proxies). Se añaden cabeceras de seguridad con helmet.

| Código | Significado |
|---|---|
| 400 | Datos inválidos |
| 401 | Token ausente, inválido o expirado; credenciales incorrectas |
| 403 | El proceso pertenece a otro usuario (al modificarlo o eliminarlo) |
| 404 | Recurso o tipo inexistente |
| 409 | El recurso ya existe |

---

## Salud

### `GET /health`
Público. Responde `200 { "status": "ok" }`.

---

## Autenticación

### `POST /auth/register`
```json
{ "email": "ana@example.com", "password": "clave-segura-1", "nombre": "Ana" }
```
`201`:
```json
{ "user": { "id": 1, "email": "ana@example.com", "nombre": "Ana", "rol": "usuario", "estado": "pendiente" }, "mensaje": "..." }
```
**No devuelve token:** la cuenta queda `pendiente` y no puede ingresar hasta que un superadmin la apruebe. El email se normaliza a minúsculas. La contraseña debe tener al menos 8 caracteres.
Errores: `400` (email inválido, contraseña corta, campos faltantes), `409` (email ya registrado).

### `POST /auth/login`
```json
{ "email": "ana@example.com", "password": "clave-segura-1" }
```
`200 { user, token }`. Errores: `400` (campos faltantes), `403` (cuenta pendiente o rechazada; solo se informa si la contraseña es correcta), `401` (credenciales inválidas; el mensaje es el mismo para email inexistente y password incorrecto).

### `GET /auth/me`
Requiere token. `200 { "user": { "id", "email", "nombre", "rol", "estado" } }`. `401` si el token no es válido, el usuario ya no existe o su cuenta no está aprobada (se comprueba en cada petición). Sirve para recuperar la sesión al recargar la interfaz.

### Administración de usuarios (solo `superadmin`; `403` para el resto)
- `GET /admin/usuarios[?estado=pendiente|aprobado|rechazado]` → `{ "items": [{ id, email, nombre, rol, estado, created_at }] }`
- `POST /admin/usuarios/:id/aprobar` y `POST /admin/usuarios/:id/rechazar` → usuario actualizado. Rechazar corta el acceso de inmediato. No se puede modificar a un superadmin.

El superadmin se crea con `SUPERADMIN_EMAIL=... SUPERADMIN_PASSWORD=... npm run superadmin` (si el email ya existe, lo promueve y restablece la contraseña). Los usuarios anteriores a esta función quedan aprobados.

---

## Catálogos

### `GET /catalogos`
Requiere token. Valores para construir formularios y filtros:

```json
{
  "tipos": ["civil", "penal", "tutela"],
  "roles": { "civil": ["demandante", "demandado"], "penal": ["..."], "tutela": ["accionante", "accionado"] },
  "detalle": { "civil": ["auto_seguir_adelante", "..."], "penal": ["delito", "..."], "tutela": [] },
  "estados": ["Despacho", "Secretaria", "Sin estado"],
  "jurisdicciones": ["Civil", "Penal", "Sin jurisdicción"],
  "clasificaciones": ["Ejecutivo", "Verbal", "Sin clasificación"],
  "estadosPorTipo": { "civil": ["Despacho"], "penal": ["Secretaria"], "tutela": [] },
  "etiquetasVacias": { "estado": "Sin estado", "jurisdiccion": "Sin jurisdicción", "clasificacion": "Sin clasificación" }
}
```
`estados` y `jurisdicciones` salen de los datos existentes (variantes de mayúsculas y tildes unificadas) y se pueden pasar tal cual como filtro `estado` / `jurisdiccion` del listado. Son texto libre: el servidor no valida contra una lista cerrada.

---

## Procesos

Requieren token. Cada proceso queda asociado al usuario que lo crea (`user_id`). El `radicado` es único por tipo.

**Propiedad:** todos los usuarios autenticados pueden **ver** todos los procesos. Solo el propietario puede **modificar** o **eliminar** el suyo (`403` en caso contrario, incluida la importación y las operaciones masivas, que son todo o nada). Los procesos sin propietario (anteriores a la autenticación) los puede modificar o eliminar cualquiera; al modificarlos pasan a nombre de quien los modificó.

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
  "user_id": 1,
  "detalle": { "auto_seguir_adelante": "Si", "al_despacho": "SI" },
  "partes": [
    { "rol": "demandante", "orden": 1, "tipo_identificacion": "NIT", "identificacion": "8909039388",
      "tarjeta_profesional": null, "nombre": "Bancolombia SA", "telefono": null, "email": null }
  ],
  "created_at": "2026-10-13 20:00:00",
  "updated_at": "2026-10-13 20:00:00"
}
```

**Campos de `detalle` por tipo**

| Tipo | Campos |
|---|---|
| `civil` | `auto_seguir_adelante`, `sin_acta_audiencia`, `para_entrar_despacho`, `actuacion_pendiente_secretaria`, `posible_desistimiento_tacito`, `al_despacho` |
| `penal` | `radicado_noticia`, `delito`, `denunciado`, `actas_pendientes`, `audiencia_pendiente` |
| `tutela` | (sin campos adicionales) |

**Roles de `partes` por tipo**

| Tipo | Roles |
|---|---|
| `civil` | `demandante`, `demandado` |
| `penal` | `denunciante`, `victima`, `apoderado_victima`, `procesado`, `apoderado_procesado` |
| `tutela` | `accionante`, `accionado` |

### Paginación y filtros del listado
Aplican a `GET /procesos`, `GET /procesos/:tipo` y `GET /procesos/exportar` (la exportación ignora `limit` y `offset`).

| Parámetro | Descripción |
|---|---|
| `limit` | Entero entre 1 y 200. Por defecto 50 |
| `offset` | Entero ≥ 0. Por defecto 0 |
| `q` | Texto a buscar en el radicado y en el nombre o la identificación de las partes (sin distinguir mayúsculas) |
| `radicado` | Fragmento del radicado; ignora espacios y mayúsculas |
| `nombre` | Fragmento del nombre de alguna de las partes |
| `identificacion` | Fragmento del número de identificación de alguna parte; ignora puntos y espacios |
| `clasificacion` | Igual que `estado`. `Sin clasificación` selecciona los vacíos |
| `estado` | Coincidencia exacta sin distinguir mayúsculas ni tildes. `Sin estado` selecciona los vacíos |
| `jurisdiccion` | Igual que `estado`. `Sin jurisdicción` selecciona los vacíos |
| `mios` | `true` limita a los procesos del usuario autenticado |

`total` refleja los filtros aplicados. Valores fuera de rango responden `400`.

### `GET /procesos`
Procesos agrupados por tipo, cada uno paginado: `{ "civil": { "total", "items", "limit", "offset" }, "penal": {...}, "tutela": {...} }`.

### `GET /procesos/:tipo`
Lista de un tipo, ordenada por radicado.
`200 { "tipo": "civil", "total": 553, "items": [ ... ], "limit": 50, "offset": 0 }`. `404` si el tipo no existe.

### `GET /procesos/exportar`
Descarga un `.xlsx` con las hojas `CIVIL`, `GARANTIAS Y CONOCIMIENTO` y `TUTELAS` y la misma disposición de columnas que la importación, así que el archivo exportado se puede volver a importar. Parámetros: `tipo` (una sola hoja) y los filtros anteriores. Respuesta con `Content-Disposition: attachment; filename="procesos-todos.xlsx"`.

### `GET /procesos/:tipo/:radicado`
Un proceso. `404` si no existe. El radicado va codificado en la URL (`2587540890012005%2000025`).

### `GET /procesos/:tipo/:radicado/informe-secretarial`
Descarga el informe secretarial en Word (`.docx`) con la fecha del día, el radicado y el cuerpo redactado según el tipo y las partes del proceso. Cualquier usuario autenticado puede generarlo. La plantilla editable está en `templates/informe-secretarial.docx` (marcadores `{{fecha}}`, `{{radicado}}`, `{{cuerpo}}`). `404` si no existe.

### `POST /procesos/civil/:radicado/oficio`
Solo procesos civiles. Genera y descarga un oficio en Word (`.docx`) a partir de `templates/oficio-civil.docx` (marcadores `{{fecha}}`, `{{oficio}}`, `{{radicado}}`, `{{clase}}`, `{{demandantes}}`, `{{demandados}}`, `{{asunto}}`, `{{contenido}}`). Los datos del proceso (radicado, clase, partes con su documento) se rellenan solos.
Cuerpo: `asunto` (obligatorio, máx. 300), `contenido` (obligatorio, máx. 10 000; los saltos de línea se respetan y una línea en blanco separa párrafos) y `numero` (opcional, número de oficio, máx. 30).
Errores: `400` (campos faltantes o demasiado largos), `404` (proceso inexistente).

### `POST /procesos/:tipo`
Crea un proceso. Cuerpo: `radicado` (obligatorio) y, opcionalmente, `estado`, `jurisdiccion`, `clasificacion`, `subclasificacion`, `observaciones`, `detalle`, `partes`.
`201` con el proceso creado. Errores: `400` (datos o rol inválido), `409` (radicado existente).

### `PUT /procesos/:tipo/:radicado`
Reemplaza por completo los campos, el detalle y las partes. El propietario no cambia (salvo que el proceso no tuviera uno). `200` con el proceso; `404` si no existe; `403` si pertenece a otro usuario.

### `DELETE /procesos/:tipo/:radicado`
Elimina un proceso propio. `204`; `404` si no existe; `403` si pertenece a otro usuario.

### `DELETE /procesos/:tipo`
Eliminación masiva. Cuerpo: `{ "radicados": ["...", "..."] }`.
`200 { "eliminados": 2 }`. Los radicados inexistentes se ignoran. Si alguno pertenece a otro usuario responde `403` y **no elimina ninguno**.

### `POST /procesos/importar?modo=upsert|sync|eliminar`
Carga masiva desde Excel (`multipart/form-data`, campo `archivo`, `.xlsx`, máx. 20 MB).
Hojas reconocidas por nombre: `CIVIL`, `GARANTIAS Y CONOCIMIENTO`, `TUTELAS`. La columna A de cada hoja es el radicado.

| Modo | Efecto |
|---|---|
| `upsert` (por defecto) | Crea los radicados nuevos y actualiza los existentes. `403` (sin aplicar nada) si alguno es de otro usuario. |
| `sync` | Como `upsert`, y además elimina los procesos **propios** de las hojas presentes que ya no aparecen en el archivo. |
| `eliminar` | Elimina los radicados del archivo. `403` (sin borrar nada) si alguno es de otro usuario. |

`200`:
```json
{
  "modo": "upsert",
  "hojas": ["civil", "penal", "tutela"],
  "creados": 4,
  "actualizados": 0,
  "eliminados": 0,
  "errores": [{ "hoja": "CIVIL", "fila": 3, "mensaje": "Fila sin radicado" }]
}
```
Las filas sin radicado (con datos) y los radicados duplicados se reportan en `errores` sin abortar la importación. `400` si falta el archivo, no es un Excel válido, no tiene hojas reconocibles o el modo es inválido. `413` si el archivo supera 20 MB.

---

## Dashboard

### `GET /dashboard`
Vista general de los procesos. Requiere token.

| Parámetro | Valores | Defecto | Descripción |
|---|---|---|---|
| `alcance` | `todos`, `mios` | `todos` | `mios` limita todos los desgloses a los procesos del usuario autenticado |

`200`:
```json
{
  "alcance": "todos",
  "total": 677,
  "mios": 120,
  "porTipo": { "civil": 553, "penal": 45, "tutela": 79 },
  "porJurisdiccion": [
    { "jurisdiccion": "Civil", "total": 553 },
    { "jurisdiccion": "CONSTITUCIONAL", "total": 79 }
  ],
  "porEstado": [
    { "estado": "Secretaria", "total": 310 },
    { "estado": "Sin estado", "total": 77 }
  ],
  "estadoPorTipo": {
    "civil":  [{ "estado": "Secretaria", "total": 280 }],
    "penal":  [{ "estado": "Secretaria", "total": 30 }],
    "tutela": []
  }
}
```

- `total`: procesos dentro del alcance. `mios`: procesos del usuario autenticado (independiente del alcance).
- `porTipo` y `estadoPorTipo` incluyen siempre los tres tipos (0 o lista vacía si no hay registros).
- `porJurisdiccion` y `porEstado` van ordenados de mayor a menor. Las variantes de mayúsculas, tildes y espacios se unifican, y se muestra la más frecuente. Los valores nulos o vacíos aparecen como `Sin estado` / `Sin jurisdicción`.
- Los procesos anteriores a la autenticación (sin propietario) cuentan en `total`, pero no en `mios`.
- Errores: `400` (`alcance` inválido), `401` (sin token).
