# HealthTrack API — Memoria del Proyecto

## Architecture Overview
- **Propósito:** REST API monolítica modular en Express + TypeScript (`src/index.ts`) para seguimiento clínico de pacientes, citas, métricas de salud, notificaciones y alertas automáticas, con dashboard estático SPA servido desde `public/index.html`.
- **Stack:** Node.js + TypeScript `^5.3.3` (`strict: true`, `module: commonjs`, `target: ES2022`), Express `^4.18.2`, `cors`, `jsonwebtoken` (`HS256`), `bcrypt` (10 rounds en app, 1 round en tests), Vitest `^1.2.2` (`@vitest/coverage-v8`).
- **Base de datos (`src/database/`):** SQLite síncrono vía **`node:sqlite` (`DatabaseSync`)** nativo de Node.js, cargado dinámicamente mediante `createRequire` en `createSqliteDatabase` (`src/database/connection.ts`). Usa `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`. Esquema de 7 tablas en `src/database/migrations.ts`: `users`, `patients`, `appointments`, `health_metrics`, `notifications`, `alerts`, `audit_log`.
- **Pipeline HTTP (`src/index.ts`):** `cors` (whitelist por `CORS_ORIGINS`; en `development` permite `localhost:3000`/`127.0.0.1:3000`; `false` en prod si no se define) -> `express.json()` -> `rateLimiter` -> `auditLogger` -> `express.static('public')` -> `authRateLimiter` (solo `/api/auth/login` y `/api/auth/register`) -> routers `/api/*` -> `/api/health` -> SPA fallback `*` -> `errorHandler`.
- **Testing (`vitest.config.ts`, `tests/setup.ts`):** `pool: 'forks'` con `singleFork: true`. `tests/setup.ts` inyecta una DB `:memory:` vía `setDb(testDb)` y limpia las 7 tablas + `sqlite_sequence` en `beforeEach`.

## Module Map
- **Core y Config:**
  - `src/index.ts`: ensamblaje de Express, CORS, middlewares globales, montaje de rutas, `getDb()` y `app.listen()`.
  - `src/config.ts`: fail-fast si `JWT_SECRET` falta o mide `<32` chars; `jwtExpiresIn` entero positivo (default `3600`s); `isDevelopment` estricto (`NODE_ENV === 'development'`).
  - `src/types/node-sqlite.d.ts`: declaraciones de tipos locales para `node:sqlite` (`DatabaseSync`, `StatementSync`).
- **Database (`src/database/`):**
  - `connection.ts`: `createSqliteDatabase()`, singleton `getDb()`, `closeDb()`, `setDb()`.
  - `migrations.ts`: `runMigrations(db)` con DDL idempotente (`CREATE TABLE IF NOT EXISTS`) y `CHECK` constraints.
  - `seed.ts`: siembra de datos demo; guarda *fail-closed* que solo permite `NODE_ENV` en `development` o `test`.
