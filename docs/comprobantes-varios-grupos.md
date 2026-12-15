# Comprobantes de alguien que está en dos grupos

Un mismo teléfono puede estar en más de un grupo de ahorro: alguien que sigue en el grupo
2026 y ya entró al 2027, o el responsable de SOMA que es socio de otro grupo
(docs/soma-socio.md). Antes, un comprobante de ese teléfono quedaba sin socio («ambiguo») y
solo se resolvía a mano en Revisar Pagos. Ahora SOMA elige el grupo así, en este orden, y
**nunca adivina**:

1. **`#grupo:<código>` en el texto de la foto**, si está (lo que ya existía).
2. **La respuesta del socio a la pregunta de SOMA** (ver abajo).
3. **El grupo de WhatsApp por donde llegó**, si está vinculado a uno de sus grupos (con el
   código del grupo, ver abajo; salvo lo del punto 6).
4. **Lo que escribió** junto al comprobante o en un mensaje cercano (±20 min): el año del
   ciclo («cuota de enero 2027»), el código o el nombre completo del grupo, o «a nombre de
   SOMA» / «de parte de SOMA». Solo cuenta si coincide con UN grupo; «el pago de soma» no
   cuenta (SOMA suele ser la caja).
5. **El único grupo abierto donde el monto calza exacto** con lo que debe hoy: cargos vencidos o
   del mes, repartidos sin sobrante y de una sola forma (`AllocationService`, la misma búsqueda
   que registra el pago; `group_choice_source = 'exact'`). Es la señal más fuerte de a dónde va
   un pago. Si calza en dos grupos, o solo en uno cerrado, esta regla no decide y se sigue con
   las de abajo. No cuenta para un depósito de «ahorro extra».
6. **El grupo donde debe algo ahora.** Un pago de cuotas va donde hoy tiene algo vencido o que
   vence en el mes del comprobante (hora de Ecuador), sin preguntar (`group_choice_source =
   'pending'`). Un grupo que todavía no empieza (en diciembre, el del año siguiente, con valores
   que vencen desde enero) nunca le gana a uno donde hoy debe algo. Si en ningún grupo vence nada
   este mes, va al del vencimiento más próximo. Cuentan los cargos pendientes o parciales del
   remitente y de quienes pagan con su teléfono. Por lo mismo, el chat vinculado no manda un pago
   a un grupo donde hoy no debe nada si en otro sí debe. Lo que escribió sigue mandando: «cuota de
   enero 2027» va al grupo 2027 (y queda en revisión). Un depósito de «ahorro extra» no paga
   cargos, así que para él esta regla no cuenta.
   - **El monto, si debe ahora en varios.** Va al único grupo donde el monto es justo lo que debe
     ahí: uno de esos cargos (sin multa) o su total (`group_choice_source = 'amount'`).

   Caso real (7 dic 2026): un comprobante de $1,00 de alguien que debía $1 en el 2026 y es
   responsable de SOMA en el 2027 (valores desde enero) preguntaba «¿Para qué grupo?»; antes
   contaba como deuda cualquier cargo pendiente, también los del año que no empezaba.
7. Si nada alcanza: **SOMA le pregunta por WhatsApp**, una sola vez por comprobante,
   «¿Para qué grupo es este pago?» con las opciones numeradas (la de SOMA dice «a nombre de
   SOMA»). Se responde con el número, el año o «SOMA». La respuesta vale 3 días y reprocesa el
   comprobante entero: elige el socio, los cargos e intenta registrarlo solo como cualquier
   otro. Mientras tanto queda en Revisar Pagos como siempre.

Un texto que llega cerca de un comprobante todavía sin grupo también lo reprocesa entero
(antes solo se reintentaba si el comprobante ya tenía socio).

## Vincular un grupo de WhatsApp

Cada grupo de ahorro tiene un **código único** (`savings_groups.link_code`, p. ej.
`SOMA-7K3Q`: «SOMA-» y 4 caracteres sin los que se confunden, 0/O, 1/I/L), que se crea solo
al crear el grupo. Se ve, con botón para copiarlo, en la tarjeta del grupo (Grupos) y en
Configuración del grupo → «Grupo de WhatsApp».

Para vincular: **desde el WhatsApp de SOMA, enviar solo el código dentro del grupo de
WhatsApp** (también vale «vincular SOMA-7K3Q», y desde el número del administrador,
`ADMIN_WHATSAPP_PHONE`). Desde entonces, lo que llegue por ese chat va a ese grupo de ahorro;
la tarjeta de Configuración pasa sola a «Vinculado» (consulta cada 5 s mientras no lo está) y
al administrador le llega una confirmación en su canal de administración o, si no hay, por
privado ([canal-de-administracion.md](canal-de-administracion.md)). Un código que no existe no vincula
nada y también se le avisa. Un chat se vincula a un solo grupo; enviar el código de otro
grupo lo cambia. «Desvincular» está en la misma tarjeta.

