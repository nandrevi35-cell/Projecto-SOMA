# Guía de mensajes de WhatsApp

Los avisos de SOMA deben responder, en este orden: **qué ocurrió**, **a quién y a qué grupo afecta**, **qué importe o estado está confirmado** y **qué hacer después**. Usa un título `SOMA · …`, párrafos cortos y una sola acción principal. No añadas saludos aleatorios extensos ni emojis como sustituto de una etiqueta.

## Veracidad de los estados

- Un comprobante recibido o ilegible **no** equivale a un pago registrado.
- Distingue «importe declarado», «aplicado a la cuenta» y «saldo pendiente». Una respuesta de la API proveedora no prueba entrega ni lectura en WhatsApp.
- Un saldo al día se refiere solo a los cargos registrados hasta el periodo indicado; no promete que obligaciones futuras estén pagadas.
- **El futuro solo se nombra con datos.** Quien queda al día lee su próximo pago real («Tu próximo pago es de $20.50 y vence el 12/01/2027», `nextDueFrom`) o que ya no le queda nada («Ya no tienes nada más por pagar en este grupo»). Nunca una frase genérica como «las cuotas de los próximos meses se cobran en su fecha»: en diciembre no existen. Lo mismo con el socio suspendido en su último mes (no hay «próximos meses»).
- En comunicaciones personales, separa dinero que el usuario debe de dinero que le deben. No lo mezcles con cargos del grupo.
- Nunca incluyas contraseñas. Los códigos de recuperación se muestran solo al destinatario y se advierte que no debe compartirlos.

## Lenguaje y formato (auditoría 2026-10-27)

Escribe para un socio que no conoce términos financieros ni las reglas del grupo:

- **Dinero**: siempre `money()` de `message-catalog.ts` → `$4,800.50` (punto decimal, coma de miles), igual que el panel del socio. Nunca `toFixed` a mano ni `Intl` con `es-EC` (daba `$4.800,50` y el socio veía dos formatos).
- **Fechas**: `ecDate()` / `ecDayMonth()` en hora de Ecuador (`dd/mm/aaaa`). Nunca `getDate()`/`getMonth()`: el servidor corre en UTC y un vencimiento del 15 salía como 16.
- **Conceptos**: los mismos nombres que la app (`Cuota mensual`, `Agasajo`, `Cuota de préstamo`, `Cuota de gestión`, `Multa por atraso`, `Actividad extra`); nunca un tipo interno (`extra_activity`).
- **Multas**: cada multa se explica en una línea (`describeFine`: días de atraso, porcentaje y sobre qué monto). Solo se dice "sube cada día" cuando la regla es diaria.
- **Sin jerga**: «lo prestado» en vez de «capital» en el plan de préstamo; nada de «regularización», «importe aplicado», «redistribución del interés no asignado» o «promedio del fondo» sin explicar.
- **Promesas**: si un mensaje dice «te escribiremos», tiene que existir el aviso que lo cumple (p. ej. `buildReceiptDismissedMessage` cuando la administración descarta un comprobante en revisión).
- **Alertas al admin**: nombre del socio y conteos, nunca UUID.
- **Comprobantes que no se registran solos** (decisión del usuario, 2026-12-14): al socio que envió el comprobante **nunca** se le escribe que quedó «en revisión», que hubo un problema técnico ni que la administración lo revisará — le confundía. Esos casos solo los ve la administración (alerta + Revisar Pagos). Lo único que el socio puede recibir cuando su comprobante no se registra es la primera foto ilegible («envía una captura más nítida», sin hablar de revisión). Se quitaron `buildReceiptPendingReviewMessage`, `buildReceiptTechnicalIssueMessage` y `receipt_escalated`.

«Responde a este mensaje» es válido: además de quedar como pista para comprobantes, las respuestas las lee la administración directamente en el WhatsApp del número de SOMA.

## Cuenta para pagar y horario (decisiones 2026-12-07)

