# LocalDoctors

Aplicación **100% local** diseñada exclusivamente para doctores, enfocada en la gestión privada y confiable de **pacientes, citas médicas, notas clínicas, récipes personalizados, expedientes locales y guías personales**, completamente en **español** y lista para escritorio en **Windows** (instalador `.exe` con bandeja del sistema) y **ChromeOS** (paquete portable para Crostini).

> **Instalación limpia por defecto:** Este repositorio **NO incluye bases de datos, pacientes ni archivos cargados**. Al iniciar por primera vez en un equipo nuevo, LocalDoctors crea automáticamente una base de datos SQLite en blanco en el perfil local del usuario (o permite restaurar una sesión previa con **"Carga tu copia de seguridad"**).

---

## Resumen de la Aplicación (v2.1)

- **Autenticación exclusiva para doctores:**
  - Inicio de sesión mediante **nombre de usuario o correo electrónico** + contraseña (`bcryptjs` + JWT `HS256`).
  - Registro de doctores con 6 campos obligatorios (`Nombre`, `Apellido`, `Cargo`, `Correo electrónico`, `Nombre de usuario`, `Contraseña`).
  - Acceso rápido con las **3 sesiones más recientes** (pre-rellena usuario/correo, exige contraseña siempre y garantiza aislamiento estricto entre doctores).
  - Cuentas no-doctor bloqueadas (`403 Forbidden`).
- **Vistas principales (100% en español):**
  - **Pacientes y Expedientes (Dashboard):** Alta y edición directa de fichas sin login de paciente, diagnóstico/resumen clínico ampliado hasta **10,000 caracteres** con **descarga directa (`PDF`/`TXT`)**, historial de consultas, récipes emitidos agrupados por fecha y expedientes cargados.
  - **Consultas Pendientes:** Listado de citas con fechas, estados y **panel de notas del doctor** (hasta **10,000 caracteres**) editable antes y después de completar la consulta.
  - **Formato de Récipes (`.pdf` / `.docx`):** Carga de plantillas personalizadas respetando membretes y decoraciones, márgenes configurables y vista previa PDF integrada.
  - **Emisión automática de Récipe al completar consulta:** Al marcar una cita como `Completada`, se despliega automáticamente el modal de récipe en **2 columnas** (**Medicamentos recetados** a la izquierda e **Indicaciones de uso** a la derecha), relleno automático de **Paciente** y **Fecha** en **negrita** (sin imprimir datos redundantes del médico), con descarga, **impresión directa** y guardado automático en el historial del paciente.
  - **Archivos y Guías Personales:** Biblioteca local por categorías para documentos y guías médicas de referencia del doctor.
- **Gestión local de archivos (Cero BLOBs — hasta 200 MB):**
  - Archivos pesados (PDF, imágenes y documentos Office hasta **200 MB**, validados en disco por tamaño y *magic bytes* mediante `multer.diskStorage`) se guardan en carpetas locales organizadas por `doctor_id`; SQLite almacena únicamente la **ruta relativa** y la **fecha de carga**.
  - Renombrado automático con fecha/sufijo ante duplicados y **descarga de la carpeta completa del paciente en `.zip`** vía streaming (`yazl`).
- **Copia de seguridad portátil (`.zip`) y migración entre equipos:**
  - Exportación completa del perfil, pacientes, citas, récipes, plantillas, expedientes y guías del doctor en un `.zip`.
  - Ventana **"Carga tu copia de seguridad"** disponible en la pantalla de inicio de sesión (para equipos nuevos) y en la sesión activa, validando contraseña y protección anti Zip-Slip.
- **Navegación, atajos, recordatorios y endurecimiento MAX-TAC:**
  - Buscador global (`Ctrl+K`), buscador rápido de pacientes por nombre (`Ctrl+P`) y nueva cita (`Ctrl+N`).
  - Recordatorios internos limitados estrictamente a **citas de hoy y mañana** (con alerta visual y refresco inmediato).
  - Endurecimiento de seguridad **MAX-TAC** aplicado: cabeceras CSP/`X-Frame-Options`/`nosniff`, bloqueo de navegación/permisos en Electron, validación anti Zip-Bomb/XXE en `.docx`, validación de magic bytes en restauración de respaldos, `multer@^2.0.0`, sanitización contra Log Injection y auditoría de descargas.

