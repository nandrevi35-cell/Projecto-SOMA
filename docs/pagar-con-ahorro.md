# Pagar con ahorro desde el panel de pago

**Decisión del usuario (15 dic 2026):** en diciembre, los valores pendientes de caja de un socio (cuotas, gestión, agasajo, préstamo, multas) se pueden pagar con el ahorro de cuota de él mismo o de otra persona del grupo, desde el mismo panel donde se registra un pago. Es el complemento de `docs/pago-de-egreso-con-ahorro.md`, que hace lo mismo con los egresos no oficiales.

## Dónde

**Caja** → el socio → panel de pago. Junto a «Subir comprobante» aparece **«Pagar con ahorro»**, y se abre un diálogo para:
1. Elegir **de quién es el ahorro**. Por defecto, el propio socio; puede ser cualquier persona del grupo.
2. Marcar **qué se paga**. Salen todos sus valores pendientes, del más antiguo al más nuevo, y se pagan en ese orden.
3. Revisar la **vista previa** antes de confirmar: ahorro disponible, lo elegido con multas al día, y cuánto se paga. Si no alcanza para todo, el último cargo queda parcial.

El botón solo aparece cuando hoy se puede: `GET /charges/group/:groupId/pay-with-savings/status`.

## Reglas

Son las mismas de pagar un egreso con ahorro (`savingsPaymentBlocker`):
- **Solo desde diciembre del ciclo,** en hora de Ecuador y con el reloj real. Antes, ese ahorro todavía pesa en el reparto del interés.
- **Nunca con el cierre aprobado** (sus montos están congelados). Con el cierre aprobado se usa el fondo del cierre (`docs/fondo-del-cierre.md`): ahí sí se puede pagar con todo lo que le toca, intereses y agasajo incluidos.
- **No en grupos con bolsas de capital** (2027+): ahí el ahorro puede estar prestado.
- **Solo ahorro de cuota.** El agasajo se gasta en el agasajo.
- **No se usa dos veces el mismo ahorro.** Se descuenta la gestión ya cubierta con ese ahorro y lo usado en egresos no oficiales.

## Cómo se registra

Es el mismo traspaso que «Liquidar con ahorro» de la Suspensión: `ChargesSuspensionService.payWithSavings` llama a `settleMemberSavings`, con dos restricciones nuevas:
- `sourceUserIds`: solo el ahorro de la persona elegida;
- `sourceTypes: ['fee']`: solo ahorro de cuota.

Así:
- **El cargo del socio queda pagado** y cada parte queda en `internal_transfers`. Los comprobantes originales del ahorro no se tocan.
- **No entra efectivo a la caja:** el ahorro ya estaba ahí. La caja, la tarjeta «Capital disponible» y el libro de integridad no cambian.
- **El cierre le devuelve menos a quien puso el ahorro** (`feeRefund`).
- **Los aportes del reparto del interés no cambian.** Se calculan con los comprobantes originales. El interés de préstamo pagado así sí cuenta como interés cobrado.

## Avisos por WhatsApp

Se agregaron el mismo día, a pedido del usuario: el primer pago real (una socia, con el ahorro de otro socio) no avisó a nadie.

Al confirmar, SOMA manda dos avisos. Los dos siguen la regla de `messaging/recipients.ts`, así que si alguien tiene jefe de familia, le llega a él:
- **Al socio, «Pago registrado»:** cuánto se pagó, con el ahorro de quién y qué valores (concepto y mes). Si le queda algo pendiente, cuánto; si no, «Ya no tienes nada más por pagar en este grupo».
- **A quien puso el ahorro, «Se usó tu ahorro»:** cuánto se tomó, para quién, y que se descuenta de lo que se le devuelve en el cierre. Si el ahorro es del mismo socio, este no sale: el primero ya lo dice.

Detalles:
- Los textos son puros: `charges/savings-payment-message.ts`. Están en la galería de mensajes, en la categoría «Pagos».
- Cada aviso se registra una sola vez (`receipt_key = savings-pay:<acción>:<member|payer>:<teléfono>`).
- En el panel de pago del socio (Caja), la sección **«Pagado con ahorro»** lista cada pago con ahorro: cuánto, con el ahorro de quién, **«Enviar avisos»** (`POST /charges/actions/:actionId/notify-savings-payment`) y **«Deshacer»**. «Enviar avisos» sirve para un pago hecho antes de esto o para reintentar, y nunca repite un aviso ya enviado. Al principio estuvo en la pestaña Suspensión, pero no es un caso de suspensión (pedido del usuario).
- Un pago deshecho no se avisa.

## Deshacer

Desde la sección **«Pagado con ahorro»** de su panel de pago en Caja, con **Deshacer** (todo o nada, como cualquier liquidación). También aparece en el historial general de acciones del socio (pestaña Suspensión) como «Pagó con ahorro».

## Piezas

- Backend:
  - `charges-suspension.service.ts`: `payWithSavings`, `payWithSavingsBlocker`, y las opciones `sourceUserIds` y `sourceTypes`.
  - `PayWithSavingsDto`.
  - Rutas: `POST /charges/group/:groupId/member/:userId/pay-with-savings` (`{ sourceUserId, chargeIds, preview? }`) y `GET .../pay-with-savings/status`.
- Frontend:
  - `member-payment/PayWithSavingsDialog.tsx`.
  - El botón en `PaymentPanelHeader`.
  - `payWithSavingsPayload` en `lib/apiPayloads.ts`.
- Prueba contra Postgres real: `test/pay-with-savings-db.e2e-spec.ts`. Cubre:
  - antes de diciembre no se puede;
  - la vista previa no mueve nada;
  - con el ahorro de otra persona: caja igual, cierre −$20 para quien pagó, libro sin excepciones;
  - con su propio ahorro;
  - deshacer.
