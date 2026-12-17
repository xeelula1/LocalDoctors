# API_CONTRACT — LocalDoctors (MVP v2.1)

> **Estado de Auditoría Backend:** `APROBADO` (v2.0 + v2.1)  
> **Audiencia:** `equipo-frontend` (SPA React + TypeScript + Tailwind en `frontend/`)  
> **Fuente verificada:** `src/app.ts`, `src/config.ts`, `src/auth/*`, `src/patients/*`, `src/appointments/*`, `src/notifications/reminders.*`, `src/files/*`, `src/recipes/*`, `src/backup/*`, `src/search/search.routes.ts`, `src/middleware/*`

---

## 1. Base URL, Proxy de Desarrollo y Build de Salida SPA

| Entorno | Origen Frontend | Base URL API usada por `frontend/` | Destino Backend |
|---|---|---|---|
| **Desarrollo (Vite)** | `http://localhost:5173` / `http://127.0.0.1:5173` | `/api` *(vía proxy Vite)* | `http://127.0.0.1:3001` |
| **Producción (Express / Electron / Crostini)** | `http://127.0.0.1:<port>` *(mismo origen)* | `/api` *(relativa)* | `http://127.0.0.1:<port>` |

- **Regla de cliente HTTP (`frontend/src/api/client.ts`):** Usar siempre rutas relativas `/api/...` (no hardcodear puerto `3001` para mantener compatibilidad con puerto efímero `port: 0` en Electron).
- **Build de salida obligatorio (`frontend/vite.config.ts`):**
  ```ts
  build: {
    outDir: '../dist/public',
    emptyOutDir: true,
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  }
  ```
- **Serving SPA en Express (`src/app.ts`):**
  - `GET /api/*` no registrado -> `404 { "error": "Recurso API no encontrado." }`.
  - Rutas heredadas eliminadas (`/api/health-metrics`, `/api/alerts`, `/api/notifications`) -> `404`.
  - `express.static(dist/public)` + fallback `GET *` (excluyendo `/api` y `/api/*`) -> sirve `dist/public/index.html`.

---

## 2. Autenticación, Headers y CORS

- **CORS (`src/app.ts`):**
  - En `NODE_ENV=development` permite: `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:3000`, `http://127.0.0.1:3000`, `http://localhost:3001`, `http://127.0.0.1:3001` (con `credentials: true`).
  - En producción la SPA se sirve en el mismo origen (`origin: false`, sobrescribible vía `CORS_ORIGINS`).
- **Headers requeridos:**
  - Endpoints protegidos: `Authorization: Bearer <token>` (JWT `HS256`, expiración por defecto `24h`). Excepciones públicas: `/api/health`, `/api/auth/{register,login,recent-sessions*}` y `POST /api/backup/restore`.
  - Payloads JSON: `Content-Type: application/json` (límite máximo del body JSON: `1mb`).
  - Subida de archivos (`multipart/form-data`, sin fijar manualmente `Content-Type` para que el navegador genere `boundary`):
    - Expedientes, guías y plantillas de récipes: campo binario llamado **`file`**.
    - Restauración de copia de seguridad (`POST /api/backup/restore`): campo binario llamado **`backup`** *(también acepta `file` por compatibilidad)* junto al campo de texto **`password`**.
- **Descargas binarias, vistas previas `?inline=1` y `.zip` (IMPORTANTE):**
  - Todas las descargas protegidas requieren `Authorization: Bearer <token>`. Por ello, **no** usar `<a href="/api/...">` directo ni `window.open()`.
  - Consumir con `fetch('/api/...', { headers: { Authorization: `Bearer ${token}` } })`, validar `res.ok` (si falla, parsear JSON `{ error, code }`), leer `await res.blob()` y disparar la descarga (o carga en `<iframe>` oculto para impresión de PDF con `?inline=1`) mediante `URL.createObjectURL(blob)`.

---

## 3. Catálogo de Errores y Rate Limiting

### Estructura Uniforme de Error
```ts
export interface ApiErrorPayload {
  error: string; // Mensaje en español listo para mostrar al usuario
  code?: string; // Presente en errores de archivos/ZIP y Multer
  details?: Record<string, string[] | undefined>; // Errores por campo Zod en 400
}
```

