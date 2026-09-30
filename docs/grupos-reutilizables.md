# Configuración y operación de nuevos grupos

Cada grupo conserva un ciclo de enero a diciembre de `cycle_year`. No se necesitan cambios de esquema para estas correcciones.

## Preparación

- La creación del grupo y sus miembros es transaccional. El grupo nuevo abre su configuración.
- Configurar y activar los módulos que se utilizarán. Los aportes y gastos administrativos admiten periodicidad mensual.
- Agasajo: un aporte anual registrado en enero, con mes y día de vencimiento propios; puede abonarse parcialmente. No se generan cuotas mensuales adicionales.
- Préstamos nuevos: respetan la tasa, límite y día del grupo. Los días inexistentes se ajustan al último día del mes. Los cronogramas pueden extenderse después de diciembre.
- Asignar responsables familiares y administradores desde Miembros. Los responsables deben pertenecer al mismo grupo; se rechazan ciclos familiares.
- Configurar la cuenta receptora en Asignación de comprobantes. La cuenta queda vacía en grupos nuevos; los grupos anteriores conservan el comportamiento existente hasta configurarla.
- Las automatizaciones de un grupo nuevo comienzan apagadas. Activar la asignación de comprobantes y los recordatorios solo cuando el grupo esté preparado. Los recordatorios semanales de suspensión respetan su configuración y separan saldos y deduplicación por grupo.

## Comprobantes de socios en varios grupos

Incluir `#grupo:<slug>` en el texto adjunto al comprobante para identificar el grupo. Debe ser una coincidencia exacta y el teléfono debe pertenecer a ese grupo. Una indicación inexistente, dos grupos distintos o una identidad ambigua no habilitan una asignación automática. Sin indicación explícita, los casos con varias membresías permanecen para revisión.

## Conservación de los registros

Generar cuotas utiliza la configuración persistida bajo bloqueo transaccional. Valida el ciclo y la membresía y excluye suspendidos/liquidados. Repetir la generación solo añade cargos ausentes: no reemplaza importes ni vencimientos anteriores. Los reportes conservan conceptos con actividad histórica aunque su módulo se desactive.

Las reglas de reparto siguen siendo las acordadas: cumplimiento del 65 % del interés atribuido, adicional del 10 % de la cuota base de interés y retención del 50 % a suspendidos. Se muestran como reglas del ciclo, no como opciones configurables. No se modificó el cálculo ni los importes de cierres existentes.

## Verificación

Pruebas de creación transaccional, rechazo de miembros ajenos/suspendidos, conservación de cargos al regenerar, vencimientos de febrero, límites y tasas de préstamo, familias, identificación explícita del grupo y saldos de recordatorios separados por grupo. Pruebas de interfaz para ocultar módulos vacíos y conservar los históricos. No se creó un grupo de prueba ni se modificaron registros en producción.
