# LocalDoctors

Aplicación **100% local** diseñada exclusivamente para doctores, enfocada en la gestión privada y confiable de **pacientes, citas médicas, notas clínicas, expedientes locales y guías personales**, completamente en **español** y lista para escritorio en **Windows** (instalador `.exe` con bandeja del sistema) y **ChromeOS** (paquete portable para Crostini).

---

## Resumen de la Aplicación

- **Autenticación exclusiva para doctores:**
  - Inicio de sesión mediante **nombre de usuario o correo electrónico** + contraseña (`bcryptjs` + JWT `HS256`).
  - Ventana de registro de doctores con 6 campos obligatorios (`Nombre`, `Apellido`, `Cargo`, `Correo electrónico`, `Nombre de usuario`, `Contraseña`).
  - Acceso rápido con las **3 sesiones más recientes** (pre-rellena usuario/correo, exige contraseña siempre y garantiza aislamiento estricto entre doctores).
  - Cuentas no-doctor bloqueadas (`403 Forbidden`).
- **Vistas principales (100% en español):**
  - **Pacientes y Expedientes (Dashboard):** Alta y edición directa de fichas sin login de paciente, historial de consultas, última consulta y expedientes cargados.
  - **Consultas Pendientes:** Listado de citas con fechas, estados y **panel de notas del doctor** editable tanto al crear la cita como después de completarla.
  - **Archivos y Guías Personales:** Biblioteca local por categorías para documentos y guías médicas de referencia del doctor.
- **Gestión local de archivos (Cero BLOBs):**
  - Archivos pesados (PDF, imágenes y documentos Office `<= 25 MB`, validados por tamaño y *magic bytes*) se guardan en carpetas locales organizadas por `doctor_id` en disco; SQLite almacena únicamente la **ruta relativa** y la **fecha de carga**.
  - Renombrado automático con fecha/sufijo ante duplicados y **descarga de la carpeta completa del paciente en `.zip`** vía streaming (`yazl`).
- **Navegación, atajos y recordatorios:**
  - Buscador global de opciones y registros (`Ctrl+K`), buscador rápido de pacientes por nombre (`Ctrl+P`) y nueva cita (`Ctrl+N`).
  - Notificaciones internas limitadas estrictamente a **recordatorios de citas en las próximas 24 horas**.
- **Empaquetado multiplataforma:**
  - **Windows:** Aplicación de escritorio **Electron** con icono en la bandeja del sistema (*iconos ocultos*) e instalador NSIS (`.exe`).
  - **ChromeOS:** Paquete portable `.zip` listo para ejecutarse en el entorno Linux (**Crostini**).

---

## Stack Tecnológico

| Capa | Tecnología |
| :--- | :--- |
| **Backend** | Node.js `>= 22.10` (`node:sqlite` nativo), TypeScript, Express, Zod, `bcryptjs`, JWT, `multer`, `yazl` |
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, Lucide React (SPA compilada a `dist/public/`) |
| **Escritorio Windows** | Electron + `electron-builder` (Instalador NSIS `.exe` + `Tray`) |
| **ChromeOS** | Paquete portable Node/Express + script `iniciar-localdoctors.sh` y lanzador `.desktop` (Crostini) |
| **Pruebas** | Vitest + Supertest (**7 suites / 31 tests** en verde) |

---

## Tokens Utilizados para Construir Toda la App

Construido mediante el flujo secuencial Zero-Bloat **`/fixers`** (1 orquestador + 11 subagentes aislados: `contexto`, `arquitecto`, `ingeniero` en `MOD-01..MOD-07`, `auditor-backend` y `equipo-frontend`).

| Concepto medido | Archivos / Eventos | Caracteres | Tokens estimados (`~4 chars/token`) |
| :--- | :---: | :---: | :---: |
| **Sesión del orquestador** (`transcript_full.jsonl`) | 183 eventos | 259,573 | **~64,893** |
| **Backend (`src/`)** | 26 archivos | 129,486 | **~32,372** |
| **Frontend SPA (`frontend/src/`)** | 29 archivos | 206,764 | **~51,691** |
| **Electron (`electron/`)** | 3 archivos | 10,121 | **~2,530** |
| **Portable ChromeOS (`portable-chromeos/`)** | 3 archivos | 9,137 | **~2,284** |
| **Suite de tests (`tests/test_mod01..07`)** | 7 archivos | 84,828 | **~21,207** |
| **Documentación (`PRD`, `ARQ`, `API_CONTRACT`)** | 3 archivos | 72,366 | **~18,092** |
| **Total volumen neto registrado** | **71 archivos + sesión** | **772,275** | **~193,069 tokens** |

> **Nota transparente:** El entorno local no expone el contador exacto de facturación de API por cada subagente aislado; la tabla refleja el volumen real medido en el transcript del orquestador más el código/documentación generados (~**193k tokens** netos; considerando contexto de lectura y verificaciones de los 11 subagentes, el consumo total de extremo a extremo se estima entre **~260k y ~320k tokens**).

---

## Instalación y Comandos de Terminal

### Requisitos previos
- **Node.js `>= 22.13`** (necesario para `node:sqlite` nativo sin binarios C++).
- **Git** instalado.

### 1. Clonar e instalar dependencias (Windows PowerShell / Linux / macOS)

```bash
git clone https://github.com/xeelula1/LocalDoctors.git
cd LocalDoctors
npm install
cd frontend
npm install
cd ..
```

*(En Windows PowerShell con política de ejecución restringida, usa `npm.cmd` y `npx.cmd` en lugar de `npm` / `npx`.)*

### 2. Compilar el proyecto completo (Backend + Frontend + Electron)

```bash
npm run build
```

### 3. Ejecutar la suite completa de pruebas

```bash
npm test
```

### 4. Ejecutar localmente en modo servidor web

```bash
npm start
```

Abre `http://127.0.0.1:3001` en tu navegador. Los datos locales (`localdoctors.db`, `.jwt_secret` y carpetas de expedientes/guías) se crean automáticamente en `%APPDATA%\LocalDoctors` (Windows) o `~/.local/share/LocalDoctors` (Linux/ChromeOS), o en la ruta definida por `LOCALDOCTORS_DATA_DIR`.

### 5. Generar instalador ejecutable para Windows (`.exe` NSIS + Bandeja)

```bash
npm run package:win
```

Genera `release/LocalDoctors Setup 2.0.0.exe`.

### 6. Generar paquete portable para ChromeOS (Crostini)

```bash
npm run package:chromeos
```

Genera `release/LocalDoctors-ChromeOS-portable.zip`. Dentro de ChromeOS (terminal Linux/Crostini):

```bash
unzip LocalDoctors-ChromeOS-portable.zip -d ~/LocalDoctors
cd ~/LocalDoctors
chmod +x iniciar-localdoctors.sh
./iniciar-localdoctors.sh
```

---

## Documentación Técnica
- [docs/PRD.md](docs/PRD.md) — Requisitos y criterios de aceptación MVP.
- [docs/ARQ.md](docs/ARQ.md) — Arquitectura y fichas técnicas `MOD-01..MOD-07`.
- [docs/API_CONTRACT.md](docs/API_CONTRACT.md) — Contrato completo de las 26 rutas REST.