### Códigos HTTP y Códigos de Dominio (`code`)
| HTTP | Significado | `code` posibles | Ejemplo de respuesta |
|---|---|---|---|
| `400` | Validación Zod, ID inválido, JSON malformado, diagnóstico vacío, plantilla/ZIP corrupto o Zip-Slip | `EMPTY_FILE`, `MISSING_FILE`, `MISSING_PASSWORD`, `INVALID_FILE_TYPE`, `INVALID_FILE_EXTENSION`, `INVALID_FILE_SIGNATURE`, `INVALID_FILE_DATE`, `INVALID_PATH`, `INVALID_FORMAT`, `EMPTY_DIAGNOSIS`, `INVALID_TEMPLATE_EXTENSION`, `CORRUPT_TEMPLATE`, `INVALID_MARGINS_JSON`, `INVALID_MARGINS`, `INVALID_ZIP_FILE`, `CORRUPT_ZIP`, `INVALID_ZIP_ENTRY`, `ZIP_SLIP`, `MISSING_MANIFEST`, `INVALID_MANIFEST`, `INVALID_MANIFEST_REFERENCE`, `INVALID_FILE_SIZE`, códigos Multer | `{ "error": "El paciente no tiene diagnóstico ni notas clínicas registradas para descargar.", "code": "EMPTY_DIAGNOSIS" }` |
| `401` | Token ausente/inválido/expirado, credenciales incorrectas en login o contraseña incorrecta en `POST /api/backup/restore` | — | `{ "error": "Contraseña incorrecta para esta copia de seguridad." }` |
| `403` | Usuario existente con `role !== 'doctor'` (`patient` o `admin`) | — | `{ "error": "Acceso denegado: solo las cuentas de doctor pueden iniciar sesión." }` |
| `404` | Recurso inexistente, de otro doctor, ruta API inválida o carpeta vacía en ZIP | `NOT_FOUND`, `EMPTY_PATIENT_FOLDER`, `PATIENT_NOT_FOUND`, `APPOINTMENT_NOT_FOUND`, `TEMPLATE_NOT_FOUND`, `RECIPE_NOT_FOUND`, `DOCTOR_NOT_FOUND`, `FILE_MISSING` | `{ "error": "El paciente no tiene archivos en su expediente.", "code": "EMPTY_PATIENT_FOLDER" }` |
| `409` | Email/username duplicado en `POST /api/auth/register` o email de respaldo asociado a cuenta no-doctor en `POST /api/backup/restore` | — | `{ "error": "El correo electrónico o usuario ya está registrado." }` |
| `413` | Expediente/guía `> 200 MB` (`209_715_200` B), plantilla `> 25 MB` (`26_214_400` B), respaldo ZIP `> 500 MB` (`524_288_000` B), ZIP descomprimido `> 1 GiB` o cuerpo JSON `> 1 MB` | `FILE_TOO_LARGE`, `BACKUP_TOO_LARGE` | `{ "error": "El archivo excede el tamaño máximo permitido de 200 MB.", "code": "FILE_TOO_LARGE" }` |
| `429` | Rate limit excedido (global: `500`/15min; `/api/auth/login`, `/api/auth/register` y `/api/backup/restore`: `20`/15min) | — | `{ "error": "Demasiadas solicitudes. Intenta nuevamente más tarde." }` |
| `500` | Error interno sanitizado (sin stack traces ni secretos) | — | `{ "error": "Error interno del servidor." }` |

---

## 4. Tabla Completa de Endpoints (`37` rutas)

| Módulo | Método | Ruta | Auth | Éxito | Errores |
|---|---|---|---|---|---|
| Sistema | `GET` | `/api/health` | No | `200` | `500` |
| Auth | `POST` | `/api/auth/register` | No | `201` | `400`, `409`, `429`, `500` |
| Auth | `POST` | `/api/auth/login` | No | `200` | `400`, `401`, `403`, `429`, `500` |
| Auth | `GET` | `/api/auth/recent-sessions` | No | `200` | `500` |
| Auth | `DELETE` | `/api/auth/recent-sessions/:doctorId` | No | `200` | `400`, `500` |
| Auth | `GET` | `/api/auth/me` | Bearer | `200` | `401`, `403`, `404`, `500` |
| Pacientes | `GET` | `/api/patients?q=` | Bearer | `200` | `401`, `403`, `500` |
| Pacientes | `POST` | `/api/patients` | Bearer | `201` | `400`, `401`, `403`, `500` |
| Pacientes | `GET` | `/api/patients/:id/diagnosis/download?format=pdf\|txt` | Bearer | `200` (`.pdf`/`.txt`) | `400`, `401`, `403`, `404`, `500` |
| Pacientes | `GET` | `/api/patients/:id` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Pacientes | `PATCH` | `/api/patients/:id` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Pacientes | `DELETE` | `/api/patients/:id` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Consultas | `GET` | `/api/appointments?scope=&patientId=` | Bearer | `200` | `400`, `401`, `403`, `500` |
| Consultas | `POST` | `/api/appointments` | Bearer | `201` | `400`, `401`, `403`, `404`, `500` |
| Consultas | `PATCH` | `/api/appointments/:id` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Recordatorios | `GET` | `/api/reminders?tzOffsetMinutes=` | Bearer | `200` | `400`, `401`, `403`, `500` |
| Recordatorios | `POST` | `/api/reminders/:appointmentId/dismiss` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Expedientes | `GET` | `/api/patients/:patientId/files` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Expedientes | `POST` | `/api/patients/:patientId/files` | Bearer | `201` | `400`, `401`, `403`, `404`, `413`, `500` |
| Expedientes | `GET` | `/api/patients/:patientId/files/export-zip` | Bearer | `200` (`.zip`) | `400`, `401`, `403`, `404`, `500` |
| Expedientes | `GET` | `/api/patients/:patientId/files/:fileId/download` | Bearer | `200` (stream) | `400`, `401`, `403`, `404`, `500` |
| Expedientes | `DELETE` | `/api/patients/:patientId/files/:fileId` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Guías | `GET` | `/api/guides?category=` | Bearer | `200` | `401`, `403`, `500` |
| Guías | `POST` | `/api/guides` | Bearer | `201` | `400`, `401`, `403`, `413`, `500` |
| Guías | `GET` | `/api/guides/:guideId/download` | Bearer | `200` (stream) | `400`, `401`, `403`, `404`, `500` |
| Guías | `DELETE` | `/api/guides/:guideId` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Buscador | `GET` | `/api/search?q=` | Bearer | `200` | `401`, `403`, `500` |
| Plantillas Récipe | `GET` | `/api/recipe-templates` | Bearer | `200` | `401`, `403`, `500` |
| Plantillas Récipe | `POST` | `/api/recipe-templates` | Bearer | `201` | `400`, `401`, `403`, `413`, `500` |
| Plantillas Récipe | `PATCH` | `/api/recipe-templates/:id` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Plantillas Récipe | `GET` | `/api/recipe-templates/:id/file?inline=1` | Bearer | `200` (stream) | `400`, `401`, `403`, `404`, `500` |
| Plantillas Récipe | `DELETE` | `/api/recipe-templates/:id` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Récipes Paciente | `GET` | `/api/patients/:patientId/recipes` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Récipes Paciente | `POST` | `/api/patients/:patientId/recipes` | Bearer | `201` | `400`, `401`, `403`, `404`, `500` |
| Récipes Paciente | `GET` | `/api/patients/:patientId/recipes/:recipeId/download?inline=1` | Bearer | `200` (stream) | `400`, `401`, `403`, `404`, `500` |
| Backup | `GET` | `/api/backup/export` | Bearer | `200` (`.zip`) | `401`, `403`, `404`, `500` |
| Backup | `POST` | `/api/backup/restore` | No *(público)* | `200` | `400`, `401`, `409`, `413`, `429`, `500` |

