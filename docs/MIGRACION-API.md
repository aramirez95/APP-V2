# Migración de la API (Excel y Word) al navegador

Hasta ahora, **importar y exportar Excel** y **generar los Word** (Informe secretarial y Oficio) los hacía la API Express. Desde esta migración se hacen **en el propio navegador**, y la aplicación solo necesita archivos estáticos y Supabase.

La API Express **no se ha borrado**: sigue en el repositorio, con sus pruebas, y se puede volver a usar con un cambio de configuración (ver [Rollback](#rollback)).

## Qué cambió

| Operación | Antes | Ahora (modo por defecto) |
|---|---|---|
| Exportar Excel | La API pedía los procesos a Supabase y devolvía el `.xlsx` | El navegador pide las páginas de 200 con `buscar_procesos`, genera el `.xlsx` y lo descarga |
| Importar Excel | El navegador subía el archivo a la API, que lo leía y llamaba a `importar_procesos` | El navegador lee el `.xlsx` y llama directamente a `importar_procesos` |
| Informe secretarial / Oficio | La API rellenaba la plantilla con los datos de `obtener_proceso` | El navegador descarga la plantilla, la rellena con los datos de `obtener_proceso` y la descarga |

**La seguridad no cambia:** quien decide qué se puede leer o escribir sigue siendo Supabase (`es_aprobado()`, RLS y las funciones SQL, que validan los datos y la propiedad de los procesos). La API nunca tuvo privilegios propios; actuaba con el token del usuario.

## Dónde está el código

| Qué | Dónde |
|---|---|
| Lectura y escritura de Excel, relleno de Word | [web/src/lib/documentos/](../web/src/lib/documentos/) (`excel.ts`, `informe.ts`, `oficio.ts`) |
| Plantillas Word para el navegador | [web/public/plantillas/](../web/public/plantillas/) |
| Interruptor navegador / API y lógica de cada operación | [web/src/api/procesos.ts](../web/src/api/procesos.ts) y [web/src/api/documentos.ts](../web/src/api/documentos.ts) |
| API Express (se conserva) | [src/](../src/) y [templates/](../templates/) |

Los módulos de `lib/documentos` son el código de la API con los cambios mínimos: `Buffer` pasa a `Uint8Array` y la plantilla llega como argumento en vez de leerse de disco. La lógica es la misma.

ExcelJS (≈ 934 KB) y JSZip (≈ 98 KB) se cargan **solo al primer uso** (`import()` dinámico), así que el tablero pesa casi lo mismo que antes.

## Configuración

| Variable (al compilar el frontend, `web/.env`) | Efecto |
|---|---|
| `VITE_DOCUMENTOS` sin definir o `navegador` | Modo por defecto: Excel y Word en el navegador. **No hace falta la API ni `VITE_API_URL`.** |
| `VITE_DOCUMENTOS=api` | Rollback: vuelve a usar la API Express (necesita `VITE_API_URL` y la API en marcha). |

## Rollback

Tres niveles, de menos a más drástico. En todos se conservan los datos, porque la base de datos y las funciones SQL no han cambiado.

**1. Volver a la API sin tocar el código** (lo habitual: algo falla en el navegador de alguien)

1. En `web/.env`: `VITE_DOCUMENTOS=api` y `VITE_API_URL=https://<dirección de la API>`.
2. Tener la API en marcha, con `CORS_ORIGIN` igual a la dirección de la aplicación (ver [DESPLIEGUE.md](DESPLIEGUE.md), secciones 6 y 8).
3. Recompilar el frontend (`cd web && npm run build`) y volver a publicar `web/dist`.

**2. Volver al código anterior a la migración**

```
git checkout pre-migracion-api     # etiqueta con el estado exacto anterior
```

Después, compilar y desplegar como siempre. Para dejarlo como versión vigente: `git revert` de los commits de la migración, o una rama nueva desde esa etiqueta.

**3. Quitar solo una parte**: cada operación está en su propia función de [web/src/api/documentos.ts](../web/src/api/documentos.ts), con su equivalente por API en [web/src/api/procesos.ts](../web/src/api/procesos.ts).

## Diferencias de comportamiento

- **Fecha de los documentos Word:** la pone el reloj del equipo del usuario (antes, el del servidor). Si el reloj está mal, la fecha del documento saldrá mal.
- **Metadatos del `.xlsx`:** las fechas de creación y modificación del archivo (`docProps/core.xml`) son las del momento de la descarga. Hojas, estilos y textos son idénticos a los de la API.
- **Plantillas visibles sin sesión:** al ser archivos estáticos (`/plantillas/*.docx`) cualquiera puede descargarlas sin iniciar sesión. Son formularios en blanco. Si algún día fueran sensibles, se pueden mover a un bucket privado de Supabase Storage.
- **Límite de 20 MB** para el Excel: se mantiene, ahora comprobado en el navegador antes de leer el archivo.
- **Archivos muy grandes:** leer o escribir miles de filas bloquea la pantalla unos segundos (en las pruebas, 60.000 procesos tardaron 2–4 s y hasta ≈ 640 MB de memoria). Con el uso normal (cientos o pocos miles de procesos) es imperceptible.

## Plantillas duplicadas

Las plantillas existen dos veces mientras se conserve la API: `templates/` (la usa la API) y `web/public/plantillas/` (las usa el navegador). Una prueba ([web/tests/documentos.test.ts](../web/tests/documentos.test.ts)) falla si dejan de ser idénticas, para que no se editen por separado.

## Verificación realizada

- **Antes de migrar (fase 0):** en Chrome, con el Excel real de 677 procesos, la lectura dio exactamente los mismos datos que la API; el `.xlsx` exportado tuvo las 12 partes internas idénticas; y los informes y el oficio salieron idénticos. Con una política de seguridad (CSP) estricta, sin `unsafe-eval`, también funciona.
- **Después de migrar, con datos reales:** se descargaron desde la pantalla el Excel (677 procesos), un informe y un oficio, y se compararon con los que entrega la API:
  - Informe y oficio: `word/document.xml` idéntico.
  - Excel: idéntico salvo las fechas de `docProps/core.xml`.
  - Ninguna petición a la API Express durante las descargas.
- **Pruebas automáticas:** [web/tests/documentos.test.ts](../web/tests/documentos.test.ts) (lógica de Excel y Word), [web/tests/documentos-navegador.test.tsx](../web/tests/documentos-navegador.test.tsx) (la interfaz en modo navegador) y las pruebas de tablero y formularios ejecutadas con `VITE_DOCUMENTOS=api` (el modo de rollback).
- **No se probó contra los datos reales:** la importación a Supabase (para no modificar los procesos). Está cubierta por las pruebas automáticas y por las pruebas de la base ([tests/rls.test.ts](../tests/rls.test.ts)).
- **Navegadores:** solo Chrome. Conviene una prueba manual en Firefox y Safari antes de retirar la API.

## Retirar la API definitivamente (cuando haya confianza)

Solo cuando el modo navegador lleve un tiempo funcionando bien en los equipos del despacho:

1. Borrar `src/app.ts`, `src/server.ts`, `src/modules/`, `src/shared/http-error.ts` y las pruebas que dependen de ellos (`tests/procesos.test.ts`, `tests/informe-secretarial.test.ts`, `tests/health.test.ts`, la parte HTTP de `tests/api-cliente.test.ts`).
2. Quitar de `package.json` `express`, `helmet`, `multer`, `cors`, `exceljs` y `jszip`. Conservar `pg` y los scripts de `src/scripts/` (migración, respaldos, superadmin), que no dependen de la API.
3. Borrar `templates/` (la copia de la API) y la prueba de plantillas idénticas.
4. Quitar de `web/src/api/procesos.ts` las ramas `viaApi()` y `descargar`/`request` de Excel y Word, y de `web/tests` las pruebas con `VITE_DOCUMENTOS=api`.
5. Actualizar [DESPLIEGUE.md](DESPLIEGUE.md): sin servicio `LBS-API` ni `/api` en Caddy, y sin `CORS_ORIGIN` ni `VITE_API_URL`. Con eso, la aplicación cabe en un hosting estático.

Al retirarla, la etiqueta `pre-migracion-api` sigue siendo el punto de vuelta.
