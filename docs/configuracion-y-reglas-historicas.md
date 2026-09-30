# Configuración y reglas históricas

La configuración del grupo determina las condiciones de sus nuevos cargos. Los cargos y préstamos registrados conservan `rules_config`, incluso cuando el módulo se desactiva o cambia su multa. Las nuevas cuotas de un préstamo existente heredan sus reglas. Caja, asignación automática, avisos, suspensión e informes usan la misma copia.

La migración `1787600000000_immutable-charge-rules.ts` añade las copias y el historial. Para registros anteriores sin reglas guardadas conserva la configuración vigente como línea de base: no reconstruye reglas históricas desconocidas. No modifica montos, pagos, multas cobradas, vencimientos ni saldos. Los registros antiguos restaurados desde acciones previas conservan esa línea de base.

Los cambios de módulos, cuenta de comprobantes y automatizaciones se auditan con fecha, autor y valores anteriores/nuevos. El historial se consulta en Configuración y es inmutable. Las actualizaciones del panel usan transacciones para registrar el autor junto al cambio.

Los avisos están disponibles aunque las cuotas estén desactivadas. «Solo vista previa» evita encolar mensajes y registrar entregas al socio y al administrador. El calendario de multas empieza después del día de recordatorio, igual que el backend.

Las actividades requieren el módulo habilitado y participantes activos del grupo. Sus cargos deben vencer dentro del ciclo. Después de registrar la actividad solo se editan nombre y etiqueta; no se reemplazan asignaciones, montos ni vencimientos. Archivar conserva cargos, participantes, pagos e historial. Generar cargos repetidos no sobrescribe obligaciones existentes.

El ciclo sigue enero–diciembre. Los porcentajes anuales son editables durante el ciclo y hasta aprobar el cierre: cumplimiento sobre interés atribuido, bonificación sobre promedio del fondo y retención a suspendidos. Valores iniciales: 65 %, 10 % y 50 %. Cambiarlos actualiza el reparto previsto, sin modificar cuotas, multas, cobros ni préstamos ya registrados. Solo la aprobación del cierre fija su política e importes. El historial conserva el autor y los valores anteriores. Edición y aprobación se serializan bajo el mismo bloqueo transaccional. La migración aditiva `1787800000000_annual-policy-until-closeout.ts` retira el bloqueo por actividad de la migración anterior sin modificar registros monetarios.

## Despliegue

Aplicar la migración aditiva antes de desplegar el código que consulta `rules_config` y el historial. En producción usar `npm run migrate:up:prod` dentro del backend, separado del despliegue. La reversión destructiva está deshabilitada para no perder reglas ni historial.

Las pruebas usan PostgreSQL embebido (PGlite) en una base temporal aislada. Verifican invariancia de los campos monetarios, reglas por préstamo, restauración de cargos antiguos, rechazo de modificaciones y registro del autor. No acceden a producción.