---

## 5. Contratos Request / Response Exactos por Módulo

### 5.1 Salud del Sistema
- **`GET /api/health`**
  - Response `200`:
    ```json
    { "status": "ok", "app": "LocalDoctors", "mode": "local" }
    ```

### 5.2 Autenticación de Doctores y 3 Sesiones Recientes (`/api/auth`)

**Tipos DTO:**
```ts
export interface DoctorPublicDTO {
  id: number;
  first_name: string;
  last_name: string;
  name: string;
  role_title: string;
  email: string;
  username: string;
  created_at: string;
}

export interface RecentSessionDTO {
  doctor_id: number;
  identifier: string;   // username del doctor para autocompletar login
  display_name: string; // Nombre completo
  role_title: string;
  last_login_at: string;
}

export interface AuthResponseDTO {
  token: string;
  doctor: DoctorPublicDTO;
}
```

- **`POST /api/auth/register`** — Registro con los **6 campos obligatorios**:
  - Request JSON:
    ```json
    {
      "first_name": "Elena",
      "last_name": "Vargas",
      "role_title": "Medicina Interna",
      "email": "elena.vargas@localdoctors.local",
      "username": "dra.vargas",
      "password": "PasswordSegura123!"
    }
    ```
  - Validación: `first_name` (2..80), `last_name` (2..80), `role_title` (2..80), `email` (formato email, normalizado a lowercase), `username` (3..40, `/^[a-zA-Z0-9._-]+$/`), `password` (8..128).
  - Response `201`: `AuthResponseDTO`.
  - Errores: `400` (Zod `details`), `409` (`"El correo electrónico o usuario ya está registrado."`), `429`.

- **`POST /api/auth/login`** — Inicio de sesión por usuario o correo (case-insensitive):
  - Request JSON:
    ```json
    {
      "identifier": "dra.vargas",
      "password": "PasswordSegura123!"
    }
    ```
  - Response `200`: `AuthResponseDTO`.
  - Errores: `400` (campos vacíos), `401` (`"Credenciales inválidas."`), `403` (`"Acceso denegado: solo las cuentas de doctor pueden iniciar sesión."`), `429`.

- **`GET /api/auth/recent-sessions`** (Sin token; devuelve hasta **3** sesiones más recientes):
  - Response `200`:
    ```json
    {
      "sessions": [
        {
          "doctor_id": 1,
          "identifier": "dra.vargas",
          "display_name": "Elena Vargas",
          "role_title": "Medicina Interna",
          "last_login_at": "2026-12-14T00:25:00.000Z"
        }
      ]
    }
    ```

- **`DELETE /api/auth/recent-sessions/:doctorId`**
  - Response `200`: `{ "deleted": true }` (o `false` si no existía).
  - Error `400`: `doctorId` no entero positivo.

- **`GET /api/auth/me`** *(Bearer requerido)*
  - Response `200`: `{ "doctor": DoctorPublicDTO }`.

### 5.3 Pacientes y Expedientes (`/api/patients`)

> **Nota crítica de formularios:** `date_of_birth` exige formato calendario `YYYY-MM-DD`. Si el campo `<input type="date">` queda vacío en la UI, **enviar `null` o omitir la propiedad** (no enviar `""`, ya que la validación Zod devolvería `400`). Para `email`, se acepta email válido, `""` o `null`.

**Tipos DTO:**
```ts
export interface PatientListItemDTO {
  id: number;
  full_name: string;
  date_of_birth: string | null;
  gender: string | null;
  blood_type: string | null;
  allergies: string | null;
  email: string | null;
  phone: string | null;
  emergency_contact: string | null;
  emergency_phone: string | null;
  clinical_summary: string | null;
  created_at: string;
  last_appointment_at: string | null;
  last_appointment_reason: string | null;
  next_appointment_at: string | null;
  appointments_count: number;
  files_count: number;
}

export interface PatientDetailAppointmentDTO {
  id: number;
  patient_id: number;
  doctor_id: number;
  date_time: string;
  duration_minutes: number;
  status: 'scheduled' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
  reason: string;
  notes: string | null;
  reminder_dismissed: boolean; // NOTA: booleano en GET /api/patients/:id
  created_at: string;
  updated_at: string | null;
}

export interface PatientDetailFileDTO {
  id: number;
  patient_id: number;
  doctor_id: number; // Presente en GET /api/patients/:id
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string;
  created_at: string;
}

export interface PatientDetailDTO {
  patient: PatientListItemDTO;
  appointments: PatientDetailAppointmentDTO[];
  files: PatientDetailFileDTO[];
}
```

- **`GET /api/patients?q=<texto>`**
  - Filtro opcional `q` por `full_name` (case-insensitive).
  - Response `200`: `{ "patients": PatientListItemDTO[] }`.

- **`POST /api/patients`**
  - Request JSON (`full_name` obligatorio `2..120`; todos los demás opcionales/nullable):
    ```json
    {
      "full_name": "Carlos Mendoza Ríos",
      "date_of_birth": "1985-04-12",
      "gender": "Masculino",
      "blood_type": "O+",
      "allergies": "Penicilina",
      "email": "carlos.mendoza@ejemplo.local",
      "phone": "555-123-4567",
      "emergency_contact": "Ana Mendoza",
      "emergency_phone": "555-765-4321",
      "clinical_summary": "Control hipertensión arterial"
    }
    ```
  - Límites Zod: `full_name` (2..120), `date_of_birth` (`YYYY-MM-DD`), `gender` (<=40), `blood_type` (<=10), `allergies` (<=500), `email` (<=255, email o `""`), `phone` (<=30), `emergency_contact` (<=120), `emergency_phone` (<=30), `clinical_summary` (**<=10000**).
  - Response `201`: `{ "patient": PatientListItemDTO }`.

