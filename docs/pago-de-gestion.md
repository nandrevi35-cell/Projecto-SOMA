# Pago de la gestión a la administración

La cuota de gestión (`charges.type = 'adminFee'`) cubre los gastos del grupo y le pertenece a la administración. Desde enero de 2027, cada mes sale del grupo y entra como ingreso en la cuenta personal de quien administra. Se decidió el 7 de diciembre de 2026.

## Qué pasa el día del corte

El corte es el **día siguiente al vencimiento** de la gestión (con vencimiento el 12, el corte es el 13). Corre desde las 8:00 de Ecuador, con el reloj real y nunca con el simulado. El cron `admin-fee-payouts` revisa cada 10 minutos entre las 8:00 y las 20:00.

En cada grupo con el pago encendido, SOMA toma todos los cargos de gestión ya vencidos, desde el mes elegido y sin liquidar todavía, y los reúne en una **liquidación** (`admin_fee_payouts`, una por grupo y mes):

1. **Lo que el socio pagó** va completo a la administración.
2. **Lo que el socio no pagó** se cubre con un **anticipo**, en este orden:
   - primero su ahorro de cuota libre,
   - luego su ahorro de agasajo libre,
   - y si tampoco alcanza, lo pone el grupo (Fondo SOMA en los grupos con bolsas, la caja en los que no las tienen).

   En los grupos con bolsas de capital solo se usa dinero **libre**, nunca lo que está prestado. El detalle de cada cargo queda en `admin_fee_payout_items`.
3. **El total sale del grupo** y entra como ingreso en la cuenta personal elegida, en la categoría «Gestión de grupos», con fecha del día del corte en Ecuador.
4. **Avisos por WhatsApp:**
   - A cada socio al que se le cubrió la gestión le llega un aviso que explica de dónde salió el dinero y que la gestión sigue pendiente. Sigue la regla de destinatarios (`notification_mode`) y quien responde por varias personas recibe un solo mensaje.
   - A la administración le llega el resumen del mes.

Un cargo de gestión se liquida **una sola vez**, porque el índice único `admin_fee_payout_items_charge_active` lo garantiza. Por eso repetir el corte no duplica nada.

## La gestión sigue pendiente

Que la gestión se haya cubierto no significa que esté pagada:

- sigue en «Por pagar», sin multa, y le siguen llegando los recordatorios;
- cuando el socio la paga, su ahorro vuelve a quedar completo.

No se guarda ninguna devolución. La vista `admin_fee_advances` calcula el anticipo abierto de cada cargo como **lo que aún falta pagar de esa gestión**, y al pagarla se devuelve en este orden:

1. primero el ahorro de cuota,
2. luego el de agasajo,
3. al final lo que puso el grupo.

Si falta más de lo que se anticipó (por ejemplo, porque se borró un comprobante después del corte), la diferencia la pone el grupo.

Los suspendidos también pagan la gestión de esta manera. «Omitir cuotas pendientes», en la pestaña Suspensión, ya no borra una gestión que se entregó.

## Dónde se ve

| Lugar | Qué muestra |
|---|---|
| Caja → Gestión (modal anual) y Configuración → «Gestión a la administración» | Encendido, cuenta personal, mes de inicio, lo entregado en el año mes a mes (pagado / ahorro / grupo), cada liquidación con el detalle por socio, «Liquidar ahora lo vencido» y «Revertir» |
| Resumen → Capital disponible y Estado de cuenta de la caja | La salida «Gestión de enero 2027 a …» el día del corte (filtro «Gestión») |
| Cuenta personal → Movimientos | El ingreso del mismo monto |
| Panel del socio → Inicio | El ahorro reducido y el texto «−$0.50 cubren tu cuota de gestión pendiente» |
| Panel del socio → Pagos | En la gestión pendiente: «La cubrió tu ahorro: al pagarla, tus $0.50 vuelven a tu ahorro» |

## Cómo cuadra el dinero

