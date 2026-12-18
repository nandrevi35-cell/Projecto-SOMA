# Fondo del cierre

**Decisión del usuario (15 dic 2026):** al aprobar el cierre, lo que le toca a cada socio pasa a
ser *su fondo*: cuotas ahorradas, agasajo, intereses y, en grupos con bolsas, ahorro extra,
premio y lo cobrado después. La administración puede descontar de ese fondo para pagar valores
pendientes. Cuando transfiere el resto, toca **«Ya le transferí»**, y recién ahí le llega al socio
el mensaje del cierre.

## Dónde

Cierre del ciclo → paso **«Fondo y entregas»**, que solo aparece con el cierre aprobado. La
tarjeta «Fondo de cada socio» (`annual-closeout/CloseoutFundsPanel.tsx`) muestra:
- arriba, en el resumen del grupo: cuánto sigue en los fondos, cuánto se descontó y cuánto ya se
  transfirió;
- por socio:
  - lo que le toca;
  - si todavía debe algo, en rojo («Debe $X»);
  - una barra con tres partes: descontado (dorado), transferido (verde) y lo que sigue en su
    fondo (claro);
  - el saldo, con dos botones: **Descontar** y **Ya le transferí**.

Debajo sigue el historial de entregas. Las cifras son puras, en `lib/closeoutFund.ts`.

## Descontar

`FundDebitModal`: se elige de quién son los valores a pagar. Por defecto son los del propio
socio, pero puede ser cualquier persona del grupo. Después se marcan los valores; salen todos sus
pendientes que se pueden pagar, con su multa al día. Antes de confirmar se ve cuánto se paga y
cuánto le queda en el fondo.

- Se pagan del más antiguo al más nuevo (`charges/closeout-fund.ts`, `planFundDebit`, en
  centavos). Si el fondo no alcanza, el último queda parcial: primero su multa y luego la base.
- **No se pagan cuotas, agasajo ni ahorro extra.** Son ahorro, y el cierre ya congeló lo que le
  toca: pagarlos después de aprobar le haría perder ese dinero al socio.
- Tampoco se paga una gestión ya cubierta con su propio ahorro (`admin_fee_advances` con
  `fee_out`/`agasajo_out`): ese dinero ya se descontó de su cierre.
- **Avisa por WhatsApp al descontar** (decisión del usuario, 18 dic 2026; antes no avisaba):
  - al dueño del fondo, «Descuento de tu cierre»: cuánto se pagó, de quién eran los valores, cuáles y cuánto le queda por recibir;
  - si los valores eran de otra persona, a ella, «Pago registrado»: con lo que le toca en el cierre a quién.

  Detalles:
  - Siguen la regla de `messaging/recipients.ts` y salen después del COMMIT (`notifyFundDebit`).
  - Son idempotentes por `receipt_key = fund-debit:<entrega>:<owner|beneficiary>:<teléfono>`.
  - En el historial de entregas, cada descuento tiene **«Enviar avisos»** (solo el administrador), para uno de antes o para reintentar.
  - Lo descontado también se cuenta en el mensaje de la transferencia final.

### Cómo se registra

`POST /charges/group/:groupId/closeout/:year/fund/debits`, con
`{ userId, beneficiaryUserId?, chargeIds, preview?, idempotencyKey }`. Los valores se listan con
`GET .../fund/charges/:userId`.

En una sola transacción, con el lock del cierre:
1. Un comprobante interno (`vouchers.bank_name = 'Fondo del cierre'`) paga esos cargos con
   `applyVoucherWithClient`: el dinero entra a la caja.
2. Una entrega del cierre con `method = 'fund'`, `voucher_id` y `beneficiary_user_id` (migración
   `1789300000000`): el mismo dinero sale del cierre. Sus componentes (cuotas, interés, agasajo…)
   se reparten con `splitCloseoutPayment`, igual que cualquier entrega.

Por eso:
- **La caja no cambia.** El estado de cuenta muestra las dos filas: «Pago de…» y «Descontado del
  fondo del cierre de…».
- **El libro de integridad sigue igual.**
- **Lo que le falta al socio baja:** la entrega cuenta como pagada.

## Ya le transferí

`TransferDoneModal` registra una transferencia por **todo lo que sigue en su fondo**. Así:
- La **referencia** y el **comprobante** son opcionales. Si se adjunta el comprobante, va con el
  mensaje; si no, el mensaje va solo con texto. Antes, una transferencia exigía comprobante.
- Si el socio todavía debe algo, hay que marcar que igual se le entrega (`debtReviewed`). Lo
  normal es descontarlo antes.
- **«Ver el mensaje que le llegará»** muestra el texto exacto.
- El mensaje (`buildAnnualCloseoutMessage`) incluye:
  - un bloque «De lo que te corresponde se pagaron $X en valores pendientes», con cada valor, y
    los de otra persona bajo «De <nombre>:»;
  - «Te transferimos $Y»;
  - «Hasta hoy recibiste $A y se pagaron $B con tu fondo» si queda saldo, o «✅ Con esto recibiste
    todo».

  La deuda que muestra es la de hoy, no la de la foto del cierre. Está en la galería de mensajes
  como «Cierre anual con descuentos del fondo».

El registro de entregas de antes («Preparar entrega» en el recibo de cada socio, con efectivo u
otro medio y montos parciales) sigue disponible.

## Revertir

Un descuento se revierte desde el historial de entregas, como cualquier entrega:
- **Borra su comprobante interno** (`deleteVoucherWithClient` con `fromCloseoutFund`).
- **Los valores vuelven a quedar pendientes** y el dinero vuelve al fondo.
- **La caja no cambia.**

Ese comprobante no se puede borrar desde el historial de pagos: lo impide
`deleteVoucherWithClient` mientras el descuento siga activo.

## Pruebas

- `closeout-fund.spec.ts`: el orden, los parciales y lo que no se paga.
- `annual-closeout-message.spec.ts`: el mensaje con descuentos y sin comprobante.
- `lib/closeoutFund.test.ts`: la barra y los totales.
- `test/closeout-fund-db.e2e-spec.ts`, contra Postgres real:
  - aprobar;
  - descontar para otra persona, con la caja igual y el libro sin excepciones;
  - el comprobante no se borra por fuera;
  - «Ya le transferí» sin comprobante, con el mensaje correcto;
  - revertir.