- **`GET /api/patients/:id/diagnosis/download?format=pdf|txt`** *(default `format=pdf`)*
  - Descarga el diagnóstico (`clinical_summary`) y las notas clínicas cronológicas no vacías de las consultas del paciente en PDF multipágina o texto plano UTF-8.
  - Query params: `format` opcional (`"pdf"` | `"txt"`).
  - Response `200`: binario con `Content-Type: application/pdf` o `text/plain; charset=utf-8`, `Content-Disposition: attachment; filename="diagnostico-<slug>-<id>.<pdf|txt>"`, `X-Content-Type-Options: nosniff`.
  - Errores:
    - `400`: `INVALID_FORMAT` (`"Formato de descarga inválido. Use \"pdf\" o \"txt\"."`), `EMPTY_DIAGNOSIS` (`"El paciente no tiene diagnóstico ni notas clínicas registradas para descargar."`) o `:id` inválido.
    - `404`: `"Paciente no encontrado."` (si no existe, está eliminado o pertenece a otro doctor).

- **`GET /api/patients/:id`**
  - Response `200`: `PatientDetailDTO` (`{ patient, appointments, files }`).
  - Errores: `400` (ID inválido), `404` (`"Paciente no encontrado."`).

- **`PATCH /api/patients/:id`**
  - Request JSON: cualquier subconjunto parcial de campos de `POST /api/patients`.
  - Response `200`: `{ "patient": PatientListItemDTO }`.

- **`DELETE /api/patients/:id`** *(soft-delete)*
  - Response `200`: `{ "deleted": true }`.

### 5.4 Consultas y Notas Editables (`/api/appointments`)

**Tipo DTO:**
```ts
export type AppointmentStatus =
  | 'scheduled'
  | 'confirmed'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface AppointmentDTO {
  id: number;
  patient_id: number;
  patient_name: string;
  patient_blood_type: string | null;
  patient_allergies: string | null;
  doctor_id: number;
  date_time: string;
  duration_minutes: number;
  status: AppointmentStatus;
  reason: string;
  notes: string | null;
  reminder_dismissed: number; // 0 | 1 en /api/appointments
  created_at: string;
  updated_at: string | null;
}
```

- **`GET /api/appointments?scope=<pending|history|all>&patientId=<id>`**
  - `scope=pending`: filtra `status IN ('scheduled', 'confirmed', 'in_progress')`, ordenado ascendente (`date_time ASC`).
  - `scope=history`: filtra `status IN ('completed', 'cancelled')`, ordenado descendente (`date_time DESC`).
  - `scope=all` (default): todas las citas de pacientes activos del doctor, ordenado descendente.
  - `patientId` (opcional): entero positivo.
  - Response `200`: `{ "appointments": AppointmentDTO[] }`.

- **`POST /api/appointments`**
  - Request JSON:
    ```json
    {
      "patient_id": 1,
      "date_time": "2026-12-14T15:30:00.000Z",
      "duration_minutes": 30,
      "reason": "Revisión de laboratorios",
      "notes": "Traer biometría hemática en ayunas.",
      "status": "scheduled"
    }
    ```
  - Validación: `patient_id` entero > 0 (pertenece al doctor, si no `404`), `date_time` ISO datetime válido (`YYYY-MM-DDTHH:mm[:ss[.sss]][Z|±HH:mm]`, **recomendado enviar ISO con `Z` vía `toISOString()`** para consistencia exacta con recordatorios), `duration_minutes` (int `5..480`, default `30`), `reason` (`2..300`), `notes` (**`<= 10000`** o `null`), `status` (`'scheduled' | 'confirmed'`, default `'scheduled'`).
  - Response `201`: `{ "appointment": AppointmentDTO }`.

- **`PATCH /api/appointments/:id`**
  - Request JSON (todos opcionales; **permite editar `notes` incluso cuando `status === 'completed'`**):
    ```json
    {
      "status": "completed",
      "notes": "Signos estables. Se ajusta dosis a 10 mg cada 24 h."
    }
    ```
  - Validación: `date_time?`, `duration_minutes?` (`5..480`), `status?` (`scheduled|confirmed|in_progress|completed|cancelled`), `reason?` (`2..300`), `notes?` (**`<= 10000 | null`**).
  - Response `200`: `{ "appointment": AppointmentDTO }`.

### 5.5 Recordatorios Calendario Hoy / Mañana (`/api/reminders`)

```ts
export interface AppointmentReminderDTO {
  appointment_id: number;
  patient_id: number;
  patient_name: string;
  date_time: string;
  reason: string;
  hours_remaining: number; // redondeado a 1 decimal (ej. 3.5)
  day_label: 'Hoy' | 'Mañana';
  message: string;         // ej. "[Hoy] Cita con Carlos Mendoza en 3.5 h (Control)."
}
```

- **`GET /api/reminders?tzOffsetMinutes=<int>`**
  - Query param opcional `tzOffsetMinutes`: entero en rango `-840..840` usando la convención de JavaScript `new Date().getTimezoneOffset()` (`UTC - local` en minutos; ej. UTC-5 = `300`). Si se omite, usa el offset del servidor.
  - Devuelve únicamente citas con `status IN ('scheduled', 'confirmed')`, `reminder_dismissed = 0`, paciente activo (`deleted_at IS NULL`) dentro de la ventana `[now, max(now + 24h, 23:59:59.999 local de mañana)]`, ordenadas de la más próxima a la más lejana, con `day_label: 'Hoy'` si cae antes o a las `23:59:59.999` de hoy local y `'Mañana'` en el resto de la ventana.
  - Response `200`: `{ "reminders": AppointmentReminderDTO[] }`.
  - Error `400`: `{ "error": "El parámetro tzOffsetMinutes no es válido." }`.

