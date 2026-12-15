# Cierre anual: entregas con comprobante y comunicación al socio

## Implementación

El flujo nuevo está implementado en `AnnualCloseoutService` y `AnnualCloseoutTab`. Las transferencias nuevas exigen comprobante JPG/PNG/PDF de hasta 5 MB, almacenado de forma privada en PostgreSQL y enlazado atómicamente a la entrega. La pantalla permite revisar el archivo y el mensaje, consultar ambos en el historial, ver el estado e intentos del aviso y reintentar un fallo sin registrar otra salida. Una reversión posterior a un aviso enviado genera una corrección separada. Efectivo y otros métodos mantienen su historial anterior sin exigir archivos; los registros previos no se reescriben. Los archivos subidos pero no utilizados se conservan para revisión y no se purgan automáticamente.

La migración `1787500000000_closeout-payout-proofs.ts` es aditiva y debe aplicarse en producción con `npm run migrate:up:prod` antes de desplegar el código de aplicación que consulta las tablas nuevas. El despliegue de la migración y el de la aplicación son pasos separados. La aceptación de Evolution API se presenta como envío, no como lectura del socio. El primer envío real con comprobante requiere comprobar el archivo y el texto recibidos en un caso controlado.

**Desde el 15 dic 2026** las transferencias se registran con «Ya le transferí» desde el fondo de cada socio, y el comprobante es opcional; ver `docs/fondo-del-cierre.md`.

## Punto de partida antes de esta implementación

- El cierre de `savings_groups.cycle_year` se puede previsualizar, aprobar desde diciembre y congelar por socio. Una entrega descuenta el saldo y el efectivo disponible; admite parcialidades, referencia, método, clave de idempotencia y reversión auditada.
- La referencia de entrega es texto. No existe archivo de comprobante asociado a `annual_closeout_payouts` ni mensaje de WhatsApp asociado a la entrega.
- El informe de cierre de cuenta actual se envía cuando se suspende un socio. Su contenido trata condonaciones y compensaciones por suspensión; no representa el cierre anual.
- La cola de notificaciones y `WhatsAppService` envían texto. Para entregar una imagen o PDF se necesita ampliar el transporte, la cola y la conciliación de envíos.

## Flujo que debe ver la administración

1. **Preparar cierre.** Revisar ingresos, interés cobrado, reparto, agasajo, deudas, efectivo y saldos individuales. La vista previa no mueve dinero ni envía mensajes.
2. **Aprobar cierre.** Congelar el importe de cada socio, sus datos de actividad y un resumen del grupo del mismo ciclo. Mostrar fecha y autor. Cobros o cambios posteriores no alteran ese cierre.
3. **Transferir fuera de SOMA.** En la fila del socio, el botón **Preparar entrega** muestra cuenta/datos de contacto, saldo, desglose (cuotas, interés, agasajo), deudas pendientes y constancia de entregas previas. SOMA no ejecuta la transferencia bancaria.
4. **Adjuntar constancia.** Tras transferir, cargar imagen o PDF y escribir referencia bancaria, fecha e importe. Mostrar vista previa del archivo y el mensaje exacto. El botón **Confirmar entrega y notificar** pide confirmación explícita.
5. **Registrar entrega.** Validar bajo bloqueo el cierre aprobado, pertenencia del socio, saldo restante, efectivo, deuda revisada y referencia. Registrar entrega parcial o total una sola vez, vinculada a la constancia; conservar el desglose calculado por `splitCloseoutPayment`. Si falla el archivo o la validación, no registrar salida de dinero.
6. **Notificar.** Después de confirmar la transacción, crear un evento de notificación durable y enviarlo al teléfono del socio con el comprobante adjunto. Un fallo de WhatsApp no revierte la entrega: queda como **No enviado** con botón **Reintentar envío**, sin repetir el movimiento de dinero.
7. **Consultar historial.** Por socio y por grupo: entregas, parciales, archivos, referencia, fecha, autor, estado del mensaje, reintentos y reversión. Cada cifra enlaza con la entrega que la respalda. El tablero distingue **Aprobado**, **Entregas en curso** y **Liquidado**; los avisos fallidos se muestran aparte y no cambian el estado monetario.

## Contenido del mensaje

El mensaje empieza por la devolución individual y su desglose de cuotas, interés y agasajo. En borrador indica que los saldos están sujetos a aprobación; en una entrega confirmada distingue el total del cierre del importe transferido y del saldo que falta entregar. La deuda pendiente aparece por separado y aclara que no se descuenta automáticamente de la devolución. La explicación del interés identifica la atribución por aportes históricos, el mínimo personal según la política guardada, el cumplimiento, la redistribución y la retención por suspensión en líneas breves. Cierra esa explicación con el interés individual final y evita cifras de fondos colectivos intermedios. El reparto proporcional excepcional se explica sin inventar bonificaciones o extras. La actividad personal y el resumen del grupo van al final; las multas pendientes muestran el saldo sin pagar. La vista previa interpreta las negritas de WhatsApp sin ejecutar HTML. Este cambio de presentación no modifica repartos, snapshots ni mensajes ya registrados.

`annual-closeout-interest.ts` describe el mismo escenario «Con lo cobrado» que determina el cierre, incluidos sus ajustes, sin recalcular ni modificar el dinero. La aprobación guarda `interestBreakdown` en cada miembro del snapshot versión 3. Los cierres aprobados anteriores siguen funcionando con sus cifras originales; no se les inventa un desglose histórico. No requiere migración. La vista previa no envía WhatsApp ni registra una entrega.

