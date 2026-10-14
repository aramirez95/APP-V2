# LBS API

API REST del gestor de procesos jurídicos. Todas las respuestas son JSON.

- **Autenticación:** `Authorization: Bearer <token>` (JWT, expira a las 24 h). Solo `/health` y `/auth/*` son públicos.
- **Errores:** `{ "error": "mensaje" }` con el código HTTP correspondiente.
- **Tipos de proceso:** `civil`, `penal`, `tutela`.

| Código | Significado |
|---|---|
| 400 | Datos inválidos |
| 401 | Token ausente, inválido o expirado; credenciales incorrectas |
| 403 | El proceso pertenece a otro usuario |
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
{ "user": { "id": 1, "email": "ana@example.com", "nombre": "Ana" }, "token": "<jwt>" }
```
El email se normaliza a minúsculas. La contraseña debe tener al menos 8 caracteres.
Errores: `400` (email inválido, contraseña corta, campos faltantes), `409` (email ya registrado).

### `POST /auth/login`
```json
{ "email": "ana@example.com", "password": "clave-segura-1" }
```
`200`: misma forma que el registro. Errores: `400` (campos faltantes), `401` (credenciales inválidas; el mensaje es el mismo para email inexistente y password incorrecto).

---

## Procesos

Requieren token. Cada proceso queda asociado al usuario que lo crea (`user_id`). El `radicado` es único por tipo.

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

### `GET /procesos`
Todos los procesos agrupados por tipo: `{ "civil": { "total", "items" }, "penal": {...}, "tutela": {...} }`.

### `GET /procesos/:tipo`
Lista de un tipo, ordenada por radicado. Parámetros opcionales: `limit`, `offset` (enteros ≥ 0).
`200 { "tipo": "civil", "total": 553, "items": [ ... ] }`. `404` si el tipo no existe.

### `GET /procesos/:tipo/:radicado`
Un proceso. `404` si no existe. El radicado va codificado en la URL (`2587540890012005%2000025`).

### `POST /procesos/:tipo`
Crea un proceso. Cuerpo: `radicado` (obligatorio) y, opcionalmente, `estado`, `jurisdiccion`, `clasificacion`, `subclasificacion`, `observaciones`, `detalle`, `partes`.
`201` con el proceso creado. Errores: `400` (datos o rol inválido), `409` (radicado existente).

### `PUT /procesos/:tipo/:radicado`
Reemplaza por completo los campos, el detalle y las partes. El propietario no cambia. `200` con el proceso; `404` si no existe.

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
| `upsert` (por defecto) | Crea los radicados nuevos y actualiza los existentes. |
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
Las filas sin radicado (con datos) y los radicados duplicados se reportan en `errores` sin abortar la importación. `400` si falta el archivo, no es un Excel válido, no tiene hojas reconocibles o el modo es inválido.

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
