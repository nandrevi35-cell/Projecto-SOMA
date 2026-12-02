# Meses con atraso (meses fallados)

Norma del grupo desde el ciclo 2027: un socio que se atrasa en varios meses del año queda **para suspender** y la administración decide su suspensión. Decidido con el usuario el 2026-12-01.

## La regla

- **Mes fallado**: en ese mes, la cuota mensual o alguna cuota de préstamo (capital o interés) **no se pagó completa hasta su fecha de vencimiento**. Puede que se haya pagado después, aunque sea un día tarde y con multa, o que siga pendiente con la fecha ya vencida.
- **Un mes es un solo fallo**: si en marzo se atrasan la cuota y el préstamo, cuenta como 1.
- **Se suman en todo el ciclo** (enero a diciembre), sean seguidos o no.
- **Al llegar al límite** (3 por defecto), el socio queda **para suspender**. SOMA **no suspende a nadie**: avisa a la administración, que hace el cierre (cuotas pendientes, intereses, ahorro) y confirma la suspensión desde la pestaña Suspensión.
- **No cuentan**: la gestión, el agasajo, las multas, las actividades extra, el ahorro extra, el interés condonado ni el capital consolidado de un retiro, que no tiene vencimiento propio.

## Configuración

`savings_groups.failed_months_limit` (migración `1789030000000`), entre 0 y 12. **0 apaga el control.**

- Los grupos 2027 en adelante nacen con 3. Los anteriores, como el ciclo 2026, quedaron con 0.
- Se cambia en Configuración del grupo, tarjeta «Meses con atraso» (`FailedMonthsSetting.tsx` → `PUT /charges/group/:id/failed-months/limit`).
- Cada cambio queda en el historial de configuración (sección `failed_months_limit`).

## Cálculo

Nada se guarda: se recalcula desde los cargos (`charges/failed-months.ts`, puro y probado).

- **Cargo pagado**: se compara el día de Ecuador de `paid_at` (la fecha del pago que cerró el cargo) con el de `due_date`. Un pago a las 23:30 del día de vencimiento llega a tiempo; uno a las 00:30 del día siguiente, no.
- **Cargo impago**: se compara con el día de hoy.
- **Cargo pagado sin `paid_at`**: se da por pagado a tiempo. Sin la fecha no se puede afirmar un fallo, y un fallo falso podría terminar en una suspensión.

Como se recalcula, un pago registrado tarde con su fecha real corrige el fallo solo. Por la misma razón, si se borran las cuotas pendientes de un socio (Suspensión → «Eliminar cuotas pendientes»), los fallos de esas cuotas desaparecen.

## Avisos

El servicio es `FailedMonthsService`. Su cron corre todos los días a las 08:45 de Ecuador, con el reloj real (nunca `TimeService`).

- **Al socio**: un WhatsApp por mes fallado, que dice qué cuota, cuándo vencía, si ya la pagó y cuántos meses lleva de cuántos (`buildFailedMonthMessage`). Respeta `notification_mode` igual que los recordatorios. Solo se avisan fallos de los últimos 31 días: si el control se enciende a mitad de año, los fallos viejos se cuentan pero no se avisan de golpe.
- **A la administración** (`ADMIN_WHATSAPP_PHONE`): un aviso por socio y ciclo al llegar al límite (`buildFailedMonthsAdminMessage`).
- **Sin duplicados**: cada aviso tiene su clave en `notification_logs.receipt_key`, así que repetir la corrida nunca envía dos veces lo mismo.
- **Socios suspendidos o liquidados**: no reciben avisos.

## Pantallas

- **Admin, pestaña Suspensión**: arriba, «Meses con atraso» con cada socio que tiene alguno, su franja de 12 meses y la marca «Para suspender». En el detalle del socio aparece cada mes y el porqué (`suspension/FailedMonthsPanel.tsx`, `GET /charges/group/:id/failed-months`).
- **Socio, Inicio**: la tarjeta «Meses con atraso este año» aparece solo si lleva al menos uno, con cuántos le quedan y el detalle de cada mes (`FailedMonthsCard.tsx`, `GET /charges/failed-months/mine/group/:group`, identificado por el JWT).
- **Socio, Grupo**: la regla explicada en «Reglas del grupo».