- **`POST /api/reminders/:appointmentId/dismiss`**
  - Marca `reminder_dismissed = 1`.
  - Response `200`: `{ "dismissed": true }`.
  - Error `404`: `{ "error": "Cita no encontrada." }`.

### 5.6 Expedientes Locales y Exportación `.zip` (`/api/patients/:patientId/files`)

**Formatos aceptados (validados en disco leyendo únicamente los primeros 16 bytes, máximo `200 MB` = `209_715_200` bytes, no vacíos `> 0 bytes`):**
- Documentos: `.pdf`, `.doc`, `.xls`, `.ppt`, `.docx`, `.xlsx`, `.pptx`, `.odt`, `.ods`, `.txt`, `.csv`
- Imágenes: `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.bmp`
- Colisiones de nombre en disco: el backend renombra automáticamente agregando fecha/hora y sufijo (`<base>_<YYYYMMDD_HHmmss>_<n><ext>`) sin sobrescribir.

```ts
export interface PatientFileDTO {
  id: number;
  patient_id: number;
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string; // YYYY-MM-DD (default: fecha actual UTC)
  created_at: string;
}
```

- **`GET /api/patients/:patientId/files`**
  - Response `200`: `{ "files": PatientFileDTO[] }` (ordenado `file_date DESC, id DESC`).

- **`POST /api/patients/:patientId/files`** (`multipart/form-data`)
  - Campos `FormData`:
    - `file`: archivo binario *(obligatorio)*.
    - `file_date`: string `YYYY-MM-DD` *(opcional; si se omite o va vacío usa fecha actual)*.
  - Response `201`: `{ "file": PatientFileDTO }`.
  - Errores: `400` (`EMPTY_FILE`, `INVALID_FILE_EXTENSION`, `INVALID_FILE_SIGNATURE`, `INVALID_FILE_TYPE`, `INVALID_FILE_DATE`), `404`, `413` (`FILE_TOO_LARGE`).

- **`GET /api/patients/:patientId/files/export-zip`**
  - Response `200`: stream binario con `Content-Type: application/zip`, `Content-Disposition: attachment; filename="expediente-paciente-<patientId>.zip"`, `X-Content-Type-Options: nosniff`.
  - Error `404` si el paciente no tiene archivos válidos en disco:
    ```json
    {
      "error": "El paciente no tiene archivos en su expediente.",
      "code": "EMPTY_PATIENT_FOLDER"
    }
    ```

- **`GET /api/patients/:patientId/files/:fileId/download`**
  - Response `200`: stream binario del archivo con `Content-Type` real, `Content-Disposition: attachment; filename="..."; filename*=UTF-8''...`, `X-Content-Type-Options: nosniff`.

- **`DELETE /api/patients/:patientId/files/:fileId`**
  - Elimina registro en SQLite y archivo en disco.
  - Response `200`: `{ "deleted": true }`.

### 5.7 Guías Clínicas Personales (`/api/guides`)

```ts
export interface DoctorGuideDTO {
  id: number;
  title: string;
  category: string; // default "General"
  original_name: string;
  stored_name: string;
  relative_path: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  file_date: string; // YYYY-MM-DD
  created_at: string;
}
```

- **`GET /api/guides?category=<texto>`**
  - Filtro opcional exacto case-insensitive por `category`.
  - Response `200`: `{ "guides": DoctorGuideDTO[] }`.

- **`POST /api/guides`** (`multipart/form-data`)
  - Campos `FormData`:
    - `file`: archivo binario *(obligatorio; mismas reglas de formato/tamaño <= 200 MB)*.
    - `title`: string *(opcional, max 200; default: nombre base del archivo)*.
    - `category`: string *(opcional, max 80; default: `"General"`)*.
    - `file_date`: string `YYYY-MM-DD` *(opcional; default: fecha actual)*.
  - Response `201`: `{ "guide": DoctorGuideDTO }`.

