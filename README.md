# LBS – Gestor de procesos jurídicos

API REST (Express 5 + TypeScript + SQLite) y SPA (React 19 + Vite) para gestionar procesos civiles, penales y de tutela, con importación/exportación Excel, dashboard y aprobación de cuentas por un superadmin.

## Requisitos
- Node.js >= 20

## Instalación
```bash
npm install            # API (raíz)
cd web && npm install  # frontend
```

## Variables de entorno

### API
| Variable | Descripción | Por defecto |
|---|---|---|
| `JWT_SECRET` | Secreto de firma (mín. 32 caracteres). **Obligatorio en producción.** | aleatorio por proceso (solo desarrollo) |
| `PORT` | Puerto HTTP | `3000` |
| `DB_PATH` | Ruta de la base SQLite | `data/lbs.db` |
| `CORS_ORIGIN` | Orígenes permitidos, separados por coma | `http://localhost:5173` |
| `TRUST_PROXY` | Nº de proxies de confianza delante de la API | `0` |
| `AUTH_RATE_LIMIT_MAX` | Intentos por IP en login/registro (0 = sin límite) | `20` |
| `AUTH_RATE_LIMIT_WINDOW_MS` | Ventana del límite | `900000` |

### Frontend (`web/.env`)
| Variable | Descripción | Por defecto |
|---|---|---|
| `VITE_API_URL` | URL de la API | `http://localhost:3000` |

## Desarrollo
```bash
npm run dev            # API con recarga en :3000
cd web && npm run dev  # frontend en :5173
```

## Primer superadmin
Las cuentas nuevas quedan pendientes hasta que un superadmin las apruebe. Para crear el primero (o restablecer su contraseña si el email ya existe):
```bash
SUPERADMIN_EMAIL=admin@ejemplo.com SUPERADMIN_PASSWORD='clave-segura-1' npm run superadmin
```

## Pruebas y build
```bash
npm run typecheck && npm test          # API
cd web && npm test && npm run build    # frontend
npm run build                          # API -> dist/
```

## Producción
```bash
npm run build
JWT_SECRET=... NODE_ENV=production npm start
```
Sirve `web/dist` con cualquier servidor estático y configura `VITE_API_URL` al compilar. Haz copias de seguridad periódicas de `data/lbs.db` (y de sus archivos `-wal`/`-shm`, o usa `sqlite3 data/lbs.db ".backup copia.db"`).

## Documentación de la API
Ver [docs/API.md](docs/API.md).
