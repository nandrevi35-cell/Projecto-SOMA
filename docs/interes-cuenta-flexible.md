# Interés diario de una cuenta de interés flexible

Dentro de **Gestión personal → Interés** se puede activar que SOMA registre, cada día hábil,
el interés de una cuenta de interés flexible como un **ingreso** de la gestión personal, con
el mismo cálculo que hace el banco.

## La fórmula

Deducida de los pagos reales del banco y **verificada contra los 36 pagos** (27/08 – 16/10/2026):
todos exactos al centavo y con el mismo total, **$12,25**. Está fijada como prueba en
`backend/src/personal-management/personal-interest.spec.ts`.

```
interés = REDONDEO_MITAD_ARRIBA( saldo_cierre_del_día × tasa_anual / base_días × días , 2 )
```

- **Saldo de cierre del día:** todos los movimientos de ese día **más el interés ya acreditado**
  en días anteriores: el interés se capitaliza. No incluye el interés del propio día.
- **Días que cubre:** los que hay desde ese día hábil hasta el **siguiente día hábil**. Lunes a
  jueves, 1; viernes, 3 (viernes, sábado y domingo). Un feriado entre semana alarga el pago: el
  jueves 08/10/2026 cubrió 4 días porque el viernes 09/10 fue feriado.
- **Tasa:** se edita la **efectiva anual del tarifario** (4,75 %) y SOMA deriva la nominal con la
  fórmula mensual del Banco Central del Ecuador: `nominal = 12 × ((1 + efectiva)^(1/12) − 1)` =
  **4,6496 %**, sobre 360 días. De las conversiones posibles es la que reproduce los 36 pagos, y
  las demás no: compuesta diaria 33 de 36, la efectiva tratada como nominal 26 (base 365) u 8
  (base 360), la nominal mensual con base 365 solo 24. Está fijado en `personal-interest.spec.ts`.
  Cuando el banco cambie la tasa del tarifario, se escribe la nueva efectiva y la nominal se
  recalcula sola. Ojo: los pagos por sí solos no distinguen 4,6496 % de, por ejemplo, 4,66 %
  (ambos dan 36 de 36); lo que respalda el 4,75 % es que sale de la tasa publicada. El nombre del
  banco (Pichincha, Ahorro Flexible) se dedujo del texto del estado de cuenta y **debe confirmarse**.
- **Redondeo:** al centavo, mitad hacia arriba. Se calcula con enteros (`BigInt`) y no con
  decimales de punto flotante, que fallan justo en los casos de medio centavo.

## Cómo funciona en SOMA

| | |
| --- | --- |
| Cuándo se registra | El banco **entrega** el interés de un día a las **00:30 del día siguiente** (el del lunes, el martes a las 00:30; el del viernes, el sábado a las 00:30) y SOMA lo registra a esa misma hora, con **la fecha del día que cubre** (el pago del viernes lleva fecha de viernes, aunque llegue el sábado). El saldo es el de cierre del día cubierto. |
| Qué crea | Un movimiento de ingreso en la categoría `Intereses` (`created_by = sistema:interes`) y una fila en `personal_interest_accruals` con el saldo, la tasa y los días usados. |
| Si el servidor estuvo caído | Una pasada cada hora recupera los días vencidos. Esos días llevan el capital de los grupos **en vivo** (no se puede reconstruir el de un día pasado), por lo que quedan marcados como **Estimado**. |
| Idempotencia | Un candado por usuario y `UNIQUE (user_id, accrual_on)` impiden duplicar un día aunque corran a la vez el cierre, la recuperación y un reinicio. |
| Desde cuándo | Solo desde la fecha de inicio (por defecto, mañana). No se reconstruye el pasado. |
| Reloj | Siempre el **real**, nunca el reloj simulado: es una escritura contable. |

### Qué saldo es la base

Por defecto: **dinero personal + capital físico de los grupos vinculados** (el «Total bajo
gestión»). El banco calcula sobre todo el saldo de la cuenta, y el dinero de los grupos entra a
la misma cuenta, así que esa base es la que coincide con la del banco. Se puede excluir el
capital de los grupos en los ajustes.

La base de SOMA no es idéntica al saldo real del banco: SOMA registra un comprobante cuando se
asigna, y el banco cuando llega el dinero. Por eso existe la **conciliación**.

### Conciliar con el banco

En el historial, el lápiz de cada día permite escribir el interés que el banco **realmente**
acreditó. El movimiento se ajusta a ese monto y se muestra la diferencia. Como el interés se
capitaliza, ese ajuste también corrige la base de los días siguientes.

## Verificar el primer día

El primer interés se registra a las **00:30 del día siguiente** al de inicio (si empieza el lunes
19, el del lunes aparece el martes 20 a las 00:30, con fecha del lunes). Con un saldo base cercano a
**$4.761**, un día cubre ≈ **$0,61**. Cuando aparezca, compáralo con el estado de cuenta:

- **Coincide** → la base es correcta; no hay nada que hacer.
- **Es menor** → es probable que el banco use un saldo mayor (p. ej. un depósito que SOMA aún no
  tiene asignado). Concilia ese día con el monto del banco.
- **Es muy distinto** → prueba a desactivar o activar «Incluir el capital de los grupos» en los
  ajustes; el interés ya registrado se conserva.

## Modelo predictivo

La pestaña **Interés** incluye una **proyección**: cuánto interés generará el saldo actual en 6, 12
o 24 meses. Funciona aunque el interés aún no esté activado, para ver qué rendiría.

- Usa **la misma regla** que el cálculo real (capitalización diaria, el viernes cubre 3 días, los
  feriados alargan el pago) y corre en el servidor (`GET /personal-management/:userId/interest/projection`),
  no en el navegador, para que no pueda divergir.
- Se verificó contra una **simulación independiente** (Python, decimales exactos): con $4.761,07
  desde el 19/10/2026 da $9,87 el resto de octubre, $16,70 noviembre y $21,08 diciembre, y unos
  **$218,25 en 12 meses**. Esas cifras están fijadas como prueba.
- **Supuestos:** el saldo solo cambia por el interés y por un aporte mensual opcional (que llega el
  primer día de cada mes siguiente); la tasa no cambia; no se consideran gastos ni ingresos futuros.
- Los feriados no cargados no se descuentan: si el horizonte los supera, la respuesta trae
  `approximate: true` y la pantalla lo avisa.

## Feriados bancarios

Tabla `bank_holidays`, editable desde la pestaña Interés. Se cargaron los feriados nacionales
de Ecuador de 2026 y los **seguros** de 2027. Los que se trasladan por decreto (varios de
agosto y noviembre de 2027) **hay que revisarlos y agregarlos** cuando se publiquen: si falta
uno, el pago del día anterior cubre menos días de los que cubrió el banco. Si no hay ningún día
hábil en dos semanas, el cálculo falla con un mensaje claro en vez de adivinar.

## Operación

- Activar, desactivar y ajustes: `PUT /personal-management/:userId/interest`. Desactivarlo
  **conserva** el historial; al reactivarlo no se rellenan los días intermedios.
- Revisar pendientes (botón «Revisar pendientes»): `POST .../interest/run`, solo devenga días
  ya cerrados, nunca el de hoy.
- Si el servicio de interés falla, la pantalla de gestión personal **sigue funcionando** sin
  ese bloque (`interest: null`).
- Tablas: `personal_interest_settings`, `personal_interest_accruals`, `bank_holidays`
  (migraciones `1788100000000_personal-interest` y `1788200000000_personal-interest-effective-rate`, esta última
  ensancha la tasa a 6 decimales: 4,6496 % no cabía en `NUMERIC(7,4)`).