- **`GET /api/guides/:guideId/download`**
  - Response `200`: stream binario (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`).

- **`DELETE /api/guides/:guideId`**
  - Response `200`: `{ "deleted": true }`.

### 5.8 Buscador Global (`/api/search`)

```ts
export interface SearchActionItem {
  id: string;
  label: string;
  description: string;
  route: string;
  keywords: string[];
}

export interface SearchResponseDTO {
  patients: Array<{
    id: number;
    full_name: string;
    email: string | null;
    phone: string | null;
    blood_type: string | null;
    allergies: string | null;
  }>;
  appointments: Array<{
    id: number;
    patient_id: number;
    patient_name: string;
    date_time: string;
    status: string;
    reason: string;
    notes: string | null;
  }>;
  files: Array<{
    id: number;
    patient_id: number;
    patient_name: string;
    original_name: string;
    stored_name: string;
    relative_path: string;
    extension: string;
    file_date: string;
  }>;
  guides: Array<{
    id: number;
    title: string;
    category: string;
    original_name: string;
    stored_name: string;
    relative_path: string;
    extension: string;
    file_date: string;
  }>;
  actions: SearchActionItem[];
}
```

- **`GET /api/search?q=<texto>`**
  - Sin `q` (o `q` vacío): retorna arrays vacíos en `patients`, `appointments`, `files`, `guides` y las **5 acciones rápidas** en `actions`:
    1. `new-patient` -> `route: "/patients/new"` (`"Nuevo paciente"`)
    2. `new-appointment` -> `route: "/appointments/new"` (`"Nueva consulta"`)
    3. `upload-patient-file` -> `route: "/patients"` (`"Subir archivo de paciente"`)
    4. `upload-guide` -> `route: "/guides"` (`"Subir guía clínica personal"`)
    5. `view-reminders` -> `route: "/reminders"` (`"Recordatorios próximos (24h)"`)
  - Con `q`: busca (hasta 20 por categoría, aislado al doctor autenticado) en nombre/correo/teléfono/alergias/resumen de pacientes, motivo/notas/estado/paciente de citas, nombre/extensión de expedientes, título/categoría/archivo de guías y `actions`.

### 5.9 Plantillas de Récipes y Récipes por Paciente (`/api/recipe-templates`, `/api/patients/:patientId/recipes`)

**Tipos DTO:**
```ts
export interface RecipeMargins {
  top: number;      // 20..500 (default: 120)
  right: number;    // 15..250 (default: 48)
  bottom: number;   // 20..400 (default: 72)
  left: number;     // 15..250 (default: 48)
  fontSize: number; // 8..20   (default: 11)
}

export interface RecipeTemplateDTO {
  id: number;
  doctor_id: number;
  name: string;
  file_type: 'pdf' | 'docx';
  original_name: string;
  relative_path: string;
  margins: RecipeMargins;
  is_active: boolean;
  created_at: string;
}

export interface PatientRecipeDTO {
  id: number;
  doctor_id: number;
  patient_id: number;
  appointment_id: number | null;
  template_id: number | null;
  patient_name: string;
  recipe_text: string;
  file_type: 'pdf' | 'docx';
  original_name: string;
  relative_path: string;
  created_at: string;
}
```

#### Plantillas de Récipes (`/api/recipe-templates`)

- **`GET /api/recipe-templates`**
  - Lista todas las plantillas del doctor autenticado (activas primero, orden descendente por `id`).
  - Response `200`: `{ "templates": RecipeTemplateDTO[] }`.

- **`POST /api/recipe-templates`** (`multipart/form-data`)
  - **Formatos permitidos:** `.pdf` o `.docx` válidos e íntegros (no vacíos, `<= 25 MB` = `26_214_400` bytes).
  - **Campos `FormData`:**
    - `file`: archivo `.pdf` o `.docx` *(obligatorio)*.
    - `name`: string *(opcional, max 120; default: nombre base del archivo o `"Plantilla de récipe"`)*.
    - `margins`: JSON string con objeto parcial o completo de `RecipeMargins` *(opcional; cualquier campo faltante toma el default `{ top: 120, right: 48, bottom: 72, left: 48, fontSize: 11 }`)*.
    - `activate` (o `is_active`): `"true" | "1" | "false" | "0"` *(opcional, default `true`; si es `true` desactiva las demás plantillas del doctor)*.
  - Response `201`: `{ "template": RecipeTemplateDTO }`.
  - Errores:
    - `400`: falta `file`, `EMPTY_FILE`, `INVALID_FILE_TYPE`, `INVALID_FILE_EXTENSION`, `INVALID_FILE_SIGNATURE`, `INVALID_TEMPLATE_EXTENSION`, `CORRUPT_TEMPLATE`, `INVALID_MARGINS_JSON`, `INVALID_MARGINS`, códigos Multer.
    - `413`: `FILE_TOO_LARGE` (`> 25 MB`).

- **`PATCH /api/recipe-templates/:id`**
  - Request JSON (al menos un campo obligatorio):
    ```json
    {
      "name": "Membrete Consultorio Central",
      "is_active": true,
      "margins": {
        "top": 130,
        "right": 48,
        "bottom": 72,
        "left": 48,
        "fontSize": 11
      }
    }
    ```
  - **Nota `margins`:** Si se envía `margins`, enviar los 5 campos completos (los campos omitidos dentro de `margins` aplican los defaults de `RecipeMargins`). Si `is_active: true`, desactiva automáticamente las demás plantillas del doctor.
  - Response `200`: `{ "template": RecipeTemplateDTO }`.
  - Errores: `400` (ID inválido o validación Zod), `404` (`TEMPLATE_NOT_FOUND`).

- **`GET /api/recipe-templates/:id/file?inline=1`**
  - Descarga o previsualiza el archivo original de la plantilla.
  - Query param: `inline` (`"1"` o `"true"` -> `Content-Disposition: inline` únicamente cuando `file_type === 'pdf'`; en `.docx` o sin `inline` usa `attachment`).
  - Response `200`: stream binario (`application/pdf` o `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `X-Content-Type-Options: nosniff`).
  - Errores: `400`, `404` (`TEMPLATE_NOT_FOUND`, `FILE_MISSING`).

- **`DELETE /api/recipe-templates/:id`**
  - Elimina la plantilla en SQLite y su archivo físico en disco (los récipes previamente emitidos conservan `template_id = null` y su propio archivo intacto).
  - Response `200`: `{ "deleted": true }`.
  - Errores: `400`, `404` (`TEMPLATE_NOT_FOUND`).

#### Récipes por Paciente (`/api/patients/:patientId/recipes`)

- **`GET /api/patients/:patientId/recipes`**
  - Lista el historial de récipes emitidos para el paciente activo del doctor (orden `created_at DESC, id DESC`).
  - Response `200`: `{ "recipes": PatientRecipeDTO[] }`.
  - Errores: `400`, `404` (`PATIENT_NOT_FOUND`).

