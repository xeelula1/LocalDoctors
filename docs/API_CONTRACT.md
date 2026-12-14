# API_CONTRACT — LocalDoctors (MVP v2)

> **Estado de Auditoría Backend:** `APROBADO`  
> **Audiencia:** `equipo-frontend` (SPA React + TypeScript + Tailwind en `frontend/`)  
> **Fuente verificada:** `src/app.ts`, `src/config.ts`, `src/auth/*`, `src/patients/*`, `src/appointments/*`, `src/notifications/reminders.*`, `src/files/*`, `src/search/search.routes.ts`, `src/middleware/*`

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
  - Endpoints protegidos: `Authorization: Bearer <token>` (JWT `HS256`, expiración por defecto `24h`).
  - Payloads JSON: `Content-Type: application/json` (límite máximo del body JSON: `1mb`).
  - Subida de archivos: `multipart/form-data` usando `FormData` con el campo binario llamado **`file`** (no fijar manualmente el header `Content-Type`; dejar que el navegador genere el `boundary`).
- **Descargas binarias y `.zip` (IMPORTANTE):**
  - Todas las descargas requieren `Authorization: Bearer <token>`. Por ello, **no** usar `<a href="/api/...">` directo ni `window.open()`.
  - Consumir con `fetch('/api/...', { headers: { Authorization: `Bearer ${token}` } })`, validar `res.ok` (si falla, parsear JSON `{ error, code }`), leer `await res.blob()` y disparar la descarga mediante `URL.createObjectURL(blob)` + enlace temporal.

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
| `400` | Validación Zod, ID inválido, JSON malformado, fecha inválida o archivo inválido | `EMPTY_FILE`, `INVALID_FILE_TYPE`, `INVALID_FILE_EXTENSION`, `INVALID_FILE_SIGNATURE`, `INVALID_FILE_DATE`, `INVALID_PATH`, códigos Multer | `{ "error": "Datos del paciente inválidos.", "details": { "full_name": ["..."] } }` |
| `401` | Token ausente/inválido/expirado o credenciales incorrectas en login | — | `{ "error": "Token inválido o expirado." }` |
| `403` | Usuario existente con `role !== 'doctor'` (`patient` o `admin`) | — | `{ "error": "Acceso denegado: solo las cuentas de doctor pueden iniciar sesión." }` |
| `404` | Recurso inexistente, de otro doctor, ruta API inválida o carpeta vacía en ZIP | `NOT_FOUND`, `EMPTY_PATIENT_FOLDER` | `{ "error": "El paciente no tiene archivos en su expediente.", "code": "EMPTY_PATIENT_FOLDER" }` |
| `409` | Email o username ya registrado en `POST /api/auth/register` | — | `{ "error": "El correo electrónico o usuario ya está registrado." }` |
| `413` | Archivo `> 25 MB` (`26_214_400` bytes) o cuerpo JSON `> 1 MB` | `FILE_TOO_LARGE` | `{ "error": "El archivo excede el tamaño máximo permitido de 25 MB.", "code": "FILE_TOO_LARGE" }` |
| `429` | Rate limit excedido (global: `500`/15min; `/auth/login` y `/auth/register`: `20`/15min) | — | `{ "error": "Demasiadas solicitudes. Intenta nuevamente más tarde." }` |
| `500` | Error interno sanitizado (sin stack traces ni secretos) | — | `{ "error": "Error interno del servidor." }` |

---

## 4. Tabla Completa de Endpoints (`26` rutas)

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
| Pacientes | `GET` | `/api/patients/:id` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Pacientes | `PATCH` | `/api/patients/:id` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Pacientes | `DELETE` | `/api/patients/:id` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Consultas | `GET` | `/api/appointments?scope=&patientId=` | Bearer | `200` | `400`, `401`, `403`, `500` |
| Consultas | `POST` | `/api/appointments` | Bearer | `201` | `400`, `401`, `403`, `404`, `500` |
| Consultas | `PATCH` | `/api/appointments/:id` | Bearer | `200` | `400`, `401`, `403`, `404`, `500` |
| Recordatorios | `GET` | `/api/reminders` | Bearer | `200` | `401`, `403`, `500` |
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
  - Límites Zod: `full_name` (2..120), `date_of_birth` (`YYYY-MM-DD`), `gender` (<=40), `blood_type` (<=10), `allergies` (<=500), `email` (<=255, email o `""`), `phone` (<=30), `emergency_contact` (<=120), `emergency_phone` (<=30), `clinical_summary` (<=4000).
  - Response `201`: `{ "patient": PatientListItemDTO }`.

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
  - Validación: `patient_id` entero > 0 (pertenece al doctor, si no `404`), `date_time` ISO datetime válido (`YYYY-MM-DDTHH:mm[:ss[.sss]][Z|±HH:mm]`, **recomendado enviar ISO con `Z` vía `toISOString()`** para consistencia exacta con recordatorios 24h), `duration_minutes` (int `5..480`, default `30`), `reason` (`2..300`), `notes` (`<= 8000` o `null`), `status` (`'scheduled' | 'confirmed'`, default `'scheduled'`).
  - Response `201`: `{ "appointment": AppointmentDTO }`.