- **Cuenta para pagar.** Si el grupo registró su cuenta en Configuración → Comprobantes por WhatsApp, cada aviso que pide un pago la incluye: «*Cuenta para pagar:* N.º …, a nombre de …» (`payToLine`). Son el recordatorio de valores pendientes, el aviso semanal del suspendido, la bienvenida y el inicio de mes en el chat del grupo. Si no hay cuenta registrada, el aviso no la menciona.
- **Horario.** Lo que SOMA manda por calendario (`priority: 'scheduled'`) sale de 8:00 a 20:00 (`nextSendWindow` en la cola). Lo que dispara la administración desde el panel, las respuestas a comprobantes, los códigos y las alertas salen al momento. Un aviso nuevo programado por un cron debe usar `scheduled`.
- **Grupo cerrado.** Un grupo con el ciclo terminado o con el cierre congelado no manda ningún aviso automático (`groups/group-closed.ts`).
- **Un mensaje por teléfono.** También el recordatorio diario: quien responde por varias personas, o varias personas con el mismo celular, recibe un solo mensaje.

## Visto: SOMA abre el chat antes de escribir (2026-12-08)

**Regla del usuario:** todo chat al que SOMA responde queda en visto, como cuando una persona abre la conversación para escribir.
- **Antes de cada envío** a un chat privado, `WhatsAppService.markChatRead` marca como leído (doble check azul) todo lo que ese contacto mandó, aunque sea de hace semanas: busca sus últimos 50 mensajes.
- **También al procesar:** pasa lo mismo cuando SOMA procesa un comprobante, un texto que usa o la verificación del número.
- **Lo demás:** las conversaciones a las que SOMA no escribe quedan sin leer para la administración. Nunca se marca en un grupo de WhatsApp, y si Evolution falla, el mensaje se envía igual.
- **`@lid`:** WhatsApp guarda los mensajes de muchos contactos bajo un identificador `@lid` y no bajo su número; Evolution los encuentra con `key.remoteJidAlt`. La primera versión (PR #117) marcaba con el número, y el visto no aparecía.

## Concordancia y persona (revisión 2026-12-07)

- **Singular o plural según los datos, nunca fijo.** Un valor es «este pago», varios «estos pagos»; «1 mes», «1 préstamo», «una multa». Donde el número varía y no se cuenta, se usa una frase que sirve para los dos: «Esto es lo que tienes por pagar», «$2.00 fue de multa por atraso», «Revisa el detalle en SOMA».
- **Tercera persona cuando lo lee otro.** Si el aviso es sobre un socio y lo recibe su jefe de familia o el responsable de SOMA (`readByOther`), después del saludo se habla del socio: «A Eva le corresponden…», «Eva lleva 2 de 3 meses…», «la cuenta de Eva», «su ahorro». Antes el plan de préstamo, los atrasos, el cierre de cuenta, el cierre anual, el ahorro extra, la bienvenida, el suspendido y el pago anulado le decían «tu cuenta» o «tus cuotas» a quien no era el dueño. «Te escribimos», «te confirmará» y los pasos («envía el comprobante») siguen hablándole a quien lee.
- `backend/src/messaging/message-wording.spec.ts` fija estas reglas en todos los constructores: al agregar un aviso sobre un socio, añade ahí su caso con `recipientName`.

## A quién le llega cada aviso (dic 2026)

Una sola regla para todos los avisos sobre un socio: `backend/src/messaging/recipients.ts`. Es la misma que ya seguían los recordatorios diarios y las confirmaciones de pago.

- **Según `group_members.notification_mode`:**
  - `own`: le llega al socio.
  - `head_only`: le llega a su jefe de familia (`family_head_id`).
  - `both`: le llega a los dos.
- **SOMA** siempre le escribe a su responsable.
- **Mismo número:** si el socio y su jefe comparten número (escrito `09…` o `+593…`), sale **un** mensaje.
- **Saludo al jefe:** «Hola, Ana. Te escribimos por Eva.»
- **Saludo al responsable de SOMA:** «…como responsable de SOMA…».
- **Excepción:** los códigos de acceso y recuperación van siempre al teléfono propio.

### Mensajes agrupados por teléfono

Quien responde por varias personas recibe **un** WhatsApp con lo de todas (`groupByPhone`) en dos avisos:

- La **bienvenida del ciclo** (`buildGroupWelcomeFamilyMessage`): el primer pago de cada persona, y el ciclo una sola vez si todas pagan lo mismo.
- Los **meses con atraso** del aviso diario (`buildFailedMonthsFamilyMessage`).

Cada persona conserva su fila y su clave en `notification_logs`. Así no se repite nunca, y la cola marca juntas todas las filas de ese WhatsApp (`logIds`).

### Qué sigue esta regla

- **Ya la seguían:**
  - Recordatorios diarios, agrupados por jefe.
  - Confirmaciones de pago, agrupadas por teléfono.
- **La siguen desde dic 2026:**
  - Bienvenida.
  - Meses con atraso.
  - Plan de préstamo.
  - Pago anulado.
  - Resumen de cierre de cuenta (suspensión).
  - Recordatorio semanal a suspendidos.
  - Ahorro extra: depósito, retiro aprobado o rechazado, entrega.
  - Cierre anual: aviso de entrega con comprobante, reintento y corrección.
  - Propuesta de préstamo para llegar al 65 % (una persona a la vez, responde 1, 2 o NO; `docs/sugerencias-de-prestamo.md`).
- **Detalles del cierre anual:**
  - Va a **un solo** destinatario: el primero de la regla, es decir, el propio socio cuando el modo es `both`.
  - El reintento va al número que hoy recibe los avisos.
  - La corrección saluda a quien recibió el original.
- **Antes**, todos los de la segunda lista iban al teléfono propio del socio aunque sus avisos estuvieran dirigidos al jefe.
- **No la siguen, a propósito:**
  - Respuestas a solicitudes de préstamo: las pidió el propio socio.
  - Avisos al aval: van al aval mismo.
  - Respuestas a un comprobante: van a quien lo envió.
  - Avisos de administración: van al canal de administración o, si no hay, al privado del administrador ([canal-de-administracion.md](canal-de-administracion.md)). Lo que el administrador recibe como socio sigue la regla de arriba.
  - Mensajes al grupo de WhatsApp: van al chat del grupo, no a un socio ([mensajes-al-grupo.md](mensajes-al-grupo.md)). Nombran a socios (préstamos entregados, quién no pagó a tiempo) delante de todos: por eso solo salen si el administrador los encendió y los pasó de prueba al grupo.

## Implementación y revisión

Los textos puros viven en `backend/src/messaging/message-catalog.ts`, `backend/src/notifications/message-builder.ts`, `backend/src/notifications/personal-message-builder.ts`, `backend/src/loans/loan-message-builder.ts`, `backend/src/loans/loan-request-message-builder.ts`, `backend/src/charges/closure-report.ts` y `backend/src/charges/annual-closeout-message.ts`. La galería administrativa usa esos mismos constructores con **datos ficticios** (`message-previews.ts`); abrirla no envía mensajes. **Ningún texto que se envía a un socio se arma en línea dentro de un servicio**: va en un constructor y tiene su ejemplo en la galería (`message-previews.spec.ts` lista los obligatorios). La confirmación de pago real se armaba aparte y la galería mostraba otra distinta. Al agregar un flujo, añade un caso ficticio y una prueba que compruebe el estado financiero comunicado.

El envío manual puede saltarse la deduplicación diaria, pero **nunca borra registros anteriores**. Revisa destinatario, importes, multas y periodo en la vista previa antes de confirmar. Evita incluir datos personales en alertas a números no verificados.

Para validar cambios, ejecuta `cd backend && npm test -- --runInBand`, `npm run build` en backend y frontend, y `cd frontend && npm test`. Las pruebas no sustituyen una revisión humana de los textos con datos reales antes de habilitar envíos masivos.