Lo que manda SOMA desde su propio número (`fromMe`) se ignora siempre, salvo un mensaje que
es exactamente un código: n8n solo deja pasar esos, y el backend descarta cualquier otro
mensaje propio sin guardarlo ni cruzarlo con comprobantes.

Para esto n8n manda el chat de origen (`chatJid`, el `remoteJid` del mensaje) en los dos
webhooks y `fromMe` en el de textos. Se agrega con `node backend/scripts/n8n-chat-jid.cjs
respaldo.json parcheado.json` (se puede aplicar sobre un flujo ya parcheado; mismo
procedimiento que los otros parches de n8n: exportar y guardar el respaldo fuera de Git,
parchear, importar, publicar y reiniciar n8n). **Desplegar el backend antes**: uno anterior
rechaza los campos nuevos.

## Al reprocesar («Reintentar») y la reevaluación automática

Solo se respetan el grupo que el socio **eligió** al contestar la pregunta (`group_choice_source = 'answer'`) y un `#grupo:` en el comprobante. Cualquier otro grupo que SOMA dedujo antes se vuelve a calcular con lo que debe en ese momento.

Vale para los dos botones:
- **«Reintentar»** de Revisar Pagos: reproceso completo (`/retry-processing`).
- **«Reintentar»** de Caja: reintento sobre el texto guardado (`/reprocess`, `ReceiptReviewService.retryAutoApply`). Este hasta el 14 dic se quedaba con el grupo deducido la primera vez.

**Reevaluación automática** (`ReceiptReviewService.reevaluatePending`):
- **Cuándo:** cada 15 min, con hora real.
- **Qué comprobantes:** los que están en revisión desde hace menos de 3 días porque el reparto no calzaba (`strategy_not_exact_match`, `ambiguous_exact_match`, `strategy_changed_on_recheck`, `family_link_changed`, `identity_changed`).
- **Qué hace:** vuelve a elegir el grupo y a repartir. Si ahora calza exacto, lo registra por el camino normal, con todas las compuertas.
- **Si sigue sin calzar:** no escribe nada ni avisa a nadie.

**Reenvíos del mismo comprobante** (mismo remitente, N.º, banco y monto):
- Si hay una copia pendiente y la nueva **calza exacto y se registra**, se descarta la vieja («Reemplazado por el reenvío …»).
- Si la nueva no calza, se descarta la nueva, como antes.

Caso real (14 dic 2026):
- Un comprobante de $525 llegó por un grupo de WhatsApp cuando el socio solo tenía cargos en 2027.
- Doce minutos después se generaron las cuotas de su préstamo en 2026, que sumaban justo $525.
- El reenvío por privado calzaba exacto, pero se descartó por «duplicado» de la copia pendiente.
- «Reintentar» lo volvía a mandar a 2027 y terminó registrándose a mano.

Con estos cambios, el reenvío se habría registrado solo, o la reevaluación lo habría registrado en menos de 15 minutos.

## Dónde está

- Pura: `backend/src/receipts/group-choice.ts` (`chooseGroup` con `exactGroupIds`, `pendingFocus`, `groupByAmount`,
  `groupFromText`, `parseGroupAnswer`, `parseLinkCommand`).
- `ReceiptGroupChoiceService` (`resolve`, `exactGroups`, `ask`, `tryAnswer`, `tryLinkCommand`), llamado
  desde `ShadowModeService.processClaimedIntake`, `ReceiptReviewService.retryAutoApply`/`reevaluatePending`
  y `ReceiptsTextWebhookService.ingest`.
- Migración `1789150000000_group-link-code`: el código único y el trigger que lo crea.
- Migración `1789130000000_receipt-group-choice`: `whatsapp_receipt_intakes.chat_jid`,
  `chosen_group_id`, `group_choice_source` (`answer`/`whatsapp_group`/`text`/`exact`/`open`/`pending`/`amount`),
  `whatsapp_text_messages.chat_jid`, `savings_groups.whatsapp_chat_jid` y la tabla
  `receipt_group_questions`.
- Mensaje: `buildReceiptGroupQuestionMessage` (galería de mensajes, «Comprobantes»).
- Pruebas: `group-choice.spec.ts` y, contra Postgres, `test/receipt-group-choice-db.e2e-spec.ts`.