- **Auth (`src/auth/`):** `auth.routes.ts`, `auth.service.ts`, `auth.middleware.ts`, `auth.types.ts`. Registro público (`POST /api/auth/register`) restringido a `patient` (`403` otros roles); `POST /api/auth/admin/register` exclusivo `admin`; `POST /api/auth/login`; `authenticate` + `authorize(...roles)` en `auth.middleware.ts`.
- **Patients (`src/patients/`):** `patients.routes.ts`, `patients.service.ts`, `patients.validation.ts`, `patients.types.ts`. CRUD `/api/patients`; `patients.user_id` es `UNIQUE`; `doctor` solo ve/crea/actualiza sus pacientes asignados; reasignación de `assigned_doctor_id` y `DELETE` solo `admin`.
- **Health Metrics (`src/health-metrics/`):** `metrics.routes.ts`, `metrics.service.ts`, `metrics.validation.ts`, `metrics.types.ts`. Endpoints `GET /:patientId`, `GET /:patientId/summary`, `POST /` con `canAccessPatient`. `createMetric` dispara automáticamente `createAlert` y `createNotification` cuando `evaluateMetricSeverity` retorna `warning` o `critical`.
- **Alerts (`src/alerts/`):** `alerts.routes.ts`, `alerts.service.ts`, `alerts.types.ts`. Nuevo módulo de alertas clínicas: `evaluateMetricSeverity` (evalúa glucosa, presión sistólica+diastólica, FC, temperatura, SpO2; peso siempre `normal`), `canAccessPatientAlerts`, `createAlert`, `getAlertsByPatient` (filtros `severity`, `acknowledged`), `acknowledgeAlert`. Endpoints: `GET /api/alerts/:patientId` y `PATCH /api/alerts/:id/acknowledge`.
- **Appointments (`src/appointments/`):** `appointments.routes.ts`, `appointments.service.ts`, `appointments.validation.ts`, `appointments.types.ts`. CRUD `/api/appointments`; `DELETE` hace soft-cancel (`status = 'cancelled'`); pacientes solo pueden cancelar o editar `reason` (`403` otros campos).
- **Notifications (`src/notifications/`):** `notifications.routes.ts`, `notifications.service.ts`, `notifications.types.ts`. `GET /`, `GET /unread-count`, `PATCH /:id/read` filtrados por rol/propiedad.
- **Middlewares (`src/middleware/`):**
  - `audit-logger.ts`: envuelve `res.json`; audita mutaciones `<400`, fallos `401`/`403` y lecturas clínicas `GET /api/(alerts|patients|health-metrics)`. Solo guarda `{ path, statusCode, fields }` (cero PHI/PII).
  - `rate-limiter.ts`: `rateLimiter` global (100 req/min) y `authRateLimiter` (5 req/15 min), Map en memoria con cota `MAX_ENTRIES = 10_000` y `setInterval(...).unref()`.
  - `error-handler.ts`: captura `SyntaxError`/`entity.parse.failed` (`400`), `entity.too.large` (`413`) y `500` genérico sin exponer `stack` ni mensajes internos.
- **Docs y Tests:** `docs/api-alerts.md`, `docs/api-health-metrics.md`, `tests/setup.ts`, `tests/alerts.test.ts`, `tests/auth.test.ts`, `tests/patients.test.ts`.

## Patterns & Conventions
- **Capas por dominio:** `*.types.ts`, `*.validation.ts` (donde aplica), `*.service.ts` (SQL directo con sentencias preparadas `?`), `*.routes.ts` (validación + mapeo HTTP).
- **RBAC y anti-enumeración:** `admin` acceso total; `doctor` solo `patients.assigned_doctor_id === userId`; `patient` solo `patients.user_id === userId`. En `health-metrics` y `alerts`, un paciente inexistente para no-admin retorna `403 Forbidden`; en `patients`/`appointments`/`notifications` retorna `404`.
- **Seguridad en respuestas:** Errores `500` siempre genéricos; nunca se devuelven `password_hash`, `stack` ni detalles SQL. Contraseñas `8-72` chars; JWT estricto `HS256`.
- **GOTCHA — `camelCase` vs `snake_case`:** `src/alerts/` mapea filas SQL a `camelCase` (`patientId`, `metricType`, `secondaryValue`, `createdAt`, `acknowledged: boolean`), mientras que `patients`, `health-metrics`, `appointments` y `notifications` devuelven columnas SQL crudas en `snake_case` (incluyendo `read: 0 | 1`).
- **GOTCHA — `src/index.ts` ejecuta `app.listen()` al importarse:** No hay guardia `if (require.main === module)` ni separación `app.ts`/`server.ts`; por ello los tests importan servicios directamente y no `src/index.ts`.
- **GOTCHA — `createRequire` en `src/database/connection.ts`:** `node:sqlite` se carga vía `createRequire(path.join(process.cwd(), 'package.json'))` para compatibilidad con CommonJS/tsx/Vitest y evitar el bloqueo de Windows WDAC sobre binarios nativos.
- **GOTCHA — `vitest.config.ts` inyecta `JWT_SECRET`:** Sin esa variable en entorno (`>=32` chars), `src/config.ts` lanza error al cargar cualquier módulo que importe `config`.

