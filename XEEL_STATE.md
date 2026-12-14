# XEEL_STATE.md — LocalDoctors

## 1. Estado General
- **Proyecto:** `localdoctors` (migración de `healthtrack-api` a sistema local para médicos).
- **Estado actual:** **MOD-07 completado (Proyecto MVP completo)** — Backend (`dist/index.js`), Frontend SPA (`dist/public/`) y Desktop Electron (`dist/electron/{main,preload}.js`) compilando con **0 errores**. `test_mod01`..`test_mod07` pasando **31/31 tests** (`EXIT=0`). Paquete portable ChromeOS generado en `release/LocalDoctors-ChromeOS-portable.zip`; build Electron Windows desempaquetado en `release/win-unpacked/LocalDoctors.exe` (instalador NSIS `.exe` bloqueado por fallo de `7za.exe` `-mx=9` en este entorno).
- **Pendiente menor:** `.env.example` bloqueado por hook de secretos; generar instalador NSIS `.exe` en máquina local con `npm.cmd run package:win`.

## 2. Comandos Oficiales
- **Compilar todo:** `npm.cmd run build` (`build:backend` + `build:frontend` + `build:electron`)
- **Desarrollo:** `npm.cmd run dev` (`tsx watch src/index.ts`)
- **Producción:** `npm.cmd start` (`node dist/index.js`)
- **Empaquetar:** `npm.cmd run package:win` (NSIS x64) | `npm.cmd run package:chromeos` (ZIP Crostini)
- **Tests MOD-01..07:** `npx.cmd vitest run tests/test_mod01.test.ts tests/test_mod02.test.ts tests/test_mod03.test.ts tests/test_mod04.test.ts tests/test_mod05.test.ts tests/test_mod06.test.ts tests/test_mod07.test.ts`
- **Seed (solo no-producción):** `npm.cmd run db:seed`

## 3. Stack
- **Runtime / Lenguaje:** Node.js `>=22.13` + TypeScript `^5.3.3`
- **HTTP / Validación / Archivos / Auth:** Express `^4.18.2`, `cors`, `zod`, `multer`, `yazl`, `jsonwebtoken`, `bcryptjs`
- **Base de datos:** SQLite vía **`node:sqlite` (`DatabaseSync`)** (`WAL`, `foreign_keys = ON`, `busy_timeout = 5000`)
- **Testing:** Vitest `^1.2.2` + `supertest` + `@vitest/coverage-v8`

## 4. Esquema y Contratos Vigentes
- **Tablas SQLite v2 (`002_localdoctors_v2`):** `schema_migrations`, `users` (`username`, `first_name`, `last_name`, `role_title`), `patients` (`user_id` nullable `ON DELETE SET NULL`, `full_name`, `email`, `phone`, `clinical_summary`), `appointments` (`reminder_dismissed`, `updated_at`), `recent_sessions`, `patient_files`, `doctor_guides`, `audit_log`. Tablas `alerts`, `health_metrics`, `notifications` eliminadas.
- **Config (`src/config.ts`):** `resolveDefaultDataDir()`, `loadOrCreateJwtSecret()` (`.jwt_secret` 64B hex `0o600`), `getConfig()` -> `AppConfig` (`storageDir`, `dbPath`, `legacyDbPath`, `maxFileSizeBytes = 25MB`, `maxRecentSessions = 3`, `reminderWindowHours = 24`).
- **Database (`src/database/`):** `initDatabase()`, `getDatabase()`, `closeDatabase()`, `runMigrations(db, dbFilePath?) -> MigrationResult`, `seedDatabase(db)`.
- **Auth (`src/auth/`):** `registerDoctorSchema`, `loginDoctorSchema`, `registerDoctor`/`loginDoctor`/`getRecentSessions`/`removeRecentSession`/`getDoctorById`, `authenticateDoctor` (`req.doctor`), router `/api/auth` (`/register`, `/login`, `/recent-sessions`, `/recent-sessions/:doctorId`, `/me`).
- **Patients (`src/patients/`):** `createPatientSchema`/`updatePatientSchema`, `listPatientsByDoctor`/`createPatient`/`getPatientDetail`/`updatePatient`/`softDeletePatient` (`PatientListItemDTO`, `PatientDetailDTO`), router `/api/patients` (`GET /?q=`, `POST /`, `GET /:id`, `PATCH /:id`, `DELETE /:id`).
- **Appointments & Reminders (`src/appointments/`, `src/notifications/`):** `appointmentStatusEnum`/`createAppointmentSchema`/`updateAppointmentSchema`, `listAppointments`/`createAppointment`/`updateAppointment` (`AppointmentDTO`), router `/api/appointments` (`GET /?scope=&patientId=`, `POST /`, `PATCH /:id`); `getUpcoming24hReminders`/`dismissReminder` (`AppointmentReminderDTO`), router `/api/reminders` (`GET /`, `POST /:appointmentId/dismiss`).
- **Files, Guides & Search (`src/files/`, `src/search/`):** `validateUploadedFile`/`sanitizeFileName`/`resolveUniqueFilePath`/`assertConfinedPath`, `savePatientFile`/`listPatientFiles`/`getPatientFileForDownload`/`deletePatientFile`/`streamPatientZip`/`saveDoctorGuide`/`listDoctorGuides`/`getDoctorGuideForDownload`/`deleteDoctorGuide` (`PatientFileDTO`, `DoctorGuideDTO`), `filesRoutes` (`patientFilesRouter` `/api/patients/:patientId/files*`, `guidesRouter` `/api/guides*`), `searchRoutes` (`GET /api/search?q=`).
- **App, Server & Middleware (`src/app.ts`, `src/index.ts`, `src/middleware/`):** `createApp(options?: CreateAppOptions)`, `startServer(overrides?) -> StartedServer`, `errorHandler`, `createRateLimiter`/`rateLimiter`/`authRateLimiter`, `createAuditLogger`/`auditLogger` (`req.doctor?.id`). Rutas montadas: `GET /api/health`, `/api/auth`, `/api/patients` (+ `/:patientId/files*`), `/api/appointments`, `/api/reminders`, `/api/guides`, `/api/search`, fallback SPA `dist/public` (404 JSON para `/api/*` desconocidas).
- **Desktop & Portable (`electron/`, `portable-chromeos/`):** `canLoadNodeSqlite()`, `createMainWindow(port)`, `createSystemTray(win, onQuit)`, single-instance lock, fallback Node `child_process` -> `GET /api/health`, `window.localDoctorsDesktop`, lanzador Crostini (`iniciar-localdoctors.sh`) y empaquetador `yazl` (`package-chromeos.mjs`).

