# Multas al Fondo SOMA

Decisión del usuario (16 dic 2026): cada grupo elige a dónde va el dinero de sus multas.

## La opción

Configuración del grupo → **Multas** → «Multas al Fondo SOMA» (`modules_config.finesToSomaFund
{enabled}`, `GET/PUT /charges/group/:groupId/soma-fines`, guardado con `soma.actor_id` para la
auditoría; el guardado general de módulos la conserva). Nace apagada: las multas se quedan en la
caja del grupo, como siempre. A los socios no se les avisa nada.

## Qué cuenta como multa

Todo lo cobrado de multa en el grupo, en el día en que se cobró:

- la multa dentro de un pago: `voucher_allocations.fine_amount` (fecha del comprobante);
- la multa pagada con ahorro: `internal_transfers.fine_amount` (fecha del traspaso);
- un cargo de multa congelada (`type = 'fine'`, Panel de Suspensión): su monto pagado entero.

No se guarda nada aparte: `capital/soma-fines.ts` (`SOMA_FINES_ROWS_SQL`) lo recalcula del libro.
Por eso encenderla cuenta **todas las multas del ciclo**, también las de antes (decisión del
usuario), apagarla las devuelve a la caja y borrar un comprobante saca su multa.

## Sale de la caja del grupo

Encendida, las multas dejan de ser dinero del grupo: no se prestan ni entran al cierre. Las restan:

- `loadGroupCash` (`somaFines`): liquidez para prestar, Fondo SOMA de las bolsas de capital,
  sugerencias de préstamo;
- `getMonthlyMetrics`: `physicalCash` y `somaFinesAllTime`/`somaFinesMonthly`, que la tarjeta
  «Capital disponible» resta mes a mes;
- el estado de cuenta de la caja: la multa que vino en un pago va **pegada debajo de ese pago**
  («Multa al Fondo SOMA · Multa de <socio>», una por comprobante, `parentId` = el pago); la que se
  pagó con el ahorro del socio va sola («Multa de <socio> pagada con su ahorro», una por acción).
  El filtro «Gestión y SOMA» trae el pago con su multa. `test/soma-fines-db.e2e-spec.ts` comprueba
  que cada mes cierra igual que la tarjeta.

En un grupo con bolsas de capital las multas ya eran del Fondo SOMA del grupo (efectivo − bolsas
libres); con la opción salen también de ahí y se ven en la gestión personal.

## Gestión personal

El total bajo gestión del administrador se separa en **Dinero propio**, **Grupos gestionados**
(caja de los grupos vinculados, ya sin multas) y **Fondos de SOMA** (Σ multas de los grupos
vinculados con la opción). El total no cambia: el dinero sigue en la misma cuenta, así que la base
del interés de la cuenta flexible incluye los Fondos de SOMA (`PersonalInterestService.linkedCapital`).
«Grupos vinculados» muestra el Fondo SOMA de cada grupo.

La pestaña **Fondos de SOMA** (solo cuando hay multas en el fondo; también se abre tocando el
monto en el resumen) es su estado de cuenta: el saldo del fondo en el tiempo, de dónde vino
(multa de cuota, de agasajo, de préstamo, fijada al suspender; cuánto se pagó con ahorro) y cada
multa como un ingreso, por mes, con el socio (nombre completo), el grupo y el saldo que dejó.
Viene en `soma_fund_movements` del panel personal (`listSomaFineMovements`), ordenado y acumulado
en centavos en el backend. No son movimientos personales: no cambian el dinero propio.

## «Movimientos»: toda la cuenta del banco

Con grupos vinculados, «Movimientos» es el estado de cuenta de **toda la cuenta del banco**, como
lo ve el banco (decisión del usuario, 2026-12-16): los movimientos propios y cada entrada y salida
de la caja de cada grupo vinculado (pagos de los socios con su nombre completo, préstamos, salidas,
gestión, cierre), con la etiqueta del grupo y el saldo de la cuenta que dejó (dinero propio + caja
de los grupos + Fondos de SOMA = el «Total bajo gestión»). Debajo de cada pago va su multa: «De este
pago, $X de multa → Fondos de SOMA». Esa multa es un traspaso dentro de la misma cuenta: se ve, pero
no mueve el saldo ni cuenta como entrada o salida. El filtro «Grupos» deja solo lo de los grupos.

Lo arma el backend (`personal-management/account-statement.ts`, puro, en centavos) con los
movimientos personales y `CashStatementService.allEntries` de cada grupo (toda su historia, la
multa pegada a su pago), y llega en `account_statement` del panel (`null` sin grupos vinculados:
entonces el estado de cuenta personal ya es el de la cuenta). El **Resumen** usa lo mismo: «Últimos
movimientos» lista los de toda la cuenta (pagos de los grupos incluidos) con el saldo real de la
cuenta, y la gráfica del saldo es la de toda la cuenta de los últimos seis meses
(`account_statement.history`), no solo la del dinero propio.
