# Canal de administración

SOMA le escribe al administrador todo lo operativo en un **grupo de WhatsApp propio**, por ejemplo
«SOMA · Administración». Así el chat privado con SOMA queda solo para lo que le llega como socio.
Lo pidió el usuario el 2026-12-06: «que el contacto privado sea solo para recibir recordatorios
de pago del grupo de ahorro».

## Qué va por dónde

| Aviso | Dónde se arma | Con canal | Sin canal |
| --- | --- | --- | --- |
| Alertas operativas (comprobantes sin procesar, confirmaciones atascadas, mensajes en revisión, corridas fallidas) | `operational-monitor.service.ts` `monitor` | canal | privado |
| Comprobantes sin resolver hace más de 3 días | `operational-monitor.service.ts` `staleReceipts` | canal | privado |
| Revisión de cuentas nocturna | `charges/ledger-integrity.service.ts` | canal | privado |
| Multas del día | `notification-automation.service.ts` `sendFineSummaryToAdmin` | canal | privado |
| Socio «para suspender» | `charges/failed-months.service.ts` | canal | privado |
| Solicitud de préstamo nueva | `loans/loan-requests.service.ts` `notifyAdmin` | canal | privado |
| Pedido de retiro de ahorro extra | `capital/extra-savings.service.ts` `notifyAdminRequest` | canal | privado |
| Comprobante con error técnico, OCR fallido dos veces, caso dudoso, duplicado, tope diario | `receipts/shadow-mode.service.ts`, `receipts/auto-apply.service.ts` | canal (*) | privado |
| Confirmación de que se vinculó el chat de un grupo de ahorro | `receipts/receipt-group-choice.service.ts` | canal | privado |
| «Mensajes al grupo» en prueba | `notifications/group-chat.service.ts` | canal | privado |
| Monitor del servidor | `scripts/soma-monitor.sh` (`/usr/local/sbin/soma-monitor`) | canal | privado |
| Respuesta a «pendientes» | `notifications/admin-commands.service.ts` | donde se escribió (**) | privado |

(*) Los avisos de comprobantes van a los administradores del grupo de ahorro (`is_group_admin`),
que además pueden abrir el panel de ese grupo (ver `docs/admin-de-grupo.md`).
Solo el número del administrador de SOMA (`ADMIN_WHATSAPP_PHONE`) se cambia por el canal; otro
administrador de grupo, si lo hubiera, sigue recibiendo por su privado.

(**) Escrito en el canal, se responde en el canal. Escrito por privado, por privado. Escrito en el
chat de un grupo de ahorro, se responde **por privado**, nunca ahí: lo verían los socios.

**Siguen siempre por privado** porque le llegan como socio: recordatorios de pago, bienvenida del
ciclo con su PDF, cumpleaños, meses con atraso propios, plan de préstamo, confirmación de pagos,
cierre anual, recordatorios de gestión personal y códigos de acceso.

`~/claude-hola` (aviso de la sesión de Claude) es un script personal fuera del repo y manda
directo por Evolution a un número fijo; no pasa por este canal.

## Cómo se vincula

1. En WhatsApp, crear un grupo y agregar el número de SOMA.
2. En el panel: menú lateral → **Sistema → Canal de administración**. Muestra el código del canal,
   con el mismo formato que el de un grupo de ahorro (`SOMA-XXXX`).
3. Escribir ese código en el grupo, desde el número del administrador o desde el de SOMA. El filtro
   de n8n ya deja pasar ese formato (`n8n-chat-jid.cjs`): **no hay que tocar n8n**.
4. SOMA confirma en el grupo. Desde ahí, «Enviar prueba» y «Desvincular» en el mismo panel.

El vínculo vive en `system_config`, clave `admin_channel`: `{ code, jid, linkedAt }`. El código se
crea la primera vez que se abre el panel, con `new_group_link_code()`, así que no choca con el de
ningún grupo de ahorro. Escribirlo en otro grupo de WhatsApp mueve el canal allí. Si en el chat del
canal se escribe el código de un grupo de ahorro, ese chat pasa a ser el de ese grupo y el canal se
desvincula. Al revés, vincular el canal en un chat que era de un grupo de ahorro lo saca de ese grupo.

No hace falta migración: `system_config` existe desde la línea base.

## Respaldo

- **Sin canal vinculado**, todo vuelve al privado (`ADMIN_WHATSAPP_PHONE`), como antes.
- Si no se puede leer `system_config`, el aviso sale por privado en vez de perderse.
- Si los avisos al canal dejan de salir (entregas en `review`), el monitor operativo avisa de eso
  **por privado**, con una línea que lo dice: por el canal no llegaría.
- El monitor del servidor lee el canal de la base. Si Postgres no responde, o si
  `ADMIN_WHATSAPP_PHONE` está fijado en el entorno del cron, usa el privado.

## Detalles

- Todos los avisos pasan por la cola durable de siempre (`notification-queue.service.ts`), con la
  misma prioridad (`high`), el mismo tope diario de 100 y la misma deduplicación que tenían. El
  canal no agrega mensajes: cambia el destino.
- `WhatsAppService` envía un JID `…@g.us` tal cual (PR #105).
- En el chat del canal, las fotos no se toman como comprobantes (`ReceiptsWebhookService.ingest`
  las ignora) y los textos no se cruzan con pagos ni con pedidos de préstamo
  (`ReceiptsTextWebhookService.ingest`). Lo único que se atiende ahí es el código y «pendientes».
- Servicio: `notifications/admin-channel.service.ts` (`AdminChannelService`, `adminTarget`); partes
  puras en `notifications/admin-channel.ts`; rutas `GET/DELETE /admin-channel` y
  `POST /admin-channel/test` (solo admin); panel `frontend/src/components/admin/AdminChannelDialog.tsx`.
- Textos nuevos en la galería: «Canal de administración vinculado» y «Prueba del canal de
  administración» (`buildAdminChannelLinkedMessage`, `buildAdminChannelTestMessage`).