- **`PATCH /api/appointments/:id`**
  - Request JSON (todos opcionales; **permite editar `notes` incluso cuando `status === 'completed'`**):
    ```json
    {
      "status": "completed",
      "notes": "Signos estables. Se ajusta dosis a 10 mg cada 24 h."
    }
    ```
  - Validación: `date_time?`, `duration_minutes?` (`5..480`), `status?` (`scheduled|confirmed|in_progress|completed|cancelled`), `reason?` (`2..300`), `notes?` (`<= 8000 | null`).
  - Response `200`: `{ "appointment": AppointmentDTO }`.

### 5.5 Recordatorios Internos 24 h (`/api/reminders`)

```ts
export interface AppointmentReminderDTO {
  appointment_id: number;
  patient_id: number;
  patient_name: string;
  date_time: string;
  reason: string;
  hours_remaining: number; // redondeado a 1 decimal (ej. 3.5)
  message: string;         // ej. "Cita con Carlos Mendoza en 3.5 h (Control)."
}
```

- **`GET /api/reminders`**
  - Devuelve únicamente citas con `status IN ('scheduled', 'confirmed')`, `reminder_dismissed = 0`, paciente activo (`deleted_at IS NULL`) y `now <= date_time <= now + 24h`, ordenadas de la más próxima a la más lejana.
  - Response `200`: `{ "reminders": AppointmentReminderDTO[] }`.

- **`POST /api/reminders/:appointmentId/dismiss`**
  - Marca `reminder_dismissed = 1`.
  - Response `200`: `{ "dismissed": true }`.
  - Error `404`: `{ "error": "Cita no encontrada." }`.

### 5.6 Expedientes Locales y Exportación `.zip` (`/api/patients/:patientId/files`)

**Formatos aceptados (validados por extensión + magic bytes, máximo `25 MB` = `26_214_400` bytes, no vacíos `> 0 bytes`):**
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
    - `file`: archivo binario *(obligatorio; mismas reglas de formato/tamaño <= 25 MB)*.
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
   - Ficha de expediente (`GET /api/patients/:id`) con historial de consultas, lista de archivos mostrando su etiqueta de fecha (`file_date`), subida multipart (`POST /api/patients/:patientId/files`) con refresco inmediato, descarga individual y botón **"Descargar expediente (.zip)"** (`GET /api/patients/:patientId/files/export-zip`, mostrando alerta clara en español si responde `404 EMPTY_PATIENT_FOLDER`).
5. **Archivos y Guías Personales (`GuidesPage.tsx`):**
   - Subida (`title`, `category`, `file_date`, `file`), filtro por categoría (`?category=`), descarga segura vía `fetch` + Bearer y eliminación.
6. **Buscador Global (`Ctrl+K`) y Atajo de Pacientes (`Ctrl+P`):**
   - `Ctrl+K` (y botón en `TopBar.tsx`) abre `GlobalSearchModal.tsx` consumiendo `GET /api/search?q=`. Las rutas devueltas por `actions` (`/patients/new`, `/appointments/new`, `/patients`, `/guides`, `/reminders`) deben resolver correctamente en la SPA.
   - `Ctrl+P` intercepta `preventDefault()` del navegador y abre/enfoca el buscador de pacientes por nombre (`GET /api/patients?q=`).
   - `Ctrl+N` abre alta rápida de paciente.
7. **Recordatorios Internos 24 h (`RemindersPopover.tsx`):**
   - Consultar `GET /api/reminders` al iniciar sesión y cada **60 segundos** mientras la SPA permanezca abierta.
   - Mostrar badge numérico en `TopBar.tsx`, detalle de horas restantes y botón descartar (`POST /api/reminders/:appointmentId/dismiss`). Cero notificaciones nativas del SO ni avisos ajenos a citas en 24 h.
8. **Build de Salida:** Compilar con `vite build` hacia `../dist/public` sin errores TypeScript ni Vite.
