# XEEL_STATE.md — LocalDoctors

## 1. Estado General
- **Proyecto:** `localdoctors` v2.1 (paquete `2.0.0`) — app clínica 100% local para doctores (publicada en `https://github.com/xeelula1/LocalDoctors`, rama `main`).
- **Estado actual:** **v2.1 completa y empaquetada** — `npm.cmd run build` (0 errores: backend + frontend SPA + Electron), `npm.cmd test` (**10/10 suites, 45/45 tests en verde**), `release/LocalDoctors Setup 2.0.0.exe` (NSIS + `Tray`) y `release/LocalDoctors-ChromeOS-portable.zip` actualizados con todos los cambios v2.1.
- **Pendiente menor:** `.env.example` bloqueado por hook de secretos (mantener actualización manual si se requiere plantilla).

## 2. Comandos Oficiales
- **Compilar todo:** `npm.cmd run build` (`build:backend` + `build:frontend` + `build:electron`)
- **Tests completos:** `npm.cmd test` (`vitest run` — 10 suites `tests/test_mod01..10.test.ts`, 45 tests)
- **Desarrollo / Producción:** `npm.cmd run dev` | `npm.cmd start` (`http://127.0.0.1:3001`)
- **Empaquetar:** `npm.cmd run package:win` (NSIS x64, `"compression": "normal"`) | `npm.cmd run package:chromeos` (ZIP Crostini)
- **Seed (solo no-producción):** `npm.cmd run db:seed`

## 3. Stack y Esquema Vigente
- **Stack:** Node.js `>=22.10` (`node:sqlite` nativo `DatabaseSync`, `WAL`, `foreign_keys = ON`, `busy_timeout = 5000`), TypeScript, Express, Zod, `bcryptjs`, JWT `HS256`, `multer` (`diskStorage`), `yazl`, `pdf-lib`, `jszip`, React + Vite + Tailwind (`frontend/` -> `dist/public/`), Electron + `electron-builder` (NSIS + `Tray`), Vitest + Supertest.
- **Tablas SQLite v2.1 (`003_localdoctors_v2_1`):** `schema_migrations`, `users`, `patients` (`clinical_summary` 10k, `deleted_at`), `appointments` (`notes` 10k, `reminder_dismissed`), `recent_sessions`, `patient_files` (`<=200MB`), `doctor_guides` (`<=200MB`), `recipe_templates` (`margins_json`, `is_active`), `patient_recipes` (`template_id`, `issue_date`, `medications_text`, `instructions_text`, `relative_path`), `audit_log`.
- **Contratos API (37 rutas en `docs/API_CONTRACT.md`):** `/api/health`, `/api/auth/*`, `/api/patients/*` (`/:id/diagnosis/download`, `/:patientId/files*`, `/zip`, `/:patientId/recipes*`), `/api/recipe-templates/*`, `/api/appointments/*`, `/api/reminders/*` (Hoy/Mañana), `/api/guides/*`, `/api/search?q=`, `/api/backup/{export,restore}`, fallback SPA `dist/public/`.