## 5. Módulos Completados
- [MOD-01] Configuración, Limpieza y Migración SQLite | package.json, tsconfig.json, src/config.ts, src/database/{connection,migrations,seed}.ts, tests/test_mod01.test.ts | AppConfig, initDatabase/getDatabase/closeDatabase, runMigrations(002_localdoctors_v2), seedDatabase
- [MOD-02] Autenticación Exclusiva de Doctores | src/auth/{auth.schemas,auth.service,auth.middleware,auth.routes}.ts, tests/test_mod02.test.ts | registerDoctor/loginDoctor(403 non-doctor)/getRecentSessions(Top3)/authenticateDoctor, /api/auth/*
- [MOD-03] Gestión de Pacientes y Buscador | src/patients/{patients.schemas,patients.service,patients.routes}.ts, tests/test_mod03.test.ts | listPatientsByDoctor(?q=)/createPatient(user_id=NULL)/getPatientDetail/updatePatient/softDeletePatient, /api/patients/*
- [MOD-04] Consultas Pendientes, Notas y Recordatorios 24h | src/appointments/{appointments.schemas,appointments.service,appointments.routes}.ts, src/notifications/reminders.{service,routes}.ts, tests/test_mod04.test.ts | listAppointments/createAppointment/updateAppointment(completed notes), getUpcoming24hReminders(0..24h)/dismissReminder, /api/appointments/*, /api/reminders/*
- [MOD-05] Expedientes Locales, Guías, ZIP y Buscador | src/files/{file-validator,files.service,files.routes}.ts, src/search/search.routes.ts, tests/test_mod05.test.ts | validateUploadedFile(<=25MB,magic), save/list/download/delete/streamPatientZip, doctor_guides, GET /api/search?q=
- [MOD-06 (Backend)] Ensamblaje Express y Middleware v2 | src/{app,index}.ts, src/middleware/{error-handler,rate-limiter,audit-logger}.ts, tests/test_mod06.test.ts | createApp(options?), startServer(overrides?), GET /api/health, 404 legacy, SPA dist/public fallback
- [MOD-06 (Frontend SPA)] Interfaz Clínica React + Vite | frontend/src/{App,api/client,components/*}, dist/public/ | SPA compilada en dist/public/, auth/pacientes/consultas/expedientes/guías/buscador/recordatorios 24h
- [MOD-07] Empaquetado Electron Windows y Portable ChromeOS | electron/{main,preload}.ts, electron/assets/*, portable-chromeos/*, package.json, tests/test_mod07.test.ts | Single-instance + Tray + fallback node:sqlite, NSIS config, LocalDoctors-ChromeOS-portable.zip

## 6. Dependencias (package.json raíz)
- **Producción:** `bcryptjs`, `cors`, `express`, `jsonwebtoken`, `multer`, `yazl`, `zod`
- **Desarrollo:** `electron`, `electron-builder`, `typescript`, `tsx`, `vitest`, `@vitest/coverage-v8`, `supertest`, `@types/*` (`@types/node@^22.10.0`)

## 7. Siguiente Paso
1. Ejecutar `npm.cmd run package:win` en entorno sin restricción de memoria/7za para emitir `release/LocalDoctors Setup 2.0.0.exe`.