Una notificación por entrega confirmada, con nombre del grupo y año, fecha, importe de *esta* entrega, medio y referencia, desglose de cuotas/intereses/agasajo entregados, acumulado y saldo por entregar. Añadir un resumen breve y congelado del grupo (aportes, intereses cobrados y total a repartir) y de la actividad del socio (aportó, recibió préstamos, interés que generaron sus préstamos, interés que le corresponde en el reparto, multas registradas/pagadas y deuda pendiente). Marcar claramente los importes aún pendientes. Adjuntar la constancia de la transferencia.

El texto debe usar cifras de cierre aprobadas y registros efectivamente contabilizados, con el período y fecha de corte visibles. El resumen del grupo muestra por separado cuotas y agasajo aportados, capital de préstamos otorgado, interés cobrado y fondo repartido; las multas se identifican aparte. La actividad individual usa el mismo criterio contable del perfil de socio. Para importes que cambiaron después de la aprobación, conservar el valor del corte y mostrar el estado actual por separado; no reconstruir el mensaje antiguo con datos nuevos. Preparar una vista previa idéntica al mensaje enviado.

## Persistencia y API propuestas

- Migración aditiva para vincular cada entrega con un archivo privado: identificador o ruta interna, nombre, MIME, tamaño, SHA-256, fecha de carga y autor. Mantener las entregas existentes sin comprobante como historial válido, señaladas como **Sin archivo anterior**.
- Tabla `annual_closeout_delivery_notifications` (o extensión específica del registro actual) con `payout_id`, `notification_log_id`, versión del texto, teléfono de destino, estado, intentos, última causa de fallo y marcas de tiempo. Un evento inicial por entrega; reintentar sobre el mismo evento, sin crear otro pago.
- Ampliar el snapshot de `annual_closeouts` con el resumen de grupo y de actividad individual necesarios para el informe. Versionar el formato para que los cierres antiguos sigan siendo legibles.
- Mantener `POST .../payouts` como operación monetaria idempotente. Incorporar subida de constancia autenticada y endpoint de consulta/descarga privados; confirmar la entrega referenciando un archivo previamente validado. Endpoint de vista previa del mensaje y otro de reintento por `payoutId`.
- Extender `WhatsAppService` y `NotificationQueueService` para medios y su conciliación; registrar respuesta e identificador remoto del proveedor. No interpretar “aceptado por API” como “leído por el socio”.

## Reglas de seguridad y conciliación

- Comprobar tipo real de archivo, tamaño máximo, ruta interna, permisos de administrador y pertenencia al grupo. El comprobante no debe quedar en una URL pública ni revelar datos bancarios de otros socios.
- Revalidar saldo, deuda, efectivo y archivo al confirmar. Subir el archivo primero a una zona de preparación privada; una entrega confirmada lo vuelve inmutable. Los archivos no utilizados se conservan sin borrado automático. La misma clave de idempotencia devuelve la misma entrega; otro intento no puede duplicar la salida.
- Ningún envío de WhatsApp dentro de la transacción de dinero. Publicar el evento durable junto con la entrega y despacharlo después de `COMMIT`.
- Una reversión conserva constancia e historial. Si el socio ya fue notificado, crear aviso de corrección separado; no borrar el mensaje previo ni reenviar la constancia revertida.
- No recalcular ni reescribir cargos, comprobantes entrantes, préstamos o repartos históricos para implementar este flujo.

## Orden de implementación y aceptación

1. **Datos y constancias:** migración, subida privada, vista previa y descarga; pruebas de permisos, archivo inválido y entregas históricas.
2. **Entrega guiada:** modal de preparación y confirmación, registro atómico con constancia e idempotencia; pruebas de parcialidades, concurrencia, saldo, deuda y reversión.
3. **Informe anual:** snapshot del grupo, generador de mensaje puro y vista previa; pruebas de conciliación por centavos, socios suspendidos y diferencia entre cifras de grupo, socio y entrega.
4. **Envío y seguimiento:** medio adjunto, cola durable, estados y reintentos; pruebas de caída del proveedor, reinicio del backend y ausencia de mensajes duplicados.
5. **Validación real:** una entrega de prueba controlada, verificación del archivo recibido y de las cifras, sin alterar comprobantes ni saldos preexistentes.

El estado financiero **Liquidado** se alcanza cuando todas las obligaciones de devolución aprobadas están cubiertas y el total entregado más el pendiente concilia por socio y por grupo. Los mensajes aún no enviados permanecen visibles como una tarea operativa separada. Cada entrega nueva debe tener constancia verificable, el mensaje enviado debe coincidir con la vista previa congelada y un reintento no debe duplicar ni pago ni mensaje.

## El cierre en el panel del socio (2026-11-27)

Con el cierre **aprobado**, el socio ve en Inicio la tarjeta "Tu cierre del año"
(`components/user/panel/MemberCloseoutCard.tsx`):

- Cuánto le toca, con una barra de lo ya recibido y lo que falta.
- Cada concepto una sola vez: cuotas, agasajo, ahorro extra, interés, premio y lo cobrado después.
- Un aviso si su agasajo no se devuelve.
- En los grupos 2027+, "De dónde sale cada dólar" (el recibo por bolsas).
- "¿Por qué recibes ese interés?", con el mismo texto del WhatsApp (`closeoutInterestLines`).
- Sus entregas, con fecha y medio.

Datos: `GET /charges/closeout/mine/group/:group` (rol `user`, el socio sale del JWT). Devuelve solo su fila
de la foto aprobada y sus entregas no revertidas; nunca la lista del grupo. Mientras el cierre es borrador
no muestra montos: cambian con cada cobro y el agasajo aún no se decide.