## 4. Módulos Completados
- [MOD-01] Configuración, Limpieza y Migración SQLite | `package.json`, `src/config.ts`, `src/database/{connection,migrations,seed}.ts`, `tests/test_mod01.test.ts` | `AppConfig`, `initDatabase`, `runMigrations(002_localdoctors_v2)`, respaldo `.bak.*`
- [MOD-02] Autenticación Exclusiva de Doctores | `src/auth/{auth.schemas,auth.service,auth.middleware,auth.routes}.ts`, `tests/test_mod02.test.ts` | Registro 6 campos, login usuario/correo, `403` no-doctor, Top 3 `recent_sessions`
- [MOD-03] Gestión de Pacientes y Buscador | `src/patients/{patients.schemas,patients.service,patients.routes}.ts`, `tests/test_mod03.test.ts` | CRUD aislado por `assigned_doctor_id`, alta sin login de paciente, búsqueda `?q=`
- [MOD-04] Consultas Pendientes, Notas y Recordatorios | `src/appointments/*`, `src/notifications/reminders.{service,routes}.ts`, `tests/test_mod04.test.ts` | Notas editables antes/después (`completed`), recordatorios + `dismiss`
- [MOD-05] Expedientes Locales, Guías, ZIP y Buscador | `src/files/{file-validator,files.service,files.routes}.ts`, `src/search/search.routes.ts`, `tests/test_mod05.test.ts` | Cero BLOBs, magic bytes, renombrado duplicados, `.zip` streaming, `GET /api/search`
- [MOD-06] Ensamblaje Express y SPA Base | `src/{app,index}.ts`, `src/middleware/*`, `frontend/src/*`, `tests/test_mod06.test.ts` | `createApp`/`startServer`, `404` legacy, SPA React+Tailwind en `dist/public/`
- [MOD-07] Empaquetado Windows NSIS y Portable ChromeOS | `electron/{main,preload}.ts`, `portable-chromeos/*`, `tests/test_mod07.test.ts` | Single-instance + `Tray` + fallback `node:sqlite`, NSIS `.exe` y Crostini `.zip`
- [MOD-08] Recordatorios Hoy/Mañana, 200MB Streaming y Diagnóstico 10k | `src/database/migrations.ts`, `src/{config,files,patients,appointments,notifications}/*`, `tests/test_mod08.test.ts` | `003_localdoctors_v2_1`, `<=200MB` `diskStorage`, `10k` chars + descarga PDF/TXT, `tzOffsetMinutes`
- [MOD-09] Récipes `.pdf`/`.docx` 2 Columnas e Historial | `src/recipes/recipes.{schemas,service,routes}.ts`, `tests/test_mod09.test.ts` | Sin médico en récipe; 2 columnas (izq. Medicamentos, der. Indicaciones), `issue_date`
- [MOD-10] Copia de Seguridad Portátil y Restauración | `src/backup/backup.{service,routes}.ts`, `tests/test_mod10.test.ts` | `GET /api/backup/export` (`yazl`), `POST /api/backup/restore` (`jszip`, `bcrypt`, anti Zip-Slip + JWT)
- [SPA v2.1] Interfaz Récipes 2 Columnas, Backup y Alertas | `frontend/src/pages/{RecipeTemplatesPage,PatientsPage,AuthPage}.tsx`, `frontend/src/components/{RecipeIssueModal,BackupModal}.tsx` | Modal 2 cuadros, historial agrupado por fecha, toast recordatorios, modal "Carga tu copia de seguridad"
- [MAX-TAC Hardening] Parches de seguridad aplicados | `src/{app,auth,backup,recipes,middleware}/*`, `electron/main.ts`, `portable-chromeos/*`, `.gitignore` | Magic bytes en restore, anti-XXE/Zip-Bomb DOCX, CSP/headers, Electron nav lock, Log Injection + audit `finish`

## 5. Aprendizajes Técnicos Críticos
- **`node:sqlite` + `bcryptjs` + `pdf-lib` + `jszip` pure-JS:** Cero binarios C++ nativos; evita bloqueos WDAC/ABI en Windows con Node `v26.13.1`.
- **Récipes horizontales 2 columnas (`width > height`):** Todo en `HelveticaBold` sin texto de médico ni etiquetas `PACIENTE:`/`FECHA:`; `patientY` alineado a `-6 pt` (`+66`/`+76 pt` X) y `dateY` a `-31 pt`, con Medicamentos (izq.) e Indicaciones (der.) bajo la línea divisoria.
- **Subidas hasta 200 MB:** `multer.diskStorage` en `tmpDir` + validación de primeros 16 bytes en disco + limpieza `finally` evita picos de RAM.
- **Compresión NSIS en Windows:** `"compression": "normal"` en `package.json` evita fallos de memoria de `7za.exe`; requiere acceso a `AppData\Local\electron-builder\Cache` fuera del sandbox.

## 6. Siguiente Paso
1. Ejecutar `/alfred` para subir los cambios v2.1 al repositorio `xeelula1/LocalDoctors` o `/MAX-TAC express` para auditoría final de ciberseguridad.