## Known Issues & Tech Debt
- **Dependencia huérfana (`package.json`):** `better-sqlite3` y `@types/better-sqlite3` siguen en `package.json` aunque ya no se importan en el código (reemplazados por `node:sqlite`).
- **N+1 en `getPatientSummary` (`src/health-metrics/metrics.service.ts:67-76`):** Ejecuta 6 consultas SQL en bucle (una por `MetricType`) en lugar de agregar con SQL.
- **Hard delete en `deletePatient` (`src/patients/patients.service.ts:137-143`):** Ejecuta `DELETE FROM patients` en vez de soft delete (`deleted_at`); con `PRAGMA foreign_keys = ON`, fallará con error de FK si el paciente tiene citas, métricas, alertas o notificaciones.
- **Validación de IDs inconsistente en rutas:** `src/alerts/alerts.routes.ts` usa regex estricto `/^\d+$/` + `Number.isSafeInteger`, mientras `patients.routes.ts`, `metrics.routes.ts`, `appointments.routes.ts` y `notifications.routes.ts` usan `parseInt(id, 10)` (acepta sufijos como `"12abc"` o negativos).
- **Documentación parcialmente desactualizada:** `docs/api-health-metrics.md` indica que `checkMetricStatus` no evalúa `secondary_value` (diastólica), pero actualmente delega a `evaluateMetricSeverity` que sí la evalúa. `XEEL_STATE.md` lista `notifications.is_read` pero la columna real en `migrations.ts` es `read`, y su sección "Siguiente Paso" aún menciona resolver `better_sqlite3.node`.
- **Cobertura de tests incompleta:** Solo existen 3 suites (`tests/alerts.test.ts`, `tests/auth.test.ts`, `tests/patients.test.ts`) enfocadas en capa de servicios. Faltan tests HTTP de integración/seguridad (middlewares `auditLogger`, `rateLimiter`, `errorHandler`, RBAC en rutas) y suites dedicadas para `appointments`, `notifications` y `health-metrics` completo.
- **Script `db:reset` (`package.json:14`):** Usa `rm -f` (no portable a PowerShell/Windows nativo).
- **Rate limiter en memoria (`src/middleware/rate-limiter.ts`):** No compartido entre instancias si se escala horizontalmente; depende de `req.ip` sin `trust proxy` configurado.

## Key Decisions
- **Migración a `node:sqlite` (`DatabaseSync`):** Elegido sobre `better-sqlite3` para eliminar la dependencia del binario nativo bloqueado por Windows App Control (WDAC) manteniendo API síncrona y cero dependencias externas nuevas.
- **Alertas separadas de Notificaciones (`src/alerts/` vs `src/notifications/`):** `alerts` modela hallazgos clínicos estructurados con severidad (`warning`/`critical`) y ciclo de reconocimiento (`acknowledged`), mientras `notifications` mantiene mensajes genéricos/recordatorios para el dashboard. Ambos se disparan desde `createMetric`.
- **Auditoría libre de PHI/PII (`src/middleware/audit-logger.ts`):** Se decidió registrar únicamente metadatos (`path`, `statusCode`, nombres de campos en `req.body`) y nunca valores de payload, cubriendo también lecturas clínicas `GET` y rechazos `401`/`403`.
- **Fail-closed por defecto:** `JWT_SECRET` obligatorio, `isDevelopment` estricto, `CORS` deshabilitado en producción sin `CORS_ORIGINS`, registro público bloqueado a `patient` y `seed.ts` restringido a `development`/`test`.