- **`POST /api/patients/:patientId/recipes`**
  - Emite y guarda un nuevo récipe `.pdf` o `.docx` usando la plantilla indicada/activa, o un `.pdf` limpio estándar si no existe plantilla activa (o si `template_id: null`).
  - Request JSON:
    ```json
    {
      "appointment_id": 12,
      "template_id": 3,
      "recipe_text": "Amoxicilina 500 mg cada 8 horas por 7 días.\nParacetamol 500 mg si hay fiebre.",
      "issue_date": "2026-12-16"
    }
    ```
  - Validación:
    - `recipe_text`: string obligatorio (trim, `1..10_000` caracteres).
    - `appointment_id`: entero `> 0` o `null` *(opcional; debe pertenecer a `(doctorId, patientId)`, si no `404 APPOINTMENT_NOT_FOUND`)*.
    - `template_id`: entero `> 0` o `null` *(opcional; si se omite usa la plantilla activa del doctor o fallback PDF estándar; si se envía `null` fuerza el PDF limpio estándar; si se envía un ID inexistente o de otro doctor devuelve `404 TEMPLATE_NOT_FOUND`)*.
    - `issue_date`: fecha calendario `YYYY-MM-DD` *(opcional; default: fecha actual UTC `YYYY-MM-DD`)*.
  - Comportamiento en plantillas `.docx`: reemplaza marcadores `{{PACIENTE}}`, `{{FECHA}}`, `{{RECETA}}`, `{{DOCTOR}}` preservando estilos/encabezados/imágenes, o inserta párrafos antes de `<w:sectPr>` si la plantilla no tiene marcadores.
  - Response `201`: `{ "recipe": PatientRecipeDTO }`.
  - Errores: `400` (validación Zod o ID inválido), `404` (`PATIENT_NOT_FOUND`, `APPOINTMENT_NOT_FOUND`, `TEMPLATE_NOT_FOUND`, `DOCTOR_NOT_FOUND`, `FILE_MISSING`).

- **`GET /api/patients/:patientId/recipes/:recipeId/download?inline=1`**
  - Descarga o previsualiza para impresión el récipe emitido.
  - Query param: `inline` (`"1"` o `"true"` -> `Content-Disposition: inline` si `file_type === 'pdf'`; `attachment` en `.docx` o sin `inline`).
  - Response `200`: stream binario (`application/pdf` o `.docx`, `X-Content-Type-Options: nosniff`).
  - Errores: `400`, `404` (`PATIENT_NOT_FOUND`, `RECIPE_NOT_FOUND`, `FILE_MISSING`).

### 5.10 Copia de Seguridad Portátil y Restauración (`/api/backup`)

**Tipos DTO:**
```ts
export interface RestoreBackupSummary {
  patients_restored: number;
  appointments_restored: number;
  recipe_templates_restored: number;
  patient_recipes_restored: number;
  patient_files_restored: number;
  doctor_guides_restored: number;
}

export interface RestoreBackupResponseDTO {
  token: string;
  doctor: DoctorPublicDTO;
  summary: RestoreBackupSummary;
}
```

- **`GET /api/backup/export`** *(Bearer requerido)*
  - Genera y transmite en streaming un `.zip` portátil exclusivo del doctor autenticado (`manifest.json` con `format: "localdoctors-backup"`, `version: "2.1"` + archivos bajo `files/<relative_path>`). Nunca expone datos de otros doctores ni `.jwt_secret`.
  - Response `200`:
    - `Content-Type: application/zip`
    - `Content-Disposition: attachment; filename="localdoctors-backup-<username>-<YYYY-MM-DD>.zip"`
    - `X-Content-Type-Options: nosniff`
  - Errores: `401`, `403`, `404`, `500`.

- **`POST /api/backup/restore`** *(Sin JWT previo; también ejecutable desde sesión activa; protegido por `authRateLimiter` `20`/15min)*
  - Restaura transaccionalmente (`BEGIN IMMEDIATE ... COMMIT`, con rollback completo en SQLite y limpieza de archivos escritos ante cualquier fallo) la cuenta del doctor y sus datos/archivos sin borrar ni alterar otros doctores locales.
  - `multipart/form-data` (`FormData`):
    - `backup`: archivo `.zip` exportado por `/api/backup/export` *(obligatorio, max `500 MB` = `524_288_000` bytes; el backend también acepta el campo `file` por compatibilidad)*.
    - `password`: contraseña en texto plano del doctor dueño del respaldo *(obligatoria)*.
  - Response `200`:
    ```json
    {
      "token": "<jwt_hs256>",
      "doctor": {
        "id": 2,
        "first_name": "Elena",
        "last_name": "Vargas",
        "name": "Elena Vargas",
        "role_title": "Medicina Interna",
        "email": "elena.vargas@localdoctors.local",
        "username": "dra.vargas",
        "created_at": "2026-12-14T00:25:00.000Z"
      },
      "summary": {
        "patients_restored": 5,
        "appointments_restored": 8,
        "recipe_templates_restored": 1,
        "patient_recipes_restored": 3,
        "patient_files_restored": 12,
        "doctor_guides_restored": 2
      }
    }
    ```
  - Errores:
    - `400`: `MISSING_FILE`, `MISSING_PASSWORD`, `EMPTY_FILE`, `INVALID_ZIP_FILE`, `CORRUPT_ZIP`, `INVALID_ZIP_ENTRY`, `ZIP_SLIP`, `MISSING_MANIFEST`, `INVALID_MANIFEST`, `INVALID_MANIFEST_REFERENCE`, `INVALID_FILE_SIZE`, `INVALID_PATH`, o errores Multer.
    - `401`: `{ "error": "Contraseña incorrecta para esta copia de seguridad." }` o `{ "error": "La contraseña no coincide con la cuenta local existente." }`.
    - `409`: `{ "error": "El correo del respaldo pertenece a una cuenta local que no es de doctor." }`.
    - `413`: `FILE_TOO_LARGE` (`> 500 MB`) o `BACKUP_TOO_LARGE` (`> 1 GiB` descomprimido).
    - `429`: Rate limit excedido.

---

## 6. Requerimientos Funcionales Obligatorios de la SPA (`equipo-frontend`)