- **Caja para prestar** (`loadGroupCash`, también el Fondo SOMA y el resumen del chat): la gestión nunca entra. Se resta el total de los anticipos abiertos, porque es dinero que ya salió hacia la administración y que vuelve cuando el socio paga.
- **Resumen y estado de cuenta:** los pagos de gestión entran con su comprobante, y la liquidación sale el día del corte. Pasado el corte, los dos números son iguales; antes del corte, el Resumen muestra además la gestión del mes que todavía no se entregó.
- **Bolsas de capital:** el anticipo de cuota o de agasajo resta del aporte del socio en esa bolsa (`loadBooks`).
- **Cierre anual:** el ahorro que se devuelve ya viene sin el anticipo. Por eso, en «obligaciones pendientes» no se vuelve a contar la gestión cubierta con ahorro; lo que puso el grupo por el socio sí sigue siendo deuda.
- **Suspensión → cruzar ahorro con deuda:** no usa el ahorro que está cubriendo gestión.
- **Interés de la cuenta personal:** el dinero solo pasa de la caja del grupo (vinculada) a lo personal, así que la base no cambia. Para eso, el grupo 2027 tiene que estar vinculado a la cuenta personal.

## Revertir

«Revertir» pide un motivo, que queda en el historial, y hace tres cosas:

- anula el ingreso personal;
- libera los cargos, de modo que el ahorro tomado vuelve;
- devuelve el total a la caja en el estado de cuenta, con la línea «Reversión: …».

Si el pago sigue encendido, el próximo corte vuelve a liquidar esos meses con los datos de ese momento. Para que no se vuelvan a liquidar, apágalo antes de revertir.

## Integridad

El control nocturno (`LEDGER_INTEGRITY_SQL`) revisa cinco reglas:

| Regla | Qué revisa |
|---|---|
| `liquidacion_gestion_descuadrada` | Cada liquidación suma exactamente sus cargos. |
| `liquidacion_gestion_sin_ingreso` | Si la liquidación no está revertida, su ingreso personal existe, no está anulado, es del mismo monto y está en la cuenta de quien la recibe. |
| `liquidacion_gestion_reversion_incompleta` | Una liquidación se revierte entera, con todos sus cargos. |
| `liquidacion_gestion_cargo_invalido` | Cada cargo liquidado es una gestión del mismo grupo y del mismo socio. |
| `anticipo_gestion_mayor_que_ahorro` | Lo tomado del ahorro y aún no devuelto no supera el ahorro pagado. |

Un cargo de gestión entregado no se puede borrar. Tampoco se puede quitar del grupo a un socio que lo tenga, eliminar su cuenta ni eliminar el grupo.

## Configuración

`modules_config.adminFeePayout = { enabled, recipientUserId, since }`. Se cambia con `PUT /charges/group/:id/admin-fee-payouts/config`, y el guardado general de módulos la conserva.

- **`recipientUserId`:** una cuenta personal activa (`personal_profiles`).
- **`since`:** el primer mes que se liquida; los meses anteriores nunca se tocan. Si nunca se guardó, la pantalla propone el mes en curso (enero si el ciclo todavía no empieza), no enero: encender a mitad de año entregaría de golpe todos los meses pasados. Si al encender (o al mover el inicio) quedan meses ya vencidos sin liquidar, la pantalla pide confirmación nombrándolos (`backfillMonths` en `lib/adminFeePayouts.ts`).

En producción se enciende en el grupo 2027, desde `2027-01`, hacia la cuenta personal de Nixon Andrade.

## Código y pruebas

- **Pruebas con Postgres real:** `test/admin-fee-payout-db.e2e-spec.ts` cubre el corte, los avisos, el estado de cuenta, el pago tardío, la reversión y el orden cuota → agasajo en un grupo sin bolsas.
- **Migración:** `1789230000000_admin-fee-payouts`.
- **Cálculo puro:** `charges/admin-fee-payout.ts`.
- **Textos:** `charges/admin-fee-payout-message.ts`, en la galería de mensajes.
- **Servicio:** `charges/admin-fee-payout.service.ts`.
- **Lecturas compartidas:** `capital/admin-fee-advances.ts`. Mientras la migración no esté aplicada, todo cuenta 0.
