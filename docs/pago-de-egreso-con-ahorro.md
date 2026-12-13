# Pagar un egreso no oficial con el ahorro de un socio

Decisión del usuario, 2026-12-13. Caso real: al egreso de «Jona» del 12/09/2026 ($400) le faltaban
$90, y en diciembre se pagan con el ahorro que Jona ya tiene en el grupo.

## Qué hace

En **Detalle de Capital → Pagar** (el pago por persona), el admin elige **«Con su ahorro»** y el
socio que paga. El abono se reparte entre los egresos pendientes igual que un pago normal (el más
antiguo primero) y queda en `liquidity_movement_payments` con `savings_user_id` = ese socio.

- **El egreso queda pagado** (`liquidity_movements.paid_amount` sube como siempre).
- **No entra dinero a la caja**: el ahorro del socio ya estaba en la caja y el egreso ya lo había
  reservado. `loadGroupCash`, la tarjeta «Capital disponible» (`getMonthlyMetrics`), el estado de
  cuenta y el neto mensual excluyen esos abonos.
- **El cierre del ciclo le entrega menos**: `draftMembers` resta lo usado de su ahorro de cuota
  (`feeRefund`) y lo informa en `savingsUsed`; el recibo del socio en «Cierre del ciclo» lo explica.
  Así, lo que queda en caja alcanza justo para lo que se entrega.
- **El interés no cambia**: solo se permite desde diciembre del ciclo (hora de Ecuador, reloj real),
  cuando ese ahorro ya no pesa en el reparto. `feeContributions` no se toca.
- **No se usa dos veces el mismo ahorro**: el disponible es la base pagada de sus cuotas (menos
  traspasos de la suspensión) menos la gestión cubierta con su ahorro (`admin_fee_advances`) menos lo
  ya usado en egresos. La suspensión (`settleMemberSavings`) y el pago de gestión
  (`availableSavings`) también restan lo usado. Solo ahorro de **cuota**: el agasajo se gasta en el
  agasajo.

## Límites

- No con el cierre **aprobado** (sus montos están congelados) ni en grupos con **bolsas de capital**
  (ahí el ahorro puede estar prestado; habría que hacerlo por las bolsas).
- No más de lo pendiente de los egresos ni más del ahorro disponible del socio.
- Todo bajo `pg_advisory_xact_lock(hashtext('capital:'+groupId))`, como cualquier escritura que
  mueve ahorro o caja.

## Deshacer

Cada abono con ahorro aparece en la fila del egreso («$90 pagados con el ahorro de …») con
**Deshacer** (`DELETE /groups/liquidity/savings-payments/:id`): borra el abono, baja `paid_amount` y
el ahorro vuelve al socio. No se puede con el cierre aprobado. Borrar el egreso entero también
borra sus abonos (cascada), y el ahorro vuelve.

## Piezas

- Migración `1789260000000_liquidity-savings-payments` (`savings_user_id`, `created_by`; nula, se
  puede aplicar antes del deploy).
- Backend: `groups/liquidity-savings.ts` (reglas puras), `groups/liquidity-savings.service.ts`,
  `capital/liquidity-savings-used.ts` (lo usado por socio). Rutas: `GET /groups/:id/liquidity/savings-sources`,
  `POST /groups/:id/liquidity/movements/pay-with-savings`, `DELETE /groups/liquidity/savings-payments/:paymentId`.
- Frontend: `liquidity/PayPersonPanel.tsx` («¿Con qué paga?»), `LiquidityDetailModal.tsx`,
  `liquiditySavingsPaymentPayload` en `lib/apiPayloads.ts`.
- Pruebas: `groups/liquidity-savings.spec.ts`, `test/liquidity-savings-db.e2e-spec.ts` (Postgres real:
  caja y tarjeta iguales antes y después, cierre −$90, libro sin excepciones, deshacer).
