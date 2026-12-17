# ARQ — LocalDoctors (MVP)

## [GLOBAL]

### Indicadores de Orquestación
- **UI_FRONTEND:** `SI`
- **Arquitectura Elegida:** Opción 2 — Core Express + `node:sqlite` + SPA React/Tailwind en Español (`frontend/`) + Shell Electron Windows (Instalador NSIS + Bandeja `Tray`) + Paquete Portable Linux/Crostini para ChromeOS.
- **Grafo de Ejecución:** `MOD-01 -> MOD-02 -> MOD-03 -> MOD-04 -> MOD-05 -> MOD-06 -> MOD-07`

### Stack y Paquetes Permitidos (Lista Cerrada)

#### Raíz (`package.json` — Backend, Tests y Electron)
- **Runtime:** `Node.js >= 22.13` (entorno actual `v26.13.1`, driver SQLite nativo `node:sqlite` `DatabaseSync`; **prohibido** usar `better-sqlite3` o añadir módulos C++ nativos nuevos por bloqueo WDAC/ABI).
- **Dependencias de producción (`dependencies`):**
  - `express`: `^4.18.2`
  - `cors`: `^2.8.5`
  - `jsonwebtoken`: `^9.0.2`
  - `bcryptjs`: `^2.4.3` *(reemplaza `bcrypt` C++ manteniendo compatibilidad 100% con hashes `$2a$`/`$2b$` existentes)*
  - `multer`: `^1.4.5-lts.1`
  - `yazl`: `^3.0.0`
  - `zod`: `^3.23.8`
- **Dependencias de desarrollo (`devDependencies`):**
  - `typescript`: `^5.3.3`
  - `tsx`: `^4.7.0`
  - `vitest`: `^1.2.2`
  - `@vitest/coverage-v8`: `^1.2.2`
  - `supertest`: `^7.0.0`
  - `@types/node`: `^22.10.0`
  - `@types/express`: `^4.17.21`
  - `@types/cors`: `^2.8.17`
  - `@types/jsonwebtoken`: `^9.0.5`
  - `@types/bcryptjs`: `^2.4.6`
  - `@types/multer`: `^1.4.12`
  - `@types/yazl`: `^3.0.0`
  - `@types/supertest`: `^6.0.2`
  - `electron`: `^35.7.5` *(o versión estable `>=35.0.0`)*
  - `electron-builder`: `^25.1.8`

#### Frontend (`frontend/package.json` — SPA en Español)
- **Dependencias de producción (`dependencies`):**
  - `react`: `^18.3.1`
  - `react-dom`: `^18.3.1`
  - `lucide-react`: `^0.468.0`
  - `clsx`: `^2.1.1`
- **Dependencias de desarrollo (`devDependencies`):**
  - `vite`: `^5.4.11`
  - `@vitejs/plugin-react`: `^4.3.4`
  - `typescript`: `^5.3.3`
  - `@types/react`: `^18.3.12`
  - `@types/react-dom`: `^18.3.5`
  - `tailwindcss`: `^3.4.15`
  - `postcss`: `^8.4.49`
  - `autoprefixer`: `^10.4.20`

### Variables de Entorno (`.env.example`)
```env
PORT=3001
HOST=127.0.0.1
NODE_ENV=development
JWT_SECRET=
JWT_EXPIRES_IN=24h
LOCALDOCTORS_DATA_DIR=
DB_PATH=
LEGACY_DB_PATH=
```

### Árbol de Directorios Objetivo
```text
LocalDoctors/
├── .env.example
├── package.json
├── tsconfig.json
├── docs/
│   ├── PRD.md
│   └── ARQ.md
├── src/
│   ├── config.ts
│   ├── app.ts
│   ├── index.ts
│   ├── database/
│   │   ├── connection.ts
│   │   ├── migrations.ts
│   │   └── seed.ts
│   ├── middleware/
│   │   ├── audit-logger.ts
│   │   ├── error-handler.ts
│   │   └── rate-limiter.ts
│   ├── auth/
│   │   ├── auth.schemas.ts
│   │   ├── auth.service.ts
│   │   ├── auth.middleware.ts
│   │   └── auth.routes.ts
│   ├── patients/
│   │   ├── patients.schemas.ts
│   │   ├── patients.service.ts
│   │   └── patients.routes.ts
│   ├── appointments/
│   │   ├── appointments.schemas.ts
│   │   ├── appointments.service.ts
│   │   └── appointments.routes.ts
│   ├── notifications/
│   │   ├── reminders.service.ts
│   │   └── reminders.routes.ts
│   ├── files/
│   │   ├── file-validator.ts
│   │   ├── files.service.ts
│   │   └── files.routes.ts
│   └── search/
│       └── search.routes.ts
├── frontend/
│   ├── package.json
│   ├── index.html
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── index.css
│       ├── api/
│       │   └── client.ts
│       ├── types/
│       │   └── domain.ts
│       ├── components/
│       │   ├── Sidebar.tsx
│       │   ├── TopBar.tsx
│       │   ├── GlobalSearchModal.tsx
│       │   └── RemindersPopover.tsx
│       └── pages/
│           ├── AuthPage.tsx
│           ├── DashboardPage.tsx
│           ├── PatientsPage.tsx
│           ├── PatientDetailPage.tsx
│           ├── AppointmentsPage.tsx
│           └── GuidesPage.tsx
├── electron/
│   ├── tsconfig.json
│   ├── main.ts
│   ├── preload.ts
│   └── assets/
│       ├── icon.ico
│       ├── icon.png
│       └── tray-icon.png
├── portable-chromeos/
│   ├── iniciar-localdoctors.sh
│   ├── localdoctors.desktop
│   └── package-chromeos.mjs
└── tests/
    ├── test_mod01.test.ts
    ├── test_mod02.test.ts
    ├── test_mod03.test.ts
    ├── test_mod04.test.ts
    ├── test_mod05.test.ts
    ├── test_mod06.test.ts
    └── test_mod07.test.ts
```

### Estrategia de Rutas Locales, Migración No Destructiva y Almacenamiento Cero-BLOBs
1. **Resolución de `LOCALDOCTORS_DATA_DIR`:**
   - Si `process.env.LOCALDOCTORS_DATA_DIR` tiene valor -> usar `path.resolve(env)`.
   - Si Windows (`process.platform === 'win32'`) -> `path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'LocalDoctors')`.
   - Si Linux/ChromeOS (`linux`) -> `path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'LocalDoctors')`.
2. **Migración segura de `healthtrack.db` existente (`RN-01`):**
   - En primer arranque, si `DB_PATH` (`<LOCALDOCTORS_DATA_DIR>/healthtrack.db`) aún no existe y existe una BD previa en `LEGACY_DB_PATH` o `./healthtrack.db` (excluyendo `NODE_ENV=test`), copiar `healthtrack.db` hacia `DB_PATH` preservando el archivo original intacto.
   - Antes de aplicar la migración `002_localdoctors_v2`, crear respaldo `healthtrack.db.bak.<YYYYMMDDHHmmss>` en el mismo directorio de `DB_PATH`.
   - Conservar los `users` existentes (`1 admin`, `3 doctores`, `8 pacientes`) para mantener integridad referencial con `patients.user_id` y `appointments`, pero:
     - Rellenar `first_name`, `last_name`, `role_title='Médico General'` y `username` único para cuentas `doctor`.
     - Bloquear estrictamente en runtime cualquier login de usuarios con `role !== 'doctor'` (`403 Forbidden`).
     - Migrar tabla `patients` haciendo `user_id` nullable (`ON DELETE SET NULL`) y rellenando `full_name` y `email` desde `users`, conservando todos los `id`, `assigned_doctor_id` y `appointments` existentes.
     - Eliminar tablas heredadas `alerts`, `health_metrics` y `notifications` (desacopladas previamente).
3. **Almacenamiento Cero-BLOBs (`RN-03`, `RN-05`):**
   - Directorios en disco por doctor:
     - Expedientes: `<LOCALDOCTORS_DATA_DIR>/storage/doctors/<doctor_id>/patients/<patient_id>/<stored_name>`
     - Guías personales: `<LOCALDOCTORS_DATA_DIR>/storage/doctors/<doctor_id>/guides/<stored_name>`
   - En SQLite (`patient_files` y `doctor_guides`) se almacena exclusivamente metadata (`relative_path`, `stored_name`, `file_date`, `size_bytes`, `mime_type`). Prohibido guardar contenido binario en columnas `BLOB`.
4. **Estrategia Electron + ChromeOS Portable:**
   - **Windows (`.exe` NSIS):** Electron (`Main` process) arranca `startServer({ port: 0, host: '127.0.0.1', dataDir })` con icono en `Tray` de Windows. Si la compilación oficial de Electron instalada no habilitara `node:sqlite`, `electron/main.ts` usa fallback determinista lanzando el servidor con el runtime Node de `extraResources` (`resources/node/node.exe`) vía `child_process.spawn`.
   - **ChromeOS (Portable Crostini):** El script `portable-chromeos/iniciar-localdoctors.sh` ejecuta `node dist/src/index.js` dentro del contenedor Linux de Crostini usando `~/.local/share/LocalDoctors` y abre Chrome/Chromium local en `http://127.0.0.1:3001`.

### Esquema Exacto de Datos (DDL SQLite v2)

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  username TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('doctor', 'patient', 'admin')),
  name TEXT NOT NULL,
  first_name TEXT,
  last_name TEXT,
  role_title TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique
  ON users(LOWER(username))
  WHERE username IS NOT NULL;

CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  date_of_birth TEXT,
  gender TEXT,
  blood_type TEXT,
  allergies TEXT,
  emergency_contact TEXT,
  emergency_phone TEXT,
  clinical_summary TEXT,
  assigned_doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_patients_doctor
  ON patients(assigned_doctor_id, deleted_at);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date_time TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled')),
  reason TEXT NOT NULL,
  notes TEXT,
  reminder_dismissed INTEGER NOT NULL DEFAULT 0 CHECK (reminder_dismissed IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_appointments_doctor_date
  ON appointments(doctor_id, date_time, status);

CREATE TABLE IF NOT EXISTS recent_sessions (
  doctor_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  identifier TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role_title TEXT NOT NULL,
  last_login_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_recent_sessions_last
  ON recent_sessions(last_login_at DESC);

CREATE TABLE IF NOT EXISTS patient_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  extension TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  file_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_patient_files_patient_doctor
  ON patient_files(patient_id, doctor_id, file_date DESC);

CREATE TABLE IF NOT EXISTS doctor_guides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  extension TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  file_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_doctor_guides_doctor
  ON doctor_guides(doctor_id, category, file_date DESC);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  resource TEXT NOT NULL,
  resource_id INTEGER,
  details TEXT,
  ip_address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

---

## [MOD-01] Configuración, Limpieza Heredada y Migración No Destructiva de Base de Datos

### Archivos Exactos (Whitelist)
- **Eliminar directorios completos:** `src/health-metrics/`, `src/alerts/`
- **Modificar:** `package.json`, `tsconfig.json`, `.env.example`, `src/config.ts`, `src/database/connection.ts`, `src/database/migrations.ts`, `src/database/seed.ts`
- **Crear:** `tests/test_mod01.test.ts`

### Firmas y Contratos `Input -> Output`
- `src/config.ts`:
  - `export interface AppConfig { port: number; host: string; nodeEnv: string; dataDir: string; storageDir: string; dbPath: string; legacyDbPath: string | null; jwtSecret: string; jwtExpiresIn: string; maxFileSizeBytes: number; maxRecentSessions: number; reminderWindowHours: number; }`
  - `export function resolveDefaultDataDir(platform?: NodeJS.Platform, env?: NodeJS.ProcessEnv): string`
  - `export function loadOrCreateJwtSecret(dataDir: string, envSecret?: string, nodeEnv?: string): string` *(persiste clave hex 64 bytes en `<dataDir>/.jwt_secret` con modo `0o600` si no existe en `.env`)*
  - `export function getConfig(overrides?: Partial<Pick<AppConfig, 'port' | 'host' | 'dataDir' | 'dbPath'>>): AppConfig`
- `src/database/connection.ts`:
  - `export function initDatabase(dbPath?: string, legacyDbPath?: string | null): DatabaseSync` *(si `dbPath !== ':memory:'` y no existe aún, copia desde `legacyDbPath` si existe; crea directorio padre; abre `DatabaseSync`; aplica `WAL`, `foreign_keys = ON`, `busy_timeout = 5000`)*
  - `export function getDatabase(): DatabaseSync`
  - `export function closeDatabase(): void`
- `src/database/migrations.ts`:
  - `export interface MigrationResult { applied: boolean; backupPath: string | null; migratedDoctors: number; migratedPatients: number; removedLegacyTables: string[]; }`
  - `export function runMigrations(db: DatabaseSync, dbFilePath?: string): MigrationResult`
- `src/database/seed.ts`:
  - `export function seedDatabase(db: DatabaseSync): void` *(solo inserta datos demo de doctores si `users` tiene 0 doctores; cero inserts en `health_metrics` o `alerts`)*

### Reglas y Restricciones
- **Mapeo PRD:** `RN-01` (Integridad y Limpieza), `RN-03` (cero BLOBs).
- **Limpieza `package.json`:** Remover `better-sqlite3`, `@types/better-sqlite3`, `bcrypt`, `@types/bcrypt`. Agregar `bcryptjs`, `multer`, `yazl`, `zod`, `supertest`, `@types/bcryptjs`, `@types/multer`, `@types/yazl`, `@types/supertest`.
- **Migración Idempotente de `healthtrack.db`:**
  1. Si `002_localdoctors_v2` ya existe en `schema_migrations`, retornar `{ applied: false, ... }`.
  2. Si `users` ya existe y `dbFilePath && dbFilePath !== ':memory:' && fs.existsSync(dbFilePath)`, copiar archivo a `${dbFilePath}.bak.${timestamp}` antes de modificar esquema.
  3. Ejecutar `PRAGMA foreign_keys = OFF;` -> `BEGIN IMMEDIATE`:
     - Alterar `users` agregando `username`, `first_name`, `last_name`, `role_title` solo si faltan en `PRAGMA table_info(users)`. Para cada fila `role = 'doctor'` sin `first_name`/`username`: dividir `name` en `first_name` (primer token) y `last_name` (resto o `'Doctor'`), asignar `role_title = 'Médico General'`, generar `username` único desde parte local de `email` lowercase + sufijo numérico si colisiona.
     - Recrear `patients` (`patients_v2`) manteniendo `id`, `user_id` (ahora nullable `ON DELETE SET NULL`), `assigned_doctor_id` intacto, rellenando `full_name` desde `COALESCE(u.name, 'Paciente #' || p.id)` y `email` desde `u.email`.
     - Asegurar en `appointments` columnas `updated_at TEXT` y `reminder_dismissed INTEGER NOT NULL DEFAULT 0`, preservando todas las citas existentes.
     - Ejecutar `DROP TABLE IF EXISTS alerts; DROP TABLE IF EXISTS health_metrics; DROP TABLE IF EXISTS notifications;`.
     - Crear tablas `recent_sessions`, `patient_files`, `doctor_guides`, `audit_log` e índices.
     - Insertar `'002_localdoctors_v2'` en `schema_migrations`.
     - `COMMIT;` -> `PRAGMA foreign_keys = ON;` -> validar `PRAGMA foreign_key_check;` (debe retornar 0 filas, o lanzar error y restaurar).

### Verificación Exacta
- **Comando:** `npx.cmd vitest run tests/test_mod01.test.ts`
- **Casos obligatorios:**
  1. Migra una BD fixture con esquema heredado (`1 admin`, `3 doctores`, `8 pacientes`, `appointments`, `health_metrics`, `alerts`, `notifications`): conserva exactamente los 8 pacientes con su `assigned_doctor_id` y citas intactas, rellena `username`/`first_name` de los 3 doctores, elimina tablas `alerts` y `health_metrics` y crea archivo `.bak.*`.
  2. Segunda ejecución de `runMigrations` es idempotente (`applied: false`).
  3. Creación de esquema en BD virgen funciona con `foreign_keys = ON` y `WAL`.

---

## [MOD-02] Autenticación Exclusiva de Doctores, Registro (6 campos) y 3 Sesiones Recientes

### Archivos Exactos (Whitelist)
- **Crear:** `src/auth/auth.schemas.ts`, `tests/test_mod02.test.ts`
- **Modificar / Reescribir:** `src/auth/auth.service.ts`, `src/auth/auth.middleware.ts`, `src/auth/auth.routes.ts` *(si existiera `src/auth/auth.controller.ts` o tipos previos no usados, consolidarlos o eliminarlos manteniendo solo estos 4 archivos en `src/auth/`)*

### Firmas y Contratos `Input -> Output`
- `src/auth/auth.schemas.ts`:
  - `registerDoctorSchema`: `{ first_name: string (2..80), last_name: string (2..80), role_title: string (2..80), email: email, username: string (3..40, /^[a-zA-Z0-9._-]+$/), password: string (8..128) }`
  - `loginDoctorSchema`: `{ identifier: string (min 1), password: string (min 1) }`
  - `export type RegisterDoctorInput = z.infer<typeof registerDoctorSchema>`
  - `export type LoginDoctorInput = z.infer<typeof loginDoctorSchema>`
- `src/auth/auth.service.ts`:
  - `export interface DoctorPublicDTO { id: number; first_name: string; last_name: string; name: string; role_title: string; email: string; username: string; created_at: string; }`
  - `export interface RecentSessionDTO { doctor_id: number; identifier: string; display_name: string; role_title: string; last_login_at: string; }`
  - `export interface AuthResponseDTO { token: string; doctor: DoctorPublicDTO; }`
  - `registerDoctor(db: DatabaseSync, input: RegisterDoctorInput): Promise<AuthResponseDTO>` -> Error `409 ConflictError` si email o username ya existen.
  - `loginDoctor(db: DatabaseSync, input: LoginDoctorInput): Promise<AuthResponseDTO>` -> Error `403 ForbiddenError` si el usuario existe con `role !== 'doctor'`; Error `401 UnauthorizedError` si credenciales inválidas.
  - `getRecentSessions(db: DatabaseSync): RecentSessionDTO[]` *(máximo 3, orden `last_login_at DESC`)*
  - `removeRecentSession(db: DatabaseSync, doctorId: number): boolean`
  - `getDoctorById(db: DatabaseSync, doctorId: number): DoctorPublicDTO`
- `src/auth/auth.middleware.ts`:
  - `export interface AuthenticatedDoctor { id: number; email: string; username: string; name: string; role_title: string; role: 'doctor'; }`
  - `authenticateDoctor(req: Request, res: Response, next: NextFunction): void` *(valida `Authorization: Bearer <jwt>`, verifica firma JWT y existencia activa con `role === 'doctor'` en BD; adjunta `req.doctor`; si falla -> `401` o `403`)*
- `src/auth/auth.routes.ts` (montado en `/api/auth`):
  - `POST /api/auth/register` -> `201 AuthResponseDTO` | `400` | `409`
  - `POST /api/auth/login` -> `200 AuthResponseDTO` | `400` | `401` | `403`
  - `GET /api/auth/recent-sessions` -> `200 { sessions: RecentSessionDTO[] }`
  - `DELETE /api/auth/recent-sessions/:doctorId` -> `200 { deleted: boolean }`
  - `GET /api/auth/me` (con `authenticateDoctor`) -> `200 { doctor: DoctorPublicDTO }`

### Reglas y Restricciones
- **Mapeo PRD:** `MVP-01`, `RN-01`, `RN-02`, `CA-01`.
- **Compatibilidad de Hashes:** Usar `bcryptjs.compare` / `bcryptjs.hash(..., 10)` para aceptar hashes heredados de `bcrypt` (`$2b$`).
- **Regla de Sesiones Recientes:** Cada registro o login exitoso inserta/actualiza `recent_sessions` y elimina las filas excedentes fuera del Top 3 por `last_login_at DESC`. **Prohibido** almacenar o devolver contraseñas o tokens en `recent_sessions`.
- **Aislamiento y Bloqueo:** Toda cuenta con `role IN ('patient', 'admin')` recibe `403` con mensaje en español `"Acceso denegado: solo las cuentas de doctor pueden iniciar sesión."`.
- **Rate Limiter:** Aplicar `rateLimiter` a `POST /api/auth/login` y `POST /api/auth/register` (no bloquear tests cuando `NODE_ENV === 'test'`, o permitir configurar límite).

### Verificación Exacta
- **Comando:** `npx.cmd vitest run tests/test_mod02.test.ts`
- **Casos obligatorios:**
  1. Registro exitoso con 6 campos -> devuelve `201`, token JWT válido, aparece en `GET /api/auth/recent-sessions`.
  2. Login válido con `username` y luego con `email` (case-insensitive) -> `200`.
  3. Login con cuenta existente `role='patient'` o `role='admin'` (aún con contraseña correcta) -> rechazado con `403`.
  4. Al loguear 4 doctores distintos, `GET /api/auth/recent-sessions` devuelve exactamente los 3 más recientes sin incluir `password_hash` ni `token`.
  5. Acceso a `/api/auth/me` sin token devuelve `401`.

---

## [MOD-03] Gestión de Pacientes (Sin Acceso de Usuario) y Buscador por Nombre

### Archivos Exactos (Whitelist)
- **Crear:** `src/patients/patients.schemas.ts`, `tests/test_mod03.test.ts`
- **Modificar / Reescribir:** `src/patients/patients.service.ts`, `src/patients/patients.routes.ts` *(eliminar controladores sobrantes si los hubiera, manteniendo estos 3 archivos en `src/patients/`)*

### Firmas y Contratos `Input -> Output`
- `src/patients/patients.schemas.ts`:
  - `createPatientSchema`: `{ full_name: string (2..120), date_of_birth?: string (YYYY-MM-DD) | null, gender?: string (max 40) | null, blood_type?: string (max 10) | null, allergies?: string (max 500) | null, email?: email | '' | null, phone?: string (max 30) | null, emergency_contact?: string (max 120) | null, emergency_phone?: string (max 30) | null, clinical_summary?: string (max 4000) | null }`
  - `updatePatientSchema`: `createPatientSchema.partial()`
- `src/patients/patients.service.ts`:
  - `export interface PatientListItemDTO { id: number; full_name: string; date_of_birth: string | null; gender: string | null; blood_type: string | null; allergies: string | null; email: string | null; phone: string | null; emergency_contact: string | null; emergency_phone: string | null; clinical_summary: string | null; created_at: string; last_appointment_at: string | null; last_appointment_reason: string | null; next_appointment_at: string | null; appointments_count: number; files_count: number; }`
  - `export interface PatientDetailDTO { patient: PatientListItemDTO; appointments: AppointmentDTO[]; files: PatientFileDTO[]; }`
  - `listPatientsByDoctor(db: DatabaseSync, doctorId: number, query?: string): PatientListItemDTO[]`
  - `createPatient(db: DatabaseSync, doctorId: number, input: CreatePatientInput): PatientListItemDTO`
  - `getPatientDetail(db: DatabaseSync, doctorId: number, patientId: number): PatientDetailDTO` *(lanza `404 NotFoundError` si no existe o `assigned_doctor_id !== doctorId`)*
  - `updatePatient(db: DatabaseSync, doctorId: number, patientId: number, input: UpdatePatientInput): PatientListItemDTO`
  - `softDeletePatient(db: DatabaseSync, doctorId: number, patientId: number): void`
- `src/patients/patients.routes.ts` (montado en `/api/patients`, todo con `authenticateDoctor`):
  - `GET /api/patients` (query `?q=`) -> `200 { patients: PatientListItemDTO[] }`
  - `POST /api/patients` -> `201 { patient: PatientListItemDTO }` | `400`
  - `GET /api/patients/:id` -> `200 PatientDetailDTO` | `404`
  - `PATCH /api/patients/:id` -> `200 { patient: PatientListItemDTO }` | `400` | `404`
  - `DELETE /api/patients/:id` -> `200 { deleted: true }` | `404`

### Reglas y Restricciones
- **Mapeo PRD:** `MVP-02`, `MVP-04`, `RN-01`, `RN-02`, `CA-02`.
- **Cero Cuentas de Paciente:** `createPatient` inserta exclusivamente en `patients` con `user_id = NULL` y `assigned_doctor_id = req.doctor.id`. Jamás crea registros en `users`.
- **Aislamiento Estricto (`RN-02`):** Todas las consultas SQL incluyen `assigned_doctor_id = ? AND deleted_at IS NULL`. Si un doctor intenta acceder o editar un `patient_id` de otro doctor, retornar `404` (`"Paciente no encontrado."`).
- **Compatibilidad con Pacientes Migrados:** Los pacientes heredados de `healthtrack.db` aparecen con su `full_name`, historial de citas y `assigned_doctor_id` conservados.

### Verificación Exacta
- **Comando:** `npx.cmd vitest run tests/test_mod03.test.ts`
- **Casos obligatorios:**
  1. Doctor A crea paciente sin usuario (`user_id IS NULL`), lo edita con `PATCH` y lo encuentra por `?q=nombre`.
  2. Doctor B consulta `GET /api/patients`, `GET /api/patients/:id` y `PATCH /api/patients/:id` sobre el paciente del Doctor A -> lista vacía y `404` en detalle/edición.
  3. Detalle del paciente retorna su última consulta y conteo de archivos.

---

## [MOD-04] Consultas Pendientes, Notas Editables (Antes/Después) y Recordatorios 24h

### Archivos Exactos (Whitelist)
- **Crear:** `src/appointments/appointments.schemas.ts`, `src/notifications/reminders.service.ts`, `tests/test_mod04.test.ts`
- **Modificar / Reescribir:** `src/appointments/appointments.service.ts`, `src/appointments/appointments.routes.ts`, `src/notifications/reminders.routes.ts`

### Firmas y Contratos `Input -> Output`
- `src/appointments/appointments.schemas.ts`:
  - `appointmentStatusEnum`: `z.enum(['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled'])`
  - `createAppointmentSchema`: `{ patient_id: int > 0, date_time: ISO datetime string válido, duration_minutes: int (5..480, default 30), reason: string (2..300), notes?: string (max 8000) | null, status?: z.enum(['scheduled', 'confirmed']).default('scheduled') }`
  - `updateAppointmentSchema`: `{ date_time?: ISO datetime string, duration_minutes?: int (5..480), status?: appointmentStatusEnum, reason?: string (2..300), notes?: string (max 8000) | null }`
- `src/appointments/appointments.service.ts`:
  - `export interface AppointmentDTO { id: number; patient_id: number; patient_name: string; patient_blood_type: string | null; patient_allergies: string | null; doctor_id: number; date_time: string; duration_minutes: number; status: string; reason: string; notes: string | null; reminder_dismissed: number; created_at: string; updated_at: string | null; }`
  - `listAppointments(db: DatabaseSync, doctorId: number, filters: { scope?: 'pending' | 'history' | 'all'; patientId?: number }): AppointmentDTO[]`
  - `createAppointment(db: DatabaseSync, doctorId: number, input: CreateAppointmentInput): AppointmentDTO` *(valida que `patient_id` esté asignado al `doctorId`)*
  - `updateAppointment(db: DatabaseSync, doctorId: number, appointmentId: number, input: UpdateAppointmentInput): AppointmentDTO` *(permite editar `notes` tanto en citas abiertas como `completed`)*
- `src/notifications/reminders.service.ts`:
  - `export interface AppointmentReminderDTO { appointment_id: number; patient_id: number; patient_name: string; date_time: string; reason: string; hours_remaining: number; message: string; }`
  - `getUpcoming24hReminders(db: DatabaseSync, doctorId: number, now?: Date): AppointmentReminderDTO[]`
  - `dismissReminder(db: DatabaseSync, doctorId: number, appointmentId: number): boolean`
- **Endpoints (`authenticateDoctor` obligatorio):**
  - `GET /api/appointments` (`?scope=pending|history|all&patientId=`) -> `200 { appointments: AppointmentDTO[] }`
  - `POST /api/appointments` -> `201 { appointment: AppointmentDTO }` | `400` | `404`
  - `PATCH /api/appointments/:id` -> `200 { appointment: AppointmentDTO }` | `400` | `404`
  - `GET /api/reminders` -> `200 { reminders: AppointmentReminderDTO[] }`
  - `POST /api/reminders/:appointmentId/dismiss` -> `200 { dismissed: true }` | `404`

### Reglas y Restricciones
- **Mapeo PRD:** `MVP-02`, `MVP-04`, `RN-04`, `CA-02`, `CA-04`.
- **Validación de Cita (`RN-04`):** Rechazar `POST /api/appointments` con `404` si el `patient_id` no pertenece al doctor autenticado (`assigned_doctor_id = doctorId AND deleted_at IS NULL`), y con `400` si `date_time` no parsea a fecha válida.
- **Notas Editables Post-Consulta (`RN-04`, `CA-02`):** `PATCH /api/appointments/:id` no bloquea edición de `notes` cuando `status === 'completed'`.
- **Ventana Estricta de Recordatorios (`RN-04`):** `getUpcoming24hReminders` filtra exclusivamente citas con `doctor_id = doctorId`, `status IN ('scheduled', 'confirmed')`, `reminder_dismissed = 0`, y `now.getTime() <= Date.parse(date_time) <= now.getTime() + 24 * 3600 * 1000`. Citas a >24h o ya vencidas (`< now`) NO se incluyen.

### Verificación Exacta
- **Comando:** `npx.cmd vitest run tests/test_mod04.test.ts`
- **Casos obligatorios:**
  1. Crear cita para paciente propio con nota inicial -> `201`; actualizar estado a `completed` y luego editar `notes` nuevamente -> `200` conservando notas nuevas.
  2. Intentar crear cita para paciente de otro doctor o con fecha inválida -> `404` / `400`.
  3. Recordatorios 24h: cita en +6h aparece en `GET /api/reminders`; cita en +30h y cita pasada (-1h) no aparecen; al llamar `dismiss`, deja de aparecer.

---

## [MOD-05] Expedientes Locales, Guías Personales, Exportación `.zip` y Buscador Global

### Archivos Exactos (Whitelist)
- **Crear:** `src/files/file-validator.ts`, `src/files/files.service.ts`, `src/files/files.routes.ts`, `src/search/search.routes.ts`, `tests/test_mod05.test.ts`

### Firmas y Contratos `Input -> Output`
- `src/files/file-validator.ts`:
  - `export interface ValidatedFileMeta { extension: string; mimeType: string; safeOriginalName: string; }`
  - `validateUploadedFile(originalName: string, buffer: Buffer, claimedMime?: string): ValidatedFileMeta` *(lanza `BadRequestError` `400` si vacío `buffer.length === 0` o extensión/magic-bytes inválidos; `PayloadTooLargeError` `413` si `> 26_214_400` bytes)*
  - `sanitizeFileName(name: string): string`
  - `resolveUniqueFilePath(targetDir: string, sanitizedName: string, now?: Date): { storedName: string; fullPath: string }` *(si existe archivo homónimo en `targetDir`, renombra como `<base>_<YYYYMMDD_HHmmss>_<n><ext>`)*
  - `assertConfinedPath(rootDir: string, candidatePath: string): string` *(previene path traversal)*
- `src/files/files.service.ts`:
  - `export interface PatientFileDTO { id: number; patient_id: number; original_name: string; stored_name: string; relative_path: string; mime_type: string; extension: string; size_bytes: number; file_date: string; created_at: string; }`
  - `export interface DoctorGuideDTO { id: number; title: string; category: string; original_name: string; stored_name: string; relative_path: string; mime_type: string; extension: string; size_bytes: number; file_date: string; created_at: string; }`
  - `savePatientFile(db: DatabaseSync, storageDir: string, doctorId: number, patientId: number, file: Express.Multer.File, fileDate?: string): PatientFileDTO`
  - `listPatientFiles(db: DatabaseSync, doctorId: number, patientId: number): PatientFileDTO[]`
  - `getPatientFileForDownload(db: DatabaseSync, storageDir: string, doctorId: number, patientId: number, fileId: number): { fullPath: string; file: PatientFileDTO }`
  - `deletePatientFile(db: DatabaseSync, storageDir: string, doctorId: number, patientId: number, fileId: number): void`
  - `streamPatientZip(db: DatabaseSync, storageDir: string, doctorId: number, patientId: number, res: Response): Promise<void>`
  - `saveDoctorGuide(db: DatabaseSync, storageDir: string, doctorId: number, file: Express.Multer.File, meta: { title?: string; category?: string; fileDate?: string }): DoctorGuideDTO`
  - `listDoctorGuides(db: DatabaseSync, doctorId: number, category?: string): DoctorGuideDTO[]`
  - `getDoctorGuideForDownload(db: DatabaseSync, storageDir: string, doctorId: number, guideId: number): { fullPath: string; guide: DoctorGuideDTO }`
  - `deleteDoctorGuide(db: DatabaseSync, storageDir: string, doctorId: number, guideId: number): void`
- **Endpoints (`authenticateDoctor` obligatorio):**
  - `GET /api/patients/:patientId/files` -> `200 { files: PatientFileDTO[] }` | `404`
  - `POST /api/patients/:patientId/files` (`multipart/form-data`, field `file`, `file_date?`) -> `201 { file: PatientFileDTO }` | `400` | `413` | `404`
  - `GET /api/patients/:patientId/files/export-zip` -> `200 application/zip` | `404` (`EMPTY_PATIENT_FOLDER` si no hay archivos vigentes)
  - `GET /api/patients/:patientId/files/:fileId/download` -> `200` stream | `404`
  - `DELETE /api/patients/:patientId/files/:fileId` -> `200 { deleted: true }` | `404`
  - `GET /api/guides` (`?category=`) -> `200 { guides: DoctorGuideDTO[] }`
  - `POST /api/guides` (`multipart/form-data`, field `file`, `title?`, `category?`, `file_date?`) -> `201 { guide: DoctorGuideDTO }` | `400` | `413`
  - `GET /api/guides/:guideId/download` -> `200` stream | `404`
  - `DELETE /api/guides/:guideId` -> `200 { deleted: true }` | `404`
  - `GET /api/search?q=<texto>` -> `200 { patients: [...], appointments: [...], files: [...], guides: [...], actions: [...] }`

### Reglas y Restricciones
- **Mapeo PRD:** `MVP-03`, `MVP-04`, `RN-03`, `RN-05`, `CA-03`, `CA-04`.
- **Formatos y Tamaño (`RN-03`):**
  - Whitelist cerrada de extensiones + magic bytes:
    - `.pdf` (`%PDF`)
    - `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp`
    - `.doc`, `.xls`, `.ppt` (OLE2 `0xD0 0xCF 0x11 0xE0`)
    - `.docx`, `.xlsx`, `.pptx`, `.odt`, `.ods` (ZIP `0x50 0x4B 0x03 0x04`)
    - `.txt`, `.csv` (sin bytes NUL `\x00`)
  - Límite de Multer en memoria: `limits: { fileSize: 26_214_400, files: 1 }`; capturar `MulterError` (`LIMIT_FILE_SIZE` -> HTTP `413`) en middleware de errores.
- **Exportación `.zip` (`RN-05`):**
  - Usar `yazl.ZipFile` en streaming (`zipfile.outputStream.pipe(res)`), nunca cargar todo el ZIP en RAM.
  - Verificar antes de abrir stream que existen >= 1 archivos válidos en disco dentro de la carpeta del paciente; si 0 archivos -> `404 { error: "El paciente no tiene archivos en su expediente.", code: "EMPTY_PATIENT_FOLDER" }`.
  - Nunca incluir archivos de otros pacientes o de otro `doctor_id`.

### Verificación Exacta
- **Comando:** `npx.cmd vitest run tests/test_mod05.test.ts`
- **Casos obligatorios:**
  1. Subida de PDF válido y DOCX válido con el mismo nombre -> el segundo se renombra automáticamente en disco con fecha/sufijo sin sobrescribir, SQLite guarda solo `relative_path` y `file_date`.
  2. Rechazo de archivo vacío (`0 bytes` -> `400`), extensión prohibida (`.exe`/`.js` -> `400`) y tamaño > 25 MB (`413`).
  3. Descarga `.zip` de paciente con 2 archivos retorna ZIP válido conteniendo ambos archivos; paciente sin archivos retorna `404` (`EMPTY_PATIENT_FOLDER`).
  4. Doctor B no puede listar, descargar ni exportar `.zip` de archivos del paciente del Doctor A (`404`).
  5. Subida y búsqueda de guía personal del doctor + `GET /api/search?q=...` aislado por doctor.

---

## [MOD-06] Ensamblaje Express (`app.ts` / `index.ts`) y SPA Moderna en Español (`frontend/`)

### Archivos Exactos (Whitelist)
- **Modificar:** `src/app.ts`, `src/index.ts`, `src/middleware/error-handler.ts`, `src/middleware/rate-limiter.ts`, `src/middleware/audit-logger.ts`
- **Crear:** `frontend/package.json`, `frontend/index.html`, `frontend/tsconfig.json`, `frontend/vite.config.ts`, `frontend/tailwind.config.js`, `frontend/postcss.config.js`, `frontend/src/main.tsx`, `frontend/src/App.tsx`, `frontend/src/index.css`, `frontend/src/api/client.ts`, `frontend/src/types/domain.ts`, `frontend/src/components/Sidebar.tsx`, `frontend/src/components/TopBar.tsx`, `frontend/src/components/GlobalSearchModal.tsx`, `frontend/src/components/RemindersPopover.tsx`, `frontend/src/pages/AuthPage.tsx`, `frontend/src/pages/DashboardPage.tsx`, `frontend/src/pages/PatientsPage.tsx`, `frontend/src/pages/PatientDetailPage.tsx`, `frontend/src/pages/AppointmentsPage.tsx`, `frontend/src/pages/GuidesPage.tsx`, `tests/test_mod06.test.ts`

### Firmas y Contratos `Input -> Output`
- `src/app.ts`:
  - `export interface CreateAppOptions { db?: DatabaseSync; storageDir?: string; frontendDistDir?: string; }`
  - `export function createApp(options?: CreateAppOptions): Express`
  - Rutas montadas:
    - `GET /api/health` -> `200 { status: 'ok', app: 'LocalDoctors', mode: 'local' }`
    - `/api/auth`, `/api/patients` (incluye `/:patientId/files`), `/api/appointments`, `/api/reminders`, `/api/guides`, `/api/search`
    - Estáticos SPA desde `frontendDistDir` (default `path.resolve(__dirname, '../../public')`) con fallback `GET *` (no `/api/*`) -> `index.html`.
    - **Prohibido** montar `/api/health-metrics` o `/api/alerts`.
- `src/index.ts`:
  - `export interface StartedServer { server: http.Server; port: number; host: string; close: () => Promise<void>; }`
  - `export async function startServer(overrides?: Partial<{ port: number; host: string; dataDir: string; dbPath: string; frontendDistDir: string }>): Promise<StartedServer>`
  - Si es ejecutado directamente (`import.meta.url` / `require.main === module`), arranca `startServer()` y registra `SIGINT`/`SIGTERM` para cerrar HTTP y `closeDatabase()`.
- `frontend/vite.config.ts`:
  - `build.outDir: '../dist/public'`, `emptyOutDir: true`, proxy `/api -> http://127.0.0.1:3001` en dev.

### Reglas y Restricciones
- **Mapeo PRD:** `MVP-01`..`MVP-04`, `CA-01`..`CA-04`, `RN-01`..`RN-05`.
- **100% en Español:** Todas las etiquetas, botones, placeholders, mensajes de error, fechas (`es-ES` / `es-MX`) y estados en español. Cero textos en inglés en la UI.
- **Cero Métricas / Alertas Heredadas (`RN-01`):** Prohibido mostrar gráficas de pasos, calorías, presión o alertas de salud en ninguna vista.
- **Flujo de Sesiones Recientes (`RN-02`):** En `AuthPage.tsx`, mostrar hasta 3 tarjetas de sesiones recientes; al hacer clic, autocompleta `identifier` y enfoca el campo de contraseña (**siempre exige escribir contraseña**).
- **Atajos y Buscador Global (`MVP-04`):** `Ctrl+K` abre `GlobalSearchModal` (busca opciones del sistema, pacientes por nombre, citas y guías); `Ctrl+P` abre búsqueda enfocada en pacientes; `Ctrl+N` abre alta rápida de paciente.
- **Recordatorios 24h (`RN-04`):** `RemindersPopover.tsx` consulta `GET /api/reminders` al iniciar sesión y cada 60 s en memoria mientras la app está abierta; muestra badge y avisos internos exclusivamente para citas en las próximas 24 h.
- **Expedientes y Guías (`RN-03`, `RN-05`):** Mostrar etiqueta de fecha en cada documento; actualización inmediata de lista tras subir; botón de descarga `.zip` que muestra toast/alerta clara en español si la carpeta del paciente está vacía (`EMPTY_PATIENT_FOLDER`).

### Verificación Exacta
- **Comandos:**
  - `npm.cmd run build:frontend` *(compila `frontend/` a `dist/public` sin errores TS/Vite)*
  - `npx.cmd vitest run tests/test_mod06.test.ts` *(verifica `/api/health`, `404` en `/api/health-metrics` y `/api/alerts`, serving de SPA y flujo end-to-end API completo)*

---

## [MOD-07] Empaquetado Electron Windows (Instalador NSIS + Bandeja `Tray`) y Portable ChromeOS (Crostini)

### Archivos Exactos (Whitelist)
- **Modificar:** `package.json` (scripts `build`, `build:backend`, `build:frontend`, `build:electron`, `package:win`, `package:chromeos`, y bloque `"build"` de `electron-builder`)
- **Crear:** `electron/tsconfig.json`, `electron/main.ts`, `electron/preload.ts`, `electron/assets/icon.ico`, `electron/assets/icon.png`, `electron/assets/tray-icon.png`, `portable-chromeos/iniciar-localdoctors.sh`, `portable-chromeos/localdoctors.desktop`, `portable-chromeos/package-chromeos.mjs`, `tests/test_mod07.test.ts`

### Firmas y Contratos `Input -> Output`
- `electron/main.ts`:
  - `app.setName('LocalDoctors')` (resuelve `app.getPath('userData')` a `%APPDATA%\LocalDoctors` en Windows).
  - `app.requestSingleInstanceLock()`: si retorna `false`, ejecuta `app.quit()`; en evento `'second-instance'`, restaura y enfoca `mainWindow`.
  - Arranque backend embebido:
    - Intenta `startServer({ port: 0, host: '127.0.0.1', dataDir: app.getPath('userData'), frontendDistDir })` directamente en el proceso Electron.
    - **Contrato de resiliencia `node:sqlite`:** Verifica previamente `canLoadNodeSqlite()` (`import('node:sqlite')`). Si el binario Electron descargado no expusiera `node:sqlite`, lanza el servidor compilado `dist/src/index.js` vía `child_process.spawn` con el binario Node portátil (`extraResources` si existe o `node` en `PATH`) esperando `GET /api/health` con timeout 10s.
  - `createMainWindow(port: number): BrowserWindow` -> carga `http://127.0.0.1:${port}`, `contextIsolation: true`, `nodeIntegration: false`, `autoHideMenuBar: true`.
  - `createSystemTray(mainWindow: BrowserWindow, onQuit: () => Promise<void>): Tray` -> menú contextual en español: `Abrir LocalDoctors`, `Cerrar completamente`.
  - Evento `mainWindow.on('close', e)`: si `!isQuitting`, `e.preventDefault(); mainWindow.hide();`.
- `electron/preload.ts`:
  - `contextBridge.exposeInMainWorld('localDoctorsDesktop', { isDesktop: true, platform: process.platform })`
- `portable-chromeos/iniciar-localdoctors.sh`:
  - Verifica `node -v` (`>= 22`), define `LOCALDOCTORS_DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/LocalDoctors"`, ejecuta `node dist/src/index.js` en segundo plano guardando PID, espera `http://127.0.0.1:${PORT:-3001}/api/health` y abre Chrome/Chromium en `--app=http://127.0.0.1:${PORT:-3001}` (fallback `xdg-open`).
- `portable-chromeos/package-chromeos.mjs`:
  - Empaqueta `dist/`, `package.json`, `node_modules/` (o manifiesto de instalación local) y scripts de `portable-chromeos/` dentro de `release/LocalDoctors-ChromeOS-portable/` y `release/LocalDoctors-ChromeOS-portable.zip` usando `yazl`.

### Reglas y Restricciones
- **Mapeo PRD:** `MVP-05`, `CA-05`.
- **Configuración NSIS (`package.json` -> `"build"`):**
  - `appId`: `"com.localdoctors.app"`
  - `productName`: `"LocalDoctors"`
  - `directories`: `{ "output": "release" }`
  - `files`: `["dist/**/*", "electron/assets/**/*", "package.json"]`
  - `win`: `{ "target": [{ "target": "nsis", "arch": ["x64"] }], "icon": "electron/assets/icon.ico" }`
  - `nsis`: `{ "oneClick": false, "allowToChangeInstallationDirectory": true, "createDesktopShortcut": true, "createStartMenuShortcut": true, "shortcutName": "LocalDoctors" }`
- **Assets Válidos:** `icon.ico` (formato ICO válido multi-resolución 16x16/32x32/256x256 o PNG embebido) e `icon.png` / `tray-icon.png` (PNG válidos reales) deben existir en `electron/assets/` antes de ejecutar `electron-builder`.
- **Cero Dependencias de Nube:** Electron y el paquete ChromeOS enlazan exclusivamente en `127.0.0.1`.

### Verificación Exacta
- **Comandos:**
  - `npm.cmd run build` *(compila backend TS + frontend Vite + electron TS)*
  - `npx.cmd vitest run tests/test_mod07.test.ts` *(verifica presencia y validez de `electron/assets/*`, compilación `dist/electron/main.js`, `dist/public/index.html`, generación del paquete portable ChromeOS y `iniciar-localdoctors.sh`)*
  - `npm.cmd run package:win` *(genera el instalador `.exe` NSIS en `release/`)*

---

## [GLOBAL v2.1]

### Indicadores de Orquestación v2.1
- **UI_FRONTEND:** `SI`
- **Grafo de Ejecución v2.1:** `MOD-08 -> MOD-09 -> MOD-10`
- **Restricción WDAC / Binarios Nativos:** 100% pure-JS en runtime adicional; **prohibido** instalar paquetes con compilación C++/N-API (`canvas`, `sharp`, `sqlite3`, `better-sqlite3`, `adm-zip` con binarios o librerías nativas de LibreOffice/PDF).

### Paquetes Nuevos Permitidos (Delta sobre Lista Cerrada v2.0.0)
- **Raíz (`package.json` -> `dependencies`):**
  - `pdf-lib`: `^1.17.1` *(generación de PDF limpio de diagnóstico/récipe y superposición fiel de texto sobre plantillas `.pdf` respetando membretes y márgenes)*
  - `jszip`: `^3.10.1` *(inyección XML en plantillas `.docx` preservando estilos/decoraciones y descompresión segura anti Zip-Slip de copias de seguridad `.zip`)*
- **Frontend (`frontend/package.json`):** Sin dependencias nuevas (`lucide-react`, `react`, `react-dom` existentes cubren toda la UI v2.1).

### Variables de Entorno Adicionales (`.env.example`)
- Sin variables nuevas obligatorias; opcionales:
  - `BACKUP_MAX_ZIP_BYTES` *(default `524288000` = 500 MB para subida de respaldo `.zip` en restauración)*

### Árbol de Directorios Adicional v2.1
```text
LocalDoctors/
├── src/
│   ├── recipes/
│   │   ├── recipes.schemas.ts
│   │   ├── recipes.service.ts
│   │   └── recipes.routes.ts
│   └── backup/
│       ├── backup.service.ts
│       └── backup.routes.ts
├── frontend/src/
│   ├── api/
│   │   ├── recipes.ts
│   │   └── backup.ts
│   └── components/
│       ├── RecipeTemplateModal.tsx
│       ├── EmitRecipeModal.tsx
│       └── RestoreBackupModal.tsx
└── tests/
    ├── test_mod08.test.ts
    ├── test_mod09.test.ts
    └── test_mod10.test.ts
```

### Rutas de Almacenamiento Local v2.1 (Cero-BLOBs)
- Temporales de subida (`multer.diskStorage`): `<LOCALDOCTORS_DATA_DIR>/tmp/` *(limpieza obligatoria en `finally`)*
- Expedientes y guías v2.0.0 (conservadas sin cambios): `<storageDir>/doctors/<doctor_id>/patients/<patient_id>/` y `<storageDir>/doctors/<doctor_id>/guides/`
- Plantillas de récipe: `<storageDir>/doctor_<doctor_id>/recipe_templates/<stored_name>` (`relative_path`: `doctor_<doctor_id>/recipe_templates/<stored_name>`)
- Récipes emitidos: `<storageDir>/doctor_<doctor_id>/patient_<patient_id>/recipes/<stored_name>` (`relative_path`: `doctor_<doctor_id>/patient_<patient_id>/recipes/<stored_name>`)

### Esquema Exacto de Datos (DDL SQLite `003_localdoctors_v2_1`)

```sql
-- 1) Ampliar CHECK de size_bytes a 200 MB (209715200 bytes) en patient_files y doctor_guides
PRAGMA foreign_keys = OFF;
BEGIN IMMEDIATE;

DROP TABLE IF EXISTS patient_files_v21;
CREATE TABLE patient_files_v21 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  extension TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 209715200),
  file_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO patient_files_v21 (
  id, patient_id, doctor_id, original_name, stored_name, relative_path,
  mime_type, extension, size_bytes, file_date, created_at
)
SELECT
  id, patient_id, doctor_id, original_name, stored_name, relative_path,
  mime_type, extension, size_bytes, file_date, created_at
FROM patient_files;
DROP TABLE patient_files;
ALTER TABLE patient_files_v21 RENAME TO patient_files;
CREATE INDEX IF NOT EXISTS idx_patient_files_patient_doctor
  ON patient_files(patient_id, doctor_id, file_date DESC);

DROP TABLE IF EXISTS doctor_guides_v21;
CREATE TABLE doctor_guides_v21 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  extension TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 209715200),
  file_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO doctor_guides_v21 (
  id, doctor_id, title, category, original_name, stored_name, relative_path,
  mime_type, extension, size_bytes, file_date, created_at
)
SELECT
  id, doctor_id, title, category, original_name, stored_name, relative_path,
  mime_type, extension, size_bytes, file_date, created_at
FROM doctor_guides;
DROP TABLE doctor_guides;
ALTER TABLE doctor_guides_v21 RENAME TO doctor_guides;
CREATE INDEX IF NOT EXISTS idx_doctor_guides_doctor
  ON doctor_guides(doctor_id, category, file_date DESC);

-- 2) Tablas de plantillas de récipe y récipes emitidos (cero BLOBs)
CREATE TABLE IF NOT EXISTS recipe_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'docx')),
  original_name TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  margins_json TEXT NOT NULL DEFAULT '{"top":120,"right":48,"bottom":72,"left":48,"fontSize":11}',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_recipe_templates_doctor
  ON recipe_templates(doctor_id, is_active, id DESC);

CREATE TABLE IF NOT EXISTS patient_recipes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  patient_id INTEGER NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
  template_id INTEGER REFERENCES recipe_templates(id) ON DELETE SET NULL,
  patient_name TEXT NOT NULL,
  recipe_text TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK (file_type IN ('pdf', 'docx')),
  original_name TEXT NOT NULL,
  relative_path TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_patient_recipes_patient_doctor
  ON patient_recipes(patient_id, doctor_id, created_at DESC, id DESC);

INSERT INTO schema_migrations (version) VALUES ('003_localdoctors_v2_1');

COMMIT;
PRAGMA foreign_keys = ON;
```

---

## [MOD-08] Recordatorios Calendario Hoy/Mañana, Archivos 200 MB (Disk Streaming), Diagnóstico/Notas 10,000 Chars y Descarga

### Archivos Exactos (Whitelist)
- **Modificar (Backend y Config):** `package.json` *(agregar `pdf-lib: ^1.17.1`)*, `src/config.ts`, `src/database/migrations.ts`, `src/notifications/reminders.service.ts`, `src/notifications/reminders.routes.ts`, `src/files/file-validator.ts`, `src/files/files.service.ts`, `src/files/files.routes.ts`, `src/patients/patients.schemas.ts`, `src/patients/patients.service.ts`, `src/patients/patients.routes.ts`, `src/appointments/appointments.schemas.ts`
- **Modificar (Frontend SPA):** `frontend/src/types/api.ts`, `frontend/src/api/reminders.ts`, `frontend/src/api/patients.ts`, `frontend/src/utils/files.ts`, `frontend/src/components/RemindersPopover.tsx`, `frontend/src/components/PatientFormModal.tsx`, `frontend/src/components/AppointmentModal.tsx`, `frontend/src/pages/AppointmentsPage.tsx`, `frontend/src/pages/PatientsPage.tsx`, `frontend/src/App.tsx`
- **Modificar / Crear (Tests):** `tests/test_mod04.test.ts` *(ajustar prueba de corte `in30h` a `+72h` para respetar nueva regla calendario)*, `tests/test_mod05.test.ts` *(evitar asignar `200 MB` en RAM con `Buffer.alloc` en test HTTP)*, `tests/test_mod08.test.ts`

### Firmas y Contratos `Input -> Output`
- `src/config.ts`:
  - `MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024` (`209_715_200` bytes).
  - `export interface AppConfig { ...; tmpDir: string; maxFileSizeBytes: number; ... }` *(añade `tmpDir: path.join(dataDir, 'tmp')`)*.
- `src/database/migrations.ts`:
  - `export interface MigrationResult { applied: boolean; backupPath: string | null; migratedDoctors: number; migratedPatients: number; removedLegacyTables: string[]; appliedVersions?: string[]; }`
  - `runMigrations(db: DatabaseSync, dbFilePath?: string): MigrationResult` *(aplica `002_localdoctors_v2` si falta y luego de forma idempotente `003_localdoctors_v2_1` incluyendo el bloque DDL completo v2.1 de `[GLOBAL v2.1]` + `PRAGMA foreign_key_check`)*.
- `src/notifications/reminders.service.ts`:
  - `export interface AppointmentReminderDTO { appointment_id: number; patient_id: number; patient_name: string; date_time: string; reason: string; hours_remaining: number; day_label: 'Hoy' | 'Mañana'; message: string; }`
  - `export function getUpcoming24hReminders(db: DatabaseSync, doctorId: number, now?: Date, tzOffsetMinutes?: number): AppointmentReminderDTO[]`
    - `tzOffsetMinutes` sigue convención JS `Date.getTimezoneOffset()` (`UTC - local` en minutos; default `now.getTimezoneOffset()`).
    - Calcula `todayEndMs` (23:59:59.999 local de hoy) y `tomorrowEndMs` (23:59:59.999 local de mañana); `maxMs = Math.max(nowMs + 24 * 3_600_000, tomorrowEndMs)`.
    - Filtra `nowMs <= appointmentMs <= maxMs`, `status IN ('scheduled', 'confirmed')`, `reminder_dismissed = 0`, `p.deleted_at IS NULL`.
    - Asigna `day_label = appointmentMs <= todayEndMs ? 'Hoy' : 'Mañana'`.
- `src/notifications/reminders.routes.ts`:
  - `GET /api/reminders?tzOffsetMinutes=<int -840..840>` -> `200 { reminders: AppointmentReminderDTO[] }` | `400` *(si `tzOffsetMinutes` inválido)* | `401`.
- `src/files/file-validator.ts`:
  - `export const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024;`
  - `export function readFileHeaderBytes(filePath: string, byteCount?: number): Buffer` *(default `byteCount = 16`; abre descriptor con `fs.openSync(filePath, 'r')`, lee `<= 16` bytes con `fs.readSync`, cierra en `finally`; jamás carga el archivo entero en RAM)*.
  - `export function validateUploadedFileOnDisk(filePath: string, originalName: string, sizeBytes: number, claimedMime?: string): ValidatedFileMeta` *(lanza `BadRequestError` `400` si vacío `sizeBytes <= 0`, MIME bloqueado, extensión no permitida o magic bytes de los primeros 16 bytes inválidos; `PayloadTooLargeError` `413` si `sizeBytes > MAX_FILE_SIZE_BYTES`)*.
  - Mantener `validateUploadedFile(originalName, buffer, claimedMime)` actualizado a `200 MB` para compatibilidad.
- `src/files/files.routes.ts` & `src/files/files.service.ts`:
  - `multer.diskStorage({ destination: tmpDir, filename: () => crypto.randomUUID() + ext })` con `limits: { fileSize: MAX_FILE_SIZE_BYTES, files: 1 }`.
  - Limpieza automática garantizada de `req.file.path` en `finally` (y en error de validación / `MulterError`).
  - `savePatientFile` y `saveDoctorGuide` validan con `validateUploadedFileOnDisk` (si `file.path` existe) y mueven/copian archivo a carpeta final usando `fs.renameSync` con fallback `EXDEV` (`copyFileSync` + `rmSync`).
- `src/patients/patients.schemas.ts` & `src/appointments/appointments.schemas.ts`:
  - `clinical_summary`: `optionalTrimmedString(10_000, 'clinical_summary')`.
  - `notes` en `createAppointmentSchema` y `updateAppointmentSchema`: `z.string().trim().max(10_000, 'Las notas no pueden exceder 10000 caracteres.').nullable().optional()`.
- `src/patients/patients.service.ts` & `src/patients/patients.routes.ts`:
  - `export async function generatePatientDiagnosisDownload(db: DatabaseSync, doctorId: number, patientId: number, format: 'pdf' | 'txt'): Promise<{ buffer: Buffer; filename: string; mimeType: string }>`
    - Si `clinical_summary` está vacío/null **y** ninguna cita del paciente tiene `notes` no vacías -> lanza `BadRequestError('El paciente no tiene diagnóstico ni notas clínicas registradas para descargar.', 'EMPTY_DIAGNOSIS')` (`400`).
    - `format === 'pdf'`: genera PDF multipágina legible con `pdf-lib` (`StandardFonts.Helvetica` + `HelveticaBold`, sanitizando caracteres fuera de WinAnsi) incluyendo datos del paciente, médico, fecha de emisión, resumen clínico/diagnóstico y notas cronológicas de consultas.
    - `format === 'txt'`: genera texto plano UTF-8 estructurado con los mismos campos.
  - `GET /api/patients/:id/diagnosis/download?format=pdf|txt` *(default `pdf`; `authenticateDoctor`)* -> `200` (`application/pdf` o `text/plain; charset=utf-8`, `Content-Disposition: attachment`) | `400` (`EMPTY_DIAGNOSIS` o formato inválido) | `404`.

### Reglas y Restricciones
- **Mapeo PRD:** `MVP-01`, `MVP-03`, `MVP-04`, `RN-01`, `RN-03`, `RN-04`, `CA-01`, `CA-04`, `CA-05`.
- **Alerta Visual Inmediata y Sin Falsas Alertas (`RN-01`, `CA-01`):**
  - En `frontend/src/App.tsx`, `RemindersPopover` se refresca inmediatamente al crear o editar una cita (desde `AppointmentModal`, `AppointmentsPage` o `PatientsPage`).
  - Cuando `reminders.length > 0` y aparecen nuevos recordatorios (al iniciar sesión o al guardar cita para hoy/mañana), la app muestra un banner de alerta visual en `App.tsx` + toast informativo (`Hoy` / `Mañana`); si `reminders.length === 0`, no muestra banner ni alerta.
- **Zero-RAM en Subida 200 MB (`RN-03`):** Prohibido usar `multer.memoryStorage()` o `fs.readFileSync(fullPath)` en validación de archivos de expedientes/guías; solo se leen los primeros `16` bytes del descriptor en disco.

### Verificación Exacta
- **Comandos:**
  - `npx.cmd vitest run tests/test_mod08.test.ts`
  - `npx.cmd vitest run tests/test_mod04.test.ts tests/test_mod05.test.ts`
  - `npm.cmd run build:frontend`
- **Casos obligatorios (`tests/test_mod08.test.ts`):**
  1. Recordatorios calendario: cita para mañana a las `23:30` (>24 h desde `now = 09:00` local con `tzOffsetMinutes`) aparece en `GET /api/reminders` con `day_label === 'Mañana'`; cita de hoy aparece con `day_label === 'Hoy'`; cita pasado mañana no aparece.
  2. Subida con `multer.diskStorage`: archivo válido de prueba se valida leyendo primeros 16 bytes, se limpia el archivo temporal de `tmp/`, y `validateUploadedFileOnDisk` sobre archivo sparse de `200 MB + 1 byte` lanza `PayloadTooLargeError` (`413`) sin cargar 200 MB en RAM; `patient_files` permite `size_bytes = 100 * 1024 * 1024` tras migración `003_localdoctors_v2_1`.
  3. `clinical_summary` y `notes` aceptan exactamente `10_000` caracteres (`201`/`200`) y rechazan `10_001` (`400`).
  4. `GET /api/patients/:id/diagnosis/download`: paciente sin diagnóstico ni notas -> `400 EMPTY_DIAGNOSIS`; con diagnóstico -> `200 application/pdf` (`%PDF`) y `?format=txt` -> `200 text/plain` con nombre del paciente y fecha; otro doctor -> `404`.

---

## [MOD-09] Plantillas de Récipes (`.pdf` / `.docx`) y Emisión/Historial de Récipes

### Archivos Exactos (Whitelist)
- **Modificar (Backend):** `package.json` *(asegurar `jszip: ^3.10.1` y `pdf-lib: ^1.17.1`)*, `src/database/migrations.ts` *(verificar `recipe_templates` y `patient_recipes` en `003_localdoctors_v2_1`)*, `src/app.ts` *(montar rutas de récipes)*
- **Crear (Backend):** `src/recipes/recipes.schemas.ts`, `src/recipes/recipes.service.ts`, `src/recipes/recipes.routes.ts`
- **Modificar (Frontend SPA):** `frontend/src/types/api.ts`, `frontend/src/api/index.ts`, `frontend/src/components/Sidebar.tsx`, `frontend/src/App.tsx`, `frontend/src/pages/AppointmentsPage.tsx`, `frontend/src/pages/PatientsPage.tsx`
- **Crear (Frontend SPA):** `frontend/src/api/recipes.ts`, `frontend/src/components/RecipeTemplateModal.tsx`, `frontend/src/components/EmitRecipeModal.tsx`
- **Crear (Tests):** `tests/test_mod09.test.ts`

### Firmas y Contratos `Input -> Output`
- `src/recipes/recipes.schemas.ts`:
  - `recipeMarginsSchema`: `{ top: number (20..500, default 120), right: number (15..250, default 48), bottom: number (20..400, default 72), left: number (15..250, default 48), fontSize: number (8..20, default 11) }`
  - `updateRecipeTemplateSchema`: `{ name?: string (1..120), is_active?: boolean, margins?: recipeMarginsSchema }`
  - `createPatientRecipeSchema`: `{ appointment_id?: int > 0 | null, template_id?: int > 0 | null, recipe_text: string (trim, min 1, max 10_000), issue_date?: YYYY-MM-DD }`
- `src/recipes/recipes.service.ts`:
  - `export interface RecipeMargins { top: number; right: number; bottom: number; left: number; fontSize: number; }`
  - `export interface RecipeTemplateDTO { id: number; doctor_id: number; name: string; file_type: 'pdf' | 'docx'; original_name: string; relative_path: string; margins: RecipeMargins; is_active: boolean; created_at: string; }`
  - `export interface PatientRecipeDTO { id: number; doctor_id: number; patient_id: number; appointment_id: number | null; template_id: number | null; patient_name: string; recipe_text: string; file_type: 'pdf' | 'docx'; original_name: string; relative_path: string; created_at: string; }`
  - `listRecipeTemplates(db: DatabaseSync, doctorId: number): RecipeTemplateDTO[]`
  - `saveRecipeTemplate(db: DatabaseSync, storageDir: string, doctorId: number, file: Express.Multer.File, meta: { name?: string; margins?: Partial<RecipeMargins>; activate?: boolean }): Promise<RecipeTemplateDTO>`
    - Acepta solo `.pdf` o `.docx` no vacíos `<= 25 MB` (`26_214_400` bytes).
    - Valida integridad real: `PDFDocument.load(bytes)` para `.pdf`; `JSZip.loadAsync(bytes)` verificando presencia de `word/document.xml` para `.docx` -> si corrupto lanza `BadRequestError` (`400`, `'CORRUPT_TEMPLATE'`).
    - Guarda en `<storageDir>/doctor_<doctorId>/recipe_templates/<stored_name>`.
    - Si `activate !== false`, desactiva previas del doctor (`is_active = 0`) y guarda nueva con `is_active = 1`.
  - `updateRecipeTemplate(db: DatabaseSync, doctorId: number, templateId: number, input: UpdateRecipeTemplateInput): RecipeTemplateDTO`
  - `getRecipeTemplateFile(db: DatabaseSync, storageDir: string, doctorId: number, templateId: number): { fullPath: string; template: RecipeTemplateDTO }`
  - `deleteRecipeTemplate(db: DatabaseSync, storageDir: string, doctorId: number, templateId: number): void`
  - `listPatientRecipes(db: DatabaseSync, doctorId: number, patientId: number): PatientRecipeDTO[]`
  - `emitPatientRecipe(db: DatabaseSync, storageDir: string, doctorId: number, patientId: number, input: CreatePatientRecipeInput): Promise<PatientRecipeDTO>`
    - Verifica paciente activo perteneciente a `doctorId` (`404` si no). Si `appointment_id` se envía, verifica que pertenezca a `(doctorId, patientId)` (`404` si no).
    - Resuelve plantilla (`input.template_id` o activa del doctor); si no hay plantilla activa (`null`), genera `.pdf` limpio estándar (`RN-02`).
    - **Render `.pdf` (`pdf-lib`):** Carga plantilla PDF, preserva páginas/membrete, dibuja encabezado (`Paciente`, `Fecha`, `Médico`) y `recipe_text` con salto de línea automático respetando `margins` (`top`, `right`, `bottom`, `left`, `fontSize`) y paginando copiando la plantilla si el texto excede `bottom`.
    - **Render `.docx` (`jszip`):** Carga archivo `.docx`, preserva `styles.xml`, `header*.xml`, `footer*.xml`, `media/*` y decoraciones; procesa `word/document.xml` escapando XML y reemplazando marcadores `{{PACIENTE}}`, `{{FECHA}}`, `{{RECETA}}`, `{{DOCTOR}}` (incluyendo runs divididos dentro de `<w:p>`), o si no existen marcadores, inserta párrafos `<w:p>` limpios dentro de `<w:body>` justo antes de `<w:sectPr` (o `</w:body>`).
    - Guarda en `<storageDir>/doctor_<doctorId>/patient_<patientId>/recipes/<stored_name>` e inserta en `patient_recipes`.
  - `getPatientRecipeForDownload(db: DatabaseSync, storageDir: string, doctorId: number, patientId: number, recipeId: number): { fullPath: string; recipe: PatientRecipeDTO; mimeType: string }`
- `src/recipes/recipes.routes.ts` *(todo con `authenticateDoctor` y `multer.diskStorage` en `tmpDir` con limpieza en `finally`)*:
  - `GET /api/recipe-templates` -> `200 { templates: RecipeTemplateDTO[] }`
  - `POST /api/recipe-templates` -> `201 { template: RecipeTemplateDTO }` | `400` | `413`
  - `PATCH /api/recipe-templates/:id` -> `200 { template: RecipeTemplateDTO }` | `400` | `404`
  - `GET /api/recipe-templates/:id/file` (`?inline=1`) -> `200` stream | `404`
  - `DELETE /api/recipe-templates/:id` -> `200 { deleted: true }` | `404`
  - `GET /api/patients/:patientId/recipes` -> `200 { recipes: PatientRecipeDTO[] }` | `404`
  - `POST /api/patients/:patientId/recipes` -> `201 { recipe: PatientRecipeDTO }` | `400` | `404`
  - `GET /api/patients/:patientId/recipes/:recipeId/download` (`?inline=1`) -> `200` stream (`inline` si `?inline=1` en PDF) | `404`
- `src/app.ts`:
  - Montar `app.use('/api/recipe-templates', recipeTemplatesRouter)` y `app.use('/api/patients', patientRecipesRouter)`.

### Reglas y Restricciones
- **Mapeo PRD:** `MVP-02`, `RN-02`, `CA-02`, `CA-03`.
- **Flujo Automático al Completar Consulta (`CA-03`, `RN-02`):**
  - En `AppointmentsPage.tsx` y `PatientsPage.tsx`, al transicionar una cita a `status === 'completed'` (desde un estado distinto de `completed`), se abre automáticamente `EmitRecipeModal` precargado con paciente, cita y plantilla activa (o formato limpio estándar si no hay plantilla).
  - Cancelar o cerrar `EmitRecipeModal` nunca revierte `status = 'completed'`.
  - Botón `"Imprimir"` en `EmitRecipeModal` / historial de récipes: si `file_type === 'pdf'`, carga `?inline=1` vía `fetch` autenticado en Blob URL dentro de `<iframe>` oculto y dispara `contentWindow.print()`; si `file_type === 'docx'`, imprime vista limpia estructurada y permite descargar el `.docx` con membrete intacto.

### Verificación Exacta
- **Comandos:**
  - `npx.cmd vitest run tests/test_mod09.test.ts`
  - `npm.cmd run build:frontend`
- **Casos obligatorios (`tests/test_mod09.test.ts`):**
  1. Subida de plantilla `.pdf` válida y `.docx` válida -> `201`; rechazo de archivo vacío, `.txt`/`.exe` o `.pdf`/`.docx` corruptos -> `400`.
  2. Ajuste de `margins` e `is_active` vía `PATCH /api/recipe-templates/:id` (solo una plantilla activa por doctor) y vista/descarga vía `GET /api/recipe-templates/:id/file?inline=1`.
  3. Emisión sobre plantilla `.pdf` (`POST /api/patients/:patientId/recipes`) guarda archivo válido `%PDF` en `storage/doctor_<id>/patient_<pid>/recipes/`, registra en `patient_recipes` (cero BLOBs) y descarga con `Content-Disposition: inline` si `?inline=1`.
  4. Emisión sobre plantilla `.docx` con `{{PACIENTE}}`/`{{RECETA}}` y sin marcadores (inyección antes de `<w:sectPr>`) preserva otros archivos internos del `.docx` (`styles.xml`/`header1.xml`) e inyecta texto escapado correctamente.
  5. Emisión sin plantilla activa genera `.pdf` limpio estándar (`template_id = null`); aislamiento total entre Doctor A y Doctor B (`404`).

---

## [MOD-10] Copia de Seguridad Portátil (`.zip`) y Restauración ("Carga tu copia de seguridad")

### Archivos Exactos (Whitelist)
- **Crear (Backend):** `src/backup/backup.service.ts`, `src/backup/backup.routes.ts`
- **Modificar (Backend):** `src/config.ts` *(opcional `backupMaxZipBytes: number`, default `500 * 1024 * 1024`)*, `src/app.ts` *(montar `app.use('/api/backup', backupRoutes)`)*
- **Crear (Frontend SPA):** `frontend/src/api/backup.ts`, `frontend/src/components/RestoreBackupModal.tsx`
- **Modificar (Frontend SPA):** `frontend/src/types/api.ts`, `frontend/src/api/index.ts`, `frontend/src/pages/AuthPage.tsx` *(botón/ventana `"Carga tu copia de seguridad"`)*, `frontend/src/components/Sidebar.tsx`, `frontend/src/App.tsx` *(opciones `"Exportar copia (.zip)"` y `"Carga tu copia de seguridad"` desde sesión activa)*
- **Crear (Tests):** `tests/test_mod10.test.ts`

### Firmas y Contratos `Input -> Output`
- `src/backup/backup.service.ts`:
  - `export interface RestoreBackupSummary { patients_restored: number; appointments_restored: number; recipe_templates_restored: number; patient_recipes_restored: number; patient_files_restored: number; doctor_guides_restored: number; }`
  - `export interface RestoreBackupResponseDTO { token: string; doctor: DoctorPublicDTO; summary: RestoreBackupSummary; }`
  - `export function assertSafeZipEntryPath(entryPath: string): string` *(anti Zip-Slip: rechaza rutas vacías, `\0`, `\\`, `/`, unidades Windows `C:`, segmentos `.` o `..`; exige que los adjuntos inicien con `files/`)*
  - `export async function exportDoctorBackupZip(db: DatabaseSync, storageDir: string, doctorId: number, res: Response): Promise<void>`
    - Consulta exclusivamente datos del `doctorId` autenticado: usuario doctor (incluyendo `password_hash`), `patients` (`assigned_doctor_id = ?`), `appointments` (`doctor_id = ?`), `recipe_templates`, `patient_recipes`, `patient_files`, `doctor_guides`.
    - Construye `manifest.json` (`format: 'localdoctors-backup'`, `version: '2.1'`) y empaqueta en streaming con `yazl.ZipFile` (`manifest.json` + archivos reales existentes en disco bajo `files/<relative_path>`).
  - `export async function restoreDoctorBackupZip(db: DatabaseSync, storageDir: string, zipFilePath: string, password: string): Promise<RestoreBackupResponseDTO>`
    - Valida archivo `.zip` no vacío en disco (magic bytes `PK\x03\x04` en primeros 16 bytes) y abre con `JSZip.loadAsync`.
    - Valida cada entrada contra Zip-Slip (`assertSafeZipEntryPath`) y tamaño máximo anti zip-bomb (`totalUncompressed <= 1024 * 1024 * 1024`).
    - Extrae y valida `manifest.json` con Zod (`format === 'localdoctors-backup'`, `version === '2.1'`, `doctor.role === 'doctor'`, `password_hash` válido).
    - **Seguridad Obligatoria:** Verifica `await bcrypt.compare(password, manifest.doctor.password_hash)` -> si falla, lanza `UnauthorizedError('Contraseña incorrecta para esta copia de seguridad.')` (`401`) sin modificar BD ni disco.
    - Si ya existe en `users` un registro con `LOWER(email) = LOWER(manifest.doctor.email)`:
      - Si `existing.role !== 'doctor'` -> lanza `ConflictError` (`409`).
      - Verifica adicionalmente `await bcrypt.compare(password, existing.password_hash)` -> si no coincide con el doctor local existente, lanza `UnauthorizedError('La contraseña no coincide con la cuenta local existente.')` (`401`) para impedir suplantación.
      - Reutiliza `existing.id`; si el email es nuevo, resuelve colisión de `username` si otro usuario ya lo usa e inserta nuevo doctor en `users`.
    - Dentro de `BEGIN IMMEDIATE ... COMMIT` en SQLite:
      - Remapea IDs con `Map<number, number>` (`patientIdMap`, `appointmentIdMap`, `templateIdMap`) e inserta todas las entidades respetando `assigned_doctor_id` / `doctor_id = targetDoctorId`.
      - Extrae y escribe cada archivo físico desde el `.zip` en `storageDir` (`doctors/<targetDoctorId>/...` para `patient_files`/`doctor_guides`; `doctor_<targetDoctorId>/...` para `recipe_templates`/`patient_recipes`) usando `assertConfinedPath` y `resolveUniqueFilePath`, registrando `writtenPaths`.
      - Registra sesión en `recent_sessions` (Top 3), hace `COMMIT` y genera JWT con `verifyDoctorToken`-compatible payload.
    - En caso de cualquier error: ejecuta `ROLLBACK` en SQLite y elimina todos los archivos en `writtenPaths` (cero datos parciales ni mezcla/borrado de otros doctores).
- `src/backup/backup.routes.ts` (montado en `/api/backup`):
  - `GET /api/backup/export` (con `authenticateDoctor`) -> `200 application/zip` (`Content-Disposition: attachment; filename="localdoctors-respaldo-<username>-<YYYY-MM-DD>.zip"`) | `401`
  - `POST /api/backup/restore` (sin JWT previo; `authRateLimiter` + `multer.diskStorage` en `tmpDir` aceptando campo `file` + `req.body.password`; limpia `req.file.path` en `finally`) -> `200 RestoreBackupResponseDTO` | `400` *(ZIP corrupto / Zip-Slip / manifest inválido / falta contraseña)* | `401` *(contraseña incorrecta)* | `409` | `413`

### Reglas y Restricciones
- **Mapeo PRD:** `MVP-05`, `RN-05`, `CA-06`.
- **Aislamiento y No Destrucción (`RN-05`):**
  - Exportar nunca incluye registros de otros doctores ni `.jwt_secret`.
  - Restaurar nunca ejecuta `DELETE` ni `TRUNCATE` sobre otros doctores, sus pacientes, citas o archivos locales existentes.
- **UI `"Carga tu copia de seguridad"` (`CA-06`):**
  - Accesible desde `AuthPage.tsx` (en máquina nueva sin sesión previa) y desde `Sidebar.tsx` / `App.tsx` (en sesión activa).
  - Al completarse `200`, guarda `token` vía `setAuthToken(res.token)`, actualiza `doctor` en `App.tsx`, muestra resumen de registros restaurados y entra directo a la sesión del doctor restaurado.

### Verificación Exacta
- **Comandos:**
  - `npx.cmd vitest run tests/test_mod10.test.ts`
  - `npm.cmd run build`
  - `npm.cmd test`
- **Casos obligatorios (`tests/test_mod10.test.ts`):**
  1. Doctor A con paciente, cita, plantilla de récipe, récipe emitido, expediente y guía exporta `.zip` vía `GET /api/backup/export`; el ZIP contiene `manifest.json` y archivos reales bajo `files/`, y excluye totalmente registros del Doctor B.
  2. En una BD limpia con un Doctor C preexistente, `POST /api/backup/restore` sin JWT previo y con la contraseña correcta del Doctor A restaura 100% los datos y archivos físicos remapeados (con nuevos IDs) bajo `storage/`, actualiza `recent_sessions`, devuelve `{ token, doctor, summary }` funcional y mantiene intactos los datos del Doctor C.
  3. Contraseña incorrecta en `POST /api/backup/restore` devuelve `401` sin crear doctor ni archivos en disco.
  4. Archivo no-ZIP, `manifest.json` manipulado/corrupto o entrada Zip-Slip (`../escape.txt`) devuelven `400` con rollback completo (cero filas parciales en SQLite y cero archivos huérfanos en `storage/`).

