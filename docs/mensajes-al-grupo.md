# Mensajes al grupo de WhatsApp

SOMA escribe en el **chat del grupo de WhatsApp** vinculado al grupo de ahorro (ver
[comprobantes-varios-grupos.md](comprobantes-varios-grupos.md) → «Vincular un grupo de WhatsApp»),
para que todos sepan cómo va la caja. Pedido del usuario el 2026-12-06.

Se enciende por grupo en **Configuración → Avisos y atrasos → «Mensajes al grupo»**. Nace apagado y,
al encenderlo, en **prueba**: cada mensaje le llega al administrador, a su canal de administración
([canal-de-administracion.md](canal-de-administracion.md)) o, si no hay, por privado (`ADMIN_WHATSAPP_PHONE`), marcado «🧪 Prueba», en vez de al grupo. Para que salga al grupo se elige «Al grupo de
WhatsApp» (solo si el chat está vinculado).

## Qué escribe y cuándo

Reloj **real** de Ecuador (nunca el reloj simulado), entre las 8:00 y las 20:00, revisando cada 10 minutos.

| Mensaje | Cuándo | Qué dice |
|---|---|---|
| **Inicio de mes** | Día 1 de cada mes del ciclo, desde las 9:30 | Un saludo para empezar el mes. En **enero**, la bienvenida al ciclo («espero que todo vaya bien»). Si ese día salieron los mensajes privados, dice que cada uno ya recibió lo que tiene pendiente (y en enero, las reglas del grupo si la bienvenida llevaba el PDF) |
| **Resumen de la caja** | El **día siguiente al vencimiento** (`fees.paymentDayOfMonth` + 1; con el 12, el 13), desde las 9:30 | Lo recaudado desde el resumen anterior, por concepto y **sin gestión**; los préstamos entregados en ese período (nombre y monto); el dinero disponible en la caja; y quién **no pagó a tiempo ese mes**, con sus meses con atraso del ciclo («2 meses con atraso de 3 permitidos»), más un párrafo sobre por qué importa pagar a tiempo. Si todos pagaron, los felicita |
| **Préstamo nuevo** | Cuando se crea, en la siguiente revisión | Nombre, monto y lo que queda disponible. Varios a la vez van en un solo mensaje |
| **Actividad nueva** | Cuando se crea una actividad con costo (dinero tomado de la caja) | Nombre, cuánto se tomó y lo que queda disponible |

**Después de los mensajes privados.** El inicio de mes y el resumen esperan a que la corrida diaria
de avisos del grupo haya terminado y a que no quede en la cola ningún mensaje privado de ese grupo de
las últimas horas. Si la cola llegó a su tope de 100 al día y pasó mensajes al día siguiente, el
mensaje al grupo sale después, como mucho 2 días tarde, y nunca dos veces.

**Préstamos y actividades:** se avisan solo los creados desde que se encendió o desde que se pasó de
prueba al grupo (`modules_config.groupChat.since`); nunca se anuncia de golpe lo anterior.

## Reglas de cálculo

- **Recaudado:** suma de `voucher_allocations` de los cargos del grupo, por la fecha del comprobante
  (`vouchers.date`), desde la medianoche de Ecuador del día del resumen anterior hasta la del día del
  resumen. En el primer mes del ciclo cuenta desde siempre (pagos adelantados incluidos). Nunca
  `adminFee`. Las multas van aparte («Multas»), sumando la multa de cada pago y los cargos `fine`.
- **Disponible:** el mismo número que la tarjeta «Capital disponible» (`loadGroupCash`, igual que
  `LoansService.getLiquidity`), nunca negativo.
- **No pagaron a tiempo:** socios activos (ni suspendidos ni liquidados, ni SOMA) que tienen fallado el
  mes del resumen según la regla de [meses-fallados.md](meses-fallados.md); el conteo es el del ciclo.
  Sale aunque el límite de meses con atraso esté en 0 (entonces no dice «de N permitidos»).
- **Nombres:** completos, «Apellidos - Nombres», como en los paneles.

## Dónde está

- Puro: `backend/src/notifications/group-chat.ts` (fechas, recaudado por concepto y los cuatro mensajes),
  con `group-chat.spec.ts`.
- `GroupChatService` (`group-chat.service.ts`, cron `group-chat-messages`) y `GroupChatController`:
  `GET/PUT /groups/:id/group-chat-messages` (`{ enabled, test }`, solo admin).
- Envío: la cola de siempre (`NotificationQueueService`), con el JID del grupo (`…@g.us`) como
  destino; `WhatsAppService` no lo normaliza como teléfono ni lo valida con `whatsappNumbers`.
- Cada mensaje es una fila de `notification_logs` (`subtype` `group_chat_month|summary|loans|activities`)
  con su clave en `receipt_key`: `group-chat:<test|live>:month:<AAAA-MM>`, `…:summary:<AAAA-MM>`,
  `…:loan:<id>`, `…:activity:<id>`. Repetir la corrida no duplica.
- Panel: `frontend/src/components/admin/groups/[slug]/GroupChatMessagesSetting.tsx`, con la vista
  previa de los cuatro mensajes calculada con los datos del grupo.
- Galería de mensajes: categoría «Grupo de WhatsApp».
- Prueba contra Postgres: `backend/test/group-chat-db.e2e-spec.ts`.