---

## Stack Tecnológico

| Capa | Tecnología |
| :--- | :--- |
| **Backend** | Node.js `>= 22.10` (`node:sqlite` nativo), TypeScript, Express, Zod, `bcryptjs`, JWT, `multer` v2 (`diskStorage`), `yazl`, `pdf-lib`, `jszip` |
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, Lucide React (SPA compilada a `dist/public/`) |
| **Escritorio Windows** | Electron + `electron-builder` (Instalador NSIS `.exe` + `Tray`) |
| **ChromeOS** | Paquete portable Node/Express + `iniciar-localdoctors.sh` y lanzador `.desktop` (Crostini) |
| **Pruebas** | Vitest + Supertest (**10 suites / 45 tests** en verde) |

---

## Tokens Utilizados para Construir Toda la App (v2.0 → v2.1 + MAX-TAC)

Construido y auditado mediante los flujos Zero-Bloat **`/fixers`** y **`/MAX-TAC`** (orquestador + subagentes aislados de producto, arquitectura, ingeniería `MOD-01..MOD-10`, auditoría backend, escuadrón frontend y 8 subagentes de ciberseguridad).

| Concepto medido | Archivos / Eventos | Caracteres | Tokens estimados (`~4 chars/token`) |
| :--- | :---: | :---: | :---: |
| **Sesión del orquestador** (`transcript_full.jsonl`) | 443 eventos | 701,730 | **~175,433** |
| **Backend (`src/`)** | 31 archivos | 251,360 | **~62,840** |
| **Frontend SPA (`frontend/src/`)** | 34 archivos | 294,147 | **~73,537** |
| **Electron (`electron/`)** | 3 archivos | 10,831 | **~2,708** |
| **Portable ChromeOS (`portable-chromeos/`)** | 3 archivos | 9,397 | **~2,349** |
| **Suite de tests (`tests/test_mod01..10`)** | 10 archivos | 151,571 | **~37,893** |
| **Documentación (`PRD`, `ARQ`, `API_CONTRACT`)** | 3 archivos | 117,776 | **~29,444** |
| **Total volumen neto registrado** | **84 archivos + sesión** | **1,536,812** | **~384,203 tokens** |

> **Nota transparente:** El entorno local no expone el contador exacto de facturación de API por cada subagente aislado; la tabla refleja el volumen real medido en el transcript del orquestador más todo el código, pruebas y documentación generados (~**384k tokens** netos; considerando contexto de lectura y verificaciones de todos los subagentes de construcción y auditoría MAX-TAC, el consumo total de extremo a extremo se estima entre **~500k y ~620k tokens**).

---

## Instalación y Comandos de Terminal

### Requisitos previos
- **Node.js `>= 22.10`** (requerido para `node:sqlite` nativo sin binarios C++).
- **Git** instalado.

### 1. Clonar e instalar dependencias

```bash
git clone https://github.com/xeelula1/LocalDoctors.git
cd LocalDoctors
npm install
cd frontend
npm install
cd ..
```

*(En Windows PowerShell con política de ejecución restringida, utiliza `npm.cmd` y `npx.cmd` en lugar de `npm` / `npx`.)*

### 2. Compilar el proyecto completo (Backend + Frontend + Electron)

```bash
npm run build
```

### 3. Ejecutar la suite completa de pruebas

```bash
npm test
```

### 4. Ejecutar localmente en modo servidor web (arranca con BD en blanco)

```bash
npm start
```

Abre `http://127.0.0.1:3001` en tu navegador. Los datos locales (`localdoctors.db`, `.jwt_secret` y carpetas de expedientes/récipes/guías) se inicializan automáticamente en `%APPDATA%\LocalDoctors` (Windows) o `~/.local/share/LocalDoctors` (Linux/ChromeOS), o en la ruta definida por `LOCALDOCTORS_DATA_DIR`.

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
- [docs/PRD.md](docs/PRD.md) — Requisitos y criterios de aceptación MVP / v2.1.
- [docs/ARQ.md](docs/ARQ.md) — Arquitectura y fichas técnicas `MOD-01..MOD-10`.
- [docs/API_CONTRACT.md](docs/API_CONTRACT.md) — Contrato completo de las 37 rutas REST.
