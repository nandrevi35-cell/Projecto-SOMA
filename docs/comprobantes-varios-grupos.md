# Comprobantes de alguien que está en dos grupos

Un mismo teléfono puede estar en más de un grupo de ahorro: alguien que sigue en el grupo
2026 y ya entró al 2027, o el responsable de SOMA que es socio de otro grupo
(docs/soma-socio.md). Antes, un comprobante de ese teléfono quedaba sin socio («ambiguo») y
solo se resolvía a mano en Revisar Pagos. Ahora SOMA elige el grupo así, en este orden, y
**nunca adivina**:

1. **`#grupo:<código>` en el texto de la foto**, si está (lo que ya existía).
2. **La respuesta del socio a la pregunta de SOMA** (ver abajo).
3. **El grupo de WhatsApp por donde llegó**, si está vinculado a uno de sus grupos.
4. **Lo que escribió** junto al comprobante o en un mensaje cercano (±20 min): el año del
   ciclo («cuota de enero 2027»), el código o el nombre completo del grupo, o «a nombre de
   SOMA» / «de parte de SOMA». Solo cuenta si coincide con UN grupo; «el pago de soma» no
   cuenta (SOMA suele ser la caja).
5. Si nada alcanza: **SOMA le pregunta por WhatsApp**, una sola vez por comprobante,
   «¿Para qué grupo es este pago?» con las opciones numeradas (la de SOMA dice «a nombre de
   SOMA»). Se responde con el número, el año o «SOMA». La respuesta vale 3 días y reprocesa el
   comprobante entero: elige el socio, los cargos e intenta registrarlo solo como cualquier
   otro. Mientras tanto queda en Revisar Pagos como siempre.

Un texto que llega cerca de un comprobante todavía sin grupo también lo reprocesa entero
(antes solo se reintentaba si el comprobante ya tenía socio).

## Vincular un grupo de WhatsApp

Desde el número del administrador (`ADMIN_WHATSAPP_PHONE`), escribir **dentro del grupo de
WhatsApp**: `vincular 2027` (o el código del grupo, si hay más de uno de ese año). SOMA
confirma por privado. Desde entonces, lo que llegue por ese chat va a ese grupo de ahorro.
Configuración del grupo → «Grupo de WhatsApp» muestra si está vinculado, cuántos
comprobantes llegaron por ahí y permite desvincularlo. Un chat se vincula a un solo grupo.

Para esto n8n manda el chat de origen (`chatJid`, el `remoteJid` del mensaje) en los dos
webhooks. Se agrega con `node backend/scripts/n8n-chat-jid.cjs respaldo.json parcheado.json`
(mismo procedimiento que los otros parches de n8n: exportar y guardar el respaldo fuera de
Git, parchear, importar, publicar y reiniciar n8n). **Desplegar el backend antes**: uno
anterior rechaza el campo nuevo.

## Dónde está

- Pura: `backend/src/receipts/group-choice.ts` (`chooseGroup`, `groupFromText`,
  `parseGroupAnswer`, `parseLinkCommand`).
- `ReceiptGroupChoiceService` (`resolve`, `ask`, `tryAnswer`, `tryLinkCommand`), llamado
  desde `ShadowModeService.processClaimedIntake` y `ReceiptsTextWebhookService.ingest`.
- Migración `1789130000000_receipt-group-choice`: `whatsapp_receipt_intakes.chat_jid`,
  `chosen_group_id`, `group_choice_source` (`answer`/`whatsapp_group`/`text`),
  `whatsapp_text_messages.chat_jid`, `savings_groups.whatsapp_chat_jid` y la tabla
  `receipt_group_questions`.
- Mensaje: `buildReceiptGroupQuestionMessage` (galería de mensajes, «Comprobantes»).
- Pruebas: `group-choice.spec.ts` y, contra Postgres, `test/receipt-group-choice-db.e2e-spec.ts`.
