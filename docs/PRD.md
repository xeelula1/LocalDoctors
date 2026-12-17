# PRD — LocalDoctors v2.1 (Actualización Operativa)

## 1. Problema y Métrica de Éxito
- **Problema:** En LocalDoctors v2.0.0 los recordatorios omiten citas de mañana (>24 h exactas) sin alerta visual inmediata, faltan gestión de plantillas y emisión automática de récipes, los topes de archivos (25 MB) y notas resultan cortos y no existe copia de seguridad portátil entre equipos.
- **Métrica de éxito:** 100% de continuidad sobre datos y operación local v2.0.0, alertas visibles al instante para hoy y todo mañana, flujo completo de récipe al completar consulta, carga hasta 200 MB, diagnósticos descargables de 10,000 caracteres y migración íntegra vía `.zip`.

## 2. Flujo Operativo (As-Is -> To-Be)
- **As-Is:** Citas de mañana fuera de 24 h exactas no avisan ni refrescan al momento; no existen plantillas ni emisión de récipes; archivos limitados a 25 MB; diagnóstico/notas cortos y sin descarga; sin respaldo portátil entre computadoras.
- **To-Be:** Doctor inicia sesión o restaura su respaldo `.zip` en equipo nuevo -> recibe alerta visual inmediata para citas de hoy y todo mañana -> gestiona su plantilla de récipe `.pdf`/`.docx` -> atiende consulta, redacta/descarga diagnóstico (hasta 10,000 caracteres) y sube archivos hasta 200 MB -> al completar consulta, emite, descarga, imprime y archiva el récipe con su membrete -> exporta `.zip` portátil cuando requiera migrar.

## 3. Alcance MVP (In-Scope)
- **MVP-01 Recordatorios de Citas Calendario y Alerta Visual:** Cubrir todas las citas pendientes de hoy y hasta el final del día calendario de mañana, actualizando de inmediato al crear o editar citas y disparando alerta visual visible dentro de la aplicación.
- **MVP-02 Formato y Emisión Automática de Récipes:** Ventana dedicada para subir y gestionar plantilla de récipe (`.pdf` o `.docx`) conservando membrete y decoraciones; al marcar consulta como completada, desplegar automáticamente ventana de récipe precargada para redactar, descargar, imprimir directamente y guardar copia en el historial clínico del paciente.
- **MVP-03 Expedientes y Guías hasta 200 MB:** Ampliar el límite permitido por archivo de 25 MB a 200 MB en expedientes y guías personales, preservando el almacenamiento en carpetas locales sin incrustar archivos pesados en el registro de datos.
- **MVP-04 Diagnóstico y Notas de 10,000 Caracteres Descargables:** Permitir hasta 10,000 caracteres en diagnóstico/resumen clínico y notas del paciente, incorporando descarga directa del diagnóstico.
- **MVP-05 Copia de Seguridad Portátil y Migración:** Exportar en `.zip` toda la sesión del doctor (perfil, pacientes, citas, récipes, plantilla, expedientes y guías) e incluir la opción/ventana **"Carga tu copia de seguridad"** desde el inicio de sesión (equipo nuevo) y desde la sesión activa para restaurar todo en otra máquina.

## 4. Fuera de Alcance (Post-v2.1)
- Sincronización automática en la nube o respaldos remotos en tiempo real (la migración es manual vía `.zip` local).
- Editor visual avanzado de diseño sobre plantillas (solo se respeta el `.pdf`/`.docx` cargado con su membrete y se rellena el texto del récipe).
- Firma digital criptográfica, envío directo por mensajería/correo o combinación de múltiples doctores en una misma copia de seguridad.
- Módulos retirados en v2.0.0 (métricas de salud heredadas y acceso de pacientes o administradores).

## 5. Reglas de Negocio y Casos Borde
- **RN-01 Recordatorios y Citas:** Incluir citas desde el momento actual hasta las 23:59 del día calendario de mañana (sin corte exacto de 24 h); refrescar de inmediato al crear, editar o cambiar estado; si no hay citas próximas, evitar falsas alertas.
- **RN-02 Plantillas y Récipes:** Aceptar solo plantillas `.pdf` o `.docx` no vacías conservando su membrete y decoraciones; si el doctor completa una consulta sin plantilla cargada, permitir emitir, descargar, imprimir y guardar con formato limpio estándar; cancelar el récipe no revierte la consulta completada.
- **RN-03 Archivos hasta 200 MB:** Aceptar únicamente PDF, imágenes y documentos Office no vacíos de hasta 200 MB (rechazar vacíos, corruptos o >200 MB con aviso claro en español); almacenar solo en carpetas locales y renombrar duplicados automáticamente.
- **RN-04 Diagnóstico y Notas:** Admitir hasta 10,000 caracteres en diagnóstico/resumen clínico y notas del paciente (opcionales al crear, bloqueando o advirtiendo si exceden 10,000); impedir descarga de diagnóstico vacío y entregar archivo legible con identificación del paciente y fecha.
- **RN-05 Portabilidad Segura (.zip):** La exportación empaqueta exclusivamente los datos y archivos del doctor autenticado; **"Carga tu copia de seguridad"** valida integridad y formato del `.zip` antes de restaurar, rechazando archivos corruptos o inválidos sin borrar ni mezclar datos locales existentes.

## 6. Criterios de Aceptación
- [ ] **CA-01:** Cita creada o editada para hoy o cualquier hora del día calendario de mañana (incluso >24 h exactas) refresca al instante y dispara alerta visual visible dentro de la aplicación sin recarga manual.
- [ ] **CA-02:** En la ventana de Formato de Récipes, el doctor carga, reemplaza y gestiona plantillas `.pdf` o `.docx` preservando membrete y decoraciones, rechazando archivos vacíos o inválidos.
- [ ] **CA-03:** Al marcar una consulta como completada, se despliega automáticamente el récipe precargado con el formato del doctor para redactar, descargar, mandar a imprimir directamente y guardarse automáticamente en el historial clínico del paciente.
- [ ] **CA-04:** Expedientes y guías aceptan archivos válidos de hasta 200 MB en carpetas locales (rechazando >200 MB o vacíos) manteniendo descarga en `.zip` y fluidez sin incrustar archivos en el registro de datos.
- [ ] **CA-05:** Diagnóstico/resumen clínico y notas del paciente admiten hasta 10,000 caracteres y ofrecen descarga directa y legible del diagnóstico.
- [ ] **CA-06:** Doctor exporta copia `.zip` completa de su sesión (perfil, pacientes, citas, récipes, plantilla, expedientes y guías) y la restaura íntegra desde **"Carga tu copia de seguridad"** en el inicio de sesión o dentro de su sesión activa, rechazando `.zip` inválidos sin pérdida de datos.
