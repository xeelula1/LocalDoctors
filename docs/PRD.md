# PRD — LocalDoctors (MVP)

## 1. Problema y Métrica de Éxito
- **Problema:** Los doctores operan una app clínica heredada con métricas ajenas a la consulta, sin gestión local de expedientes/guías ni acceso privado de escritorio en español.
- **Métrica de éxito:** 100% de operación local (pacientes, citas, notas, expedientes y guías) sin módulo de métricas, aislamiento total entre doctores y arranque en Windows/ChromeOS.

## 2. Flujo Operativo (As-Is -> To-Be)
- **As-Is:** Sistema multirol web con acceso de pacientes, métricas y alertas de salud, sin registro de doctores, sin carpetas locales de expedientes ni acceso desde escritorio.
- **To-Be:** Doctor se registra o inicia sesión (usuario/correo, o elige entre 3 sesiones recientes validando contraseña) -> revisa recordatorios de citas (24 h antes) y consultas pendientes -> gestiona fichas de pacientes y citas con notas editables -> sube y organiza expedientes o guías en carpetas locales y descarga expedientes en `.zip` -> opera todo en español desde Windows (bandeja) o ChromeOS.

## 3. Alcance MVP (In-Scope)
- **MVP-01 Autenticación y Sesiones Privadas:** Registro de doctor (Nombre, Apellido, Cargo, Correo, Usuario, Contraseña), login por usuario o correo y acceso rápido de las 3 sesiones más recientes exigiendo contraseña y aislando datos/archivos por doctor.
- **MVP-02 Pacientes, Consultas y Notas:** Dashboard estructurado de pacientes (alta y edición directa sin acceso de paciente, conservando asignaciones previas) con historial, última consulta y archivos; vista de Consultas Pendientes con fechas, campos actuales de cita y panel de notas editables al crear y tras la consulta.
- **MVP-03 Expedientes y Guías Personales:** Espacio para subir y organizar documentos/guías personales del doctor; carga de expedientes en carpetas locales con actualización automática, etiqueta de fecha y descarga completa de carpeta del paciente en `.zip`.
- **MVP-04 Búsqueda, Atajos y Recordatorios:** Interfaz 100% en español con buscador global de opciones, atajos rápidos (incluido buscador de pacientes por nombre) y notificaciones internas limitadas estrictamente a recordatorios de citas (24 h antes).
- **MVP-05 Empaquetado Local:** Ejecutable local para Windows con acceso rápido desde la bandeja del sistema (iconos ocultos) y paquete compatible/ejecutable para ChromeOS, operando 100% local sin nube.

## 4. Fuera de Alcance (V2)
- Módulo heredado de métricas de salud y alertas clínicas (eliminado por completo).
- Acceso/login para pacientes o administradores, multi-sede, flujos hospitalarios complejos y sincronización en la nube.
- Notificaciones nativas del sistema operativo o avisos ajenos a recordatorios de citas.

## 5. Reglas de Negocio y Casos Borde
- **RN-01 Integridad y Limpieza:** Conservar pacientes y citas existentes asignados a su doctor sin destruir registros válidos; bloquear el inicio de sesión de cuentas no-doctor; retirar el módulo de métricas y alertas.
- **RN-02 Privacidad y Sesiones:** Aislamiento estricto (ningún doctor ve pacientes, citas, guías o archivos de otro); las 3 sesiones recientes pre-rellenan usuario/correo pero exigen contraseña válida.
- **RN-03 Validación y Almacenamiento Local:** En expedientes y guías aceptar solo PDF, imágenes y documentos Office no vacíos hasta 25 MB (rechazar vacíos o inválidos); almacenar archivos en carpetas locales guardando únicamente ruta y fecha en el registro; renombrar duplicados automáticamente con fecha/sufijo.
- **RN-04 Citas y Recordatorios:** Toda cita requiere paciente asignado al doctor y fecha válida; notas del doctor editables al crear y después de la cita; alertas dentro de la app disparadas solo 24 h antes de la cita.
- **RN-05 Exportación Segura:** La descarga de carpeta de un paciente genera un `.zip` exclusivo con sus documentos vigentes; si no tiene archivos, informar claramente sin exponer carpetas ajenas.

## 6. Criterios de Aceptación
- [ ] **CA-01:** Doctor se registra con los 6 campos, entra con usuario o correo, ve hasta 3 sesiones recientes que exigen contraseña y no puede ver datos de otro doctor ni acceder con cuenta no-doctor.
- [ ] **CA-02:** Doctor crea/edita pacientes y consultas con notas antes y después de la cita, conservando pacientes/citas existentes y sin rastro de métricas o alertas de salud.
- [ ] **CA-03:** Subir PDF/imagen/Office <=25 MB guarda el archivo en disco local (solo ruta y fecha en el registro), renombra duplicados, actualiza el expediente con fecha y permite descargarlo completo en `.zip`.
- [ ] **CA-04:** Buscador global, atajo por nombre de paciente, espacio de guías personales y recordatorios de citas (24 h) operan 100% en español y sin dependencias en la nube.
- [ ] **CA-05:** El paquete ejecutable abre en Windows desde la bandeja del sistema y dispone de versión ejecutable/compatible para ChromeOS.
