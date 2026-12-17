# LocalDoctors — Memoria del Proyecto

> Fuente canónica de estado: `XEEL_STATE.md` (consolidada vía `/autodream`).
> Documentación técnica vigente: `docs/PRD.md`, `docs/ARQ.md`, `docs/API_CONTRACT.md` (37 rutas).

## Resumen Vigente (v2.1)
- **Arquitectura:** Backend Express + TypeScript (`src/`) sobre `node:sqlite` (`DatabaseSync`, `WAL`, `foreign_keys = ON`), Frontend SPA React + Vite + Tailwind en español (`frontend/` -> `dist/public/`), Desktop Windows Electron con bandeja `Tray` e instalador NSIS (`electron/`) y paquete portable Linux/Crostini (`portable-chromeos/`).
- **Capacidades v2.1:** Recordatorios calendario Hoy/Mañana con `tzOffsetMinutes` y alerta toast; subidas hasta 200 MB vía `multer.diskStorage` (cero BLOBs); diagnóstico/notas 10,000 chars con descarga PDF/TXT; plantillas `.pdf`/`.docx` y emisión automática de récipe en 2 columnas (Medicamentos izq., Indicaciones der., sin texto de médico) con historial agrupado por fecha; copia de seguridad `.zip` exportable y restauración segura ("Carga tu copia de seguridad").
- **Verificación:** `npm.cmd run build` (0 errores), `npm.cmd test` (10 suites, 45/45 tests en verde) y entregables actualizados en `release/`.