1. **Idioma y Limpieza Clínica:** Interfaz **100% en español** (etiquetas, botones, estados, fechas `es-ES`/`es-MX`, mensajes de error). **Cero** gráficas o referencias a métricas de salud heredadas (pasos, calorías, alertas de salud).
2. **Login / Registro 6 campos + 3 Sesiones Recientes (`AuthPage.tsx`):**
   - Pestaña de Login (`identifier` + `password`) y Registro (`first_name`, `last_name`, `role_title`, `email`, `username`, `password`).
   - Mostrar hasta 3 tarjetas de `GET /api/auth/recent-sessions`; al seleccionar una, autocompletar `identifier` y enfocar el input de contraseña (**siempre exigir contraseña**). Permitir quitar tarjeta vía `DELETE /api/auth/recent-sessions/:doctorId`.
   - Mostrar claramente rechazo `403` si intentan entrar cuentas no-doctor.
3. **Consultas Pendientes y Panel de Notas Editables (`AppointmentsPage.tsx`):**
   - Vistas/filtros `Pendientes` (`scope=pending`), `Historial` (`scope=history`) y `Todas` (`scope=all`).
   - Creación de cita (`POST /api/appointments`) con fecha/hora, duración, paciente, motivo y notas iniciales.
   - Panel de notas clínicas editable antes, durante y **después de marcar la cita como `completed`** (`PATCH /api/appointments/:id`).
4. **Pacientes y Expedientes (`PatientsPage.tsx`, `PatientDetailPage.tsx`):**
   - Alta y edición directa de pacientes (`POST`/`PATCH`/`DELETE /api/patients`) sin cuentas de usuario ni contraseñas para pacientes.
   - Listado con filtro en vivo (`?q=`), última consulta (`last_appointment_at`, `last_appointment_reason`), próxima cita y conteos.
   - Ficha de expediente (`GET /api/patients/:id`) con historial de consultas, **resumen clínico/diagnóstico hasta 10,000 caracteres**, botones para descargar diagnóstico en `.pdf` o `.txt` (`GET /api/patients/:id/diagnosis/download?format=pdf|txt`), lista de archivos (`<= 200 MB`) mostrando su etiqueta de fecha (`file_date`), subida multipart (`POST /api/patients/:patientId/files`) con refresco inmediato, descarga individual y botón **"Descargar expediente (.zip)"** (`GET /api/patients/:patientId/files/export-zip`, mostrando alerta clara en español si responde `404 EMPTY_PATIENT_FOLDER`).
5. **Archivos y Guías Personales (`GuidesPage.tsx`):**
   - Subida (`title`, `category`, `file_date`, `file` hasta **200 MB**), filtro por categoría (`?category=`), descarga segura vía `fetch` + Bearer y eliminación.
6. **Buscador Global (`Ctrl+K`) y Atajo de Pacientes (`Ctrl+P`):**
   - `Ctrl+K` (y botón en `TopBar.tsx`) abre `GlobalSearchModal.tsx` consumiendo `GET /api/search?q=`. Las rutas devueltas por `actions` (`/patients/new`, `/appointments/new`, `/patients`, `/guides`, `/reminders`) deben resolver correctamente en la SPA.
   - `Ctrl+P` intercepta `preventDefault()` del navegador y abre/enfoca el buscador de pacientes por nombre (`GET /api/patients?q=`).
   - `Ctrl+N` abre alta rápida de paciente.
7. **Recordatorios Calendario Hoy / Mañana (`RemindersPopover.tsx`, `App.tsx`):**
   - Consultar `GET /api/reminders?tzOffsetMinutes=${new Date().getTimezoneOffset()}` al iniciar sesión, cada **60 segundos**, y **de forma inmediata tras crear o editar una cita**.
   - Mostrar badge numérico en `TopBar.tsx`, etiqueta `day_label` (`Hoy` / `Mañana`), horas restantes y botón descartar (`POST /api/reminders/:appointmentId/dismiss`).
   - Mostrar banner/toast de alerta visual únicamente cuando `reminders.length > 0` (si `reminders.length === 0`, cero alertas). Cero notificaciones nativas del SO.
8. **Plantillas de Récipes y Emisión/Impresión (`RecipeTemplateModal.tsx`, `EmitRecipeModal.tsx`):**
   - Gestión de plantillas `.pdf`/`.docx` (`GET/POST/PATCH/DELETE /api/recipe-templates*`) incluyendo ajuste visual de márgenes (`top`, `right`, `bottom`, `left`, `fontSize`) y vista previa (`?inline=1`).
   - Al transicionar una cita a `status === 'completed'` (desde un estado distinto), abrir automáticamente `EmitRecipeModal` precargado (cancelar nunca revierte `completed`).
   - Permitir emitir con plantilla activa o formato limpio estándar (`POST /api/patients/:patientId/recipes`), ver historial (`GET /api/patients/:patientId/recipes`), imprimir PDF vía Blob URL `?inline=1` en `<iframe>` oculto o descargar `.pdf`/`.docx` (`?inline=1` / descarga).
9. **Copia de Seguridad Portátil y Restauración (`RestoreBackupModal.tsx`, `AuthPage.tsx`, `Sidebar.tsx`, `App.tsx`):**
   - Desde sesión activa: botón **"Exportar copia (.zip)"** (`GET /api/backup/export`) y **"Carga tu copia de seguridad"**.
   - Desde pantalla de login (`AuthPage.tsx`, sin sesión previa): botón **"Carga tu copia de seguridad"** consumiendo `POST /api/backup/restore` (`FormData` con `backup` + `password`). Al recibir `200`, guardar `token`, actualizar estado de `doctor`, mostrar `summary` y entrar directo a la sesión.
10. **Build de Salida:** Compilar con `vite build` hacia `../dist/public` sin errores TypeScript ni Vite.
