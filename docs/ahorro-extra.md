# Ahorro extra y bolsas de capital

> Estado: **diseño aprobado por el usuario el 2026-11-25. El motor (backend) de la fase 1 está programado y
> probado** (§8); faltan las pantallas, que se diseñan nuevas para 2027, y las fases 2 y 3. Aplica a los
> grupos del ciclo **2027 en adelante**; los grupos 2026 y anteriores cierran exactamente como hoy.

## 1. Qué problema resuelve

Hoy el ahorro de un socio son sus cuotas (`fee`) y su agasajo, todo el dinero de la caja se presta sin
distinguir de quién es, y en diciembre el interés del año se reparte entre cuotas y agasajo según lo
aportado (sin importar *cuándo* entró el dinero), con la regla del 65 % y el bono.

Queremos que cualquier socio pueda **depositar dinero extra** que **gane interés según lo que realmente
financió**, y que pueda **retirarlo con una solicitud**. Para eso cada dólar de la caja tiene que saber de
quién es y en qué está trabajando: eso son las **bolsas de capital**.

El capital trabaja de dos formas, y las dos se tratan igual:

- **Préstamos** a socios: el capital vuelve con las cuotas y la ganancia es el interés.
- **Actividades extra** (comprar un chancho y venderlo por libras, una rifa con premio comprado…): son
  **inversiones del grupo**, como un préstamo que se hace el propio sistema. El costo se financia con las
  bolsas, el capital vuelve con las ventas y lo que se gana se reparte como interés entre quienes lo
  financiaron (§2.8). Hoy la ganancia de una actividad se queda en la caja sin dueño y no entra al reparto
  de diciembre.

## 2. Reglas de negocio (acordadas)

### 2.1 Las bolsas

Cada socio tiene tres bolsas, y cada bolsa tiene una parte **libre** (efectivo en caja) y una parte
**prestada** (dentro de préstamos que aún se están pagando):

| Bolsa | Qué entra |
|---|---|
| **Cuota** | Lo pagado de sus cuotas mensuales (sin multas) + lo que le devuelven los préstamos que financió con esta bolsa (capital e interés) |
| **Agasajo** | Lo pagado de su agasajo (sin multas) + lo que le devuelven los préstamos financiados con esta bolsa |
| **Extra** | Sus depósitos de ahorro extra − sus retiros entregados + lo que le devuelven los préstamos financiados con esta bolsa |

Además existe el **Fondo SOMA**: todo el efectivo de la caja que no es de ninguna bolsa — multas (de préstamos,
cuotas y actividades), ganancia de actividades sin costo, movimientos de liquidez. No se reparte; lo gestiona
el admin. Se calcula como `efectivo en caja − Σ bolsas libres`.

**El interés se queda en la bolsa que lo ganó** y vuelve a prestarse (interés compuesto natural). Durante el
año es capital de trabajo del socio; en diciembre se aplican las normas del grupo (§2.6).

### 2.2 Cómo se financia un préstamo

Al entregar un préstamo de monto **M**, el sistema lo reparte entre las bolsas **libres** de todos los socios
(**incluido quien lo pide**: decisión del usuario), buscando estas metas configurables por grupo:

- **25 % ahorro extra / 75 % grupo** (`targetExtraPercent`).
- La parte del grupo, **50 % cuota / 50 % agasajo** (`targetAgasajoPercent`).

Las metas no son rígidas. Orden de cálculo, en centavos:

1. Extra pone `min(25 % de M, extra libre total)`. Si nadie tiene extra libre, el grupo financia el 100 %.
2. El resto (grupo) busca 50/50: agasajo pone `min(meta, agasajo libre)`, cuota completa lo que falte; si la
   cuota no alcanza, el agasajo completa con lo que le quede.
3. Si cuota + agasajo no alcanzan, el extra pone más del 25 %, hasta donde tenga.
4. Si aún falta, lo pone el **Fondo SOMA** (puede quedar negativo: igual que hoy, la falta de liquidez solo se
   avisa, nunca bloquea el préstamo).

**Dentro de cada bolsa, cada socio pone en proporción a lo que tiene libre** (mayor resto, el centavo sobrante
se asigna de forma determinista). Así cada dólar libre gana exactamente lo mismo que cualquier otro en ese
préstamo, y quien no pagó agasajo simplemente no financia con esa bolsa: su parte la ponen (y la ganan) los
demás, sin regla especial.

El resultado queda **congelado por préstamo** (tabla `capital_fundings`): esos porcentajes repartirán todo lo
que pague el deudor, aunque después alguien deposite o retire.

**Las actividades extra se financian con exactamente la misma regla** (mismas metas, mismo reparto
proporcional), con la diferencia de que no hay "quien pide": financian todos los que tengan dinero libre.

### 2.3 Qué pasa cuando el deudor paga

Cada pago de capital e interés de un préstamo vuelve a quienes lo financiaron, con sus porcentajes, a la
misma bolsa de la que salió. Las **multas** de ese pago van al **Fondo SOMA** (no son interés y no se
reparten, como hoy). Si el interés se condona (Suspensión), cada financiador pierde su parte de lo condonado;
al reestructurar, los porcentajes no cambian.

Los centavos se calculan sobre lo acumulado por préstamo y se redondean una sola vez (mayor resto), nunca mes
a mes.

### 2.4 Depósitos de ahorro extra

- **Mínimo $20**, sin tope. Se reciben **hasta noviembre** (en diciembre ya no hay préstamos). El admin puede
  **pausar** los depósitos del grupo si sobra mucho dinero sin prestar.
- Los registra el admin con su comprobante, **o se registran solos** si el socio envía el comprobante por
  WhatsApp diciendo explícitamente que es ahorro extra (§4.4, fase 2).
- Empiezan a financiar desde el siguiente préstamo que se entregue.

### 2.5 Retiros

- El socio lo **solicita** desde su Resumen; el admin aprueba o rechaza (como las solicitudes de préstamo).
- Se entrega el **siguiente día de corte** (día de pago del grupo, normalmente el 15). SOMA no mueve dinero: el
  admin registra la entrega.
- Si pide más de lo que tiene libre: recibe lo libre en el corte, y el resto queda **en espera**: mientras haya
  un retiro en espera, su bolsa extra **no financia préstamos nuevos**, así lo que le devuelvan los préstamos
  se va acumulando libre y se le entrega en los siguientes cortes.
- Se puede retirar también el interés ganado por el extra (es parte de la bolsa).

### 2.6 Cierre de diciembre (ciclo 2027+)

- **Cuota y agasajo**: el interés que cada socio ganó con esas bolsas durante el año — de préstamos **y de
  actividades** — es su **interés atribuido**; sobre él se aplican las normas actuales del grupo — umbral (65 % por defecto), bono (10 %),
  retención a suspendidos — todas editables por grupo. Se devuelve el capital aportado como hoy.
- **Extra**: se entrega **completo**, depósitos − retiros + todo el interés ganado, **sin** regla del 65 %
  (solo aporta al fondo de premios, §2.9, igual que las demás bolsas).
- **Fondo SOMA**: no se reparte.

Orden del cálculo en diciembre: (1) interés ganado por cada bolsa en el año, de préstamos y actividades →
(2) se separa el **fondo de premios** (§2.9) → (3) con lo que queda, cuota y agasajo aplican umbral, bono y
retención; el extra se entrega completo → (4) los premios se entregan completos a los premiados.

### 2.7 Préstamos que no se pagan

La pérdida la asumen **quienes lo financiaron**, con sus porcentajes (cuota, agasajo o extra). En el cierre,
lo que aún está prestado en un préstamo impago aparece como **por cobrar** en la bolsa de cada financiador. El
admin puede decidir **cubrir esa pérdida con el Fondo SOMA** (fase 3). Lo mismo vale para una actividad que
pierde dinero o cuyas ventas no se cobran.

### 2.8 Actividades extra: inversiones del grupo

Una actividad es un negocio del grupo: se **invierte** un costo (el chancho, el premio de la rifa), se **vende**
(hoy, por unidades asignadas a socios, cada uno con su cargo `extra_activity`) y se **cobra** en el plazo de la
actividad.

1. **Al crear la actividad**, su costo (`investment_cost`) se financia con las bolsas libres con la regla de
   §2.2 y queda congelado en `capital_fundings`, igual que un préstamo. El admin ve antes cómo se financiará y
   cuánto se espera ganar (ventas − costo).
2. **Cada venta cobrada** (lo pagado de los cargos de la actividad, sin multas) vuelve a los financiadores con
   sus porcentajes y a su misma bolsa, **primero como capital** hasta recuperar el costo completo, y **después
   como ganancia** (interés). Así, si la actividad sale mal, lo primero que se pierde es la ganancia, no el
   capital.
3. **Si la actividad pierde** (se vende por menos de lo que costó, o hay ventas que nunca se cobran), cada
   financiador pierde en proporción a lo que puso (§2.7). Las ventas se cobran dentro del ciclo, así que en
   diciembre ya se sabe el resultado.
4. **Multas** de los cargos de la actividad → Fondo SOMA, como las de préstamos.
5. **Actividad sin costo** (p. ej. una rifa con premio donado): no se usó capital de nadie, así que no hay
   financiadores; su ganancia va al **Fondo SOMA**.
6. **Ventas a personas de fuera del grupo**: hoy no se pueden registrar (solo hay cargos a socios). Se agrega
   un registro de "venta externa" a la actividad, con monto, fecha y comprobante, que entra a caja y se reparte
   igual que una venta a un socio.

Ejemplo numérico en §6.2.

### 2.9 Premios por buen desempeño (decidido el 2026-11-26)

Quien más préstamos pagó generó más interés para todos; el grupo puede premiarlo con una parte del interés.

- **Porcentaje** (`rewardPercent` en las normas anuales del grupo, junto al umbral y al bono; 0 % = sin
  premios). Se fija **a inicio de año** y se anuncia, pero se puede **modificar hasta que se apruebe el
  cierre** (mismo mecanismo que las demás normas: cada cambio queda en el historial de configuración y nada se
  edita después de congelar). Solo grupos 2027+.
- **De dónde sale**: el fondo de premios es `rewardPercent` × el interés total del año. Cada bolsa que ganó
  interés aporta **el mismo porcentaje de lo que ganó** — cuota, agasajo, **extra incluido** (decisión del
  usuario: el extra se entrega completo salvo este aporte, y hay que avisarlo desde el inicio) y lo que ganó el
  Fondo SOMA como financiador. Se reparte con mayor resto: los aportes suman exacto el fondo.
- **A quién**: el sistema muestra un ranking (interés pagado en el año, número y monto de préstamos,
  puntualidad: cuotas a tiempo y multas) y **el admin marca a quién premiar**. Avisa, sin bloquear, si marca a
  alguien con deuda vencida al cierre o suspendido.
- **Cómo dividirlo** (el admin elige): en proporción al **interés que pagó** cada premiado (recomendado), en
  **partes iguales**, o **a mano** por porcentaje (suma 100 %) o por monto (suma exacto el fondo).
- **Entrega**: el premio va completo al premiado, fuera de la regla del 65 %. El recibo de cierre de cada socio
  muestra "Aporte al fondo de premios: −$X" y el del premiado "Premio por buen desempeño: +$Y" con el motivo.
- **Se congela** con el cierre: porcentaje, premiados, modo y montos.

Ejemplo: interés del año $1.000, premio 10 % → fondo $100; quien ganó $80 aporta $8. Premiados Diego (pagó $300
de interés) y Carla ($150): proporcional 66,67 / 33,33 · partes iguales 50 / 50 · a mano 70/30 → 70 / 30.

Implementado ya (2026-11-26): el campo `rewardPercent` en las normas (migración
`1788910000000_annual-policy-reward`, editable en "Reparto y cierre anual" para grupos 2027+) y el cálculo puro
(`backend/src/capital/performance-rewards.ts`: fondo, aportes por bolsa, ranking y los cuatro modos de
reparto). Falta conectarlo al cierre anual (fase 3).

## 3. Modelo de datos

### 3.1 Depósitos: un cargo `extra_savings` pagado con comprobante

Un depósito es un cargo `type = 'extra_savings'` del periodo del depósito, creado y pagado en la misma
transacción con un comprobante normal (`vouchers` + `voucher_allocations`). Por la restricción
`UNIQUE (group_id, user_id, period, type)`, un segundo depósito del mismo mes **suma** al cargo del mes
(`amount += depósito`) y se asigna con su propio comprobante; cada comprobante es un depósito.

Por qué así y no una tabla aparte: hereda gratis la detección de comprobantes duplicados, la imagen del
comprobante, Revisar Pagos, el feed de eventos, la liquidez (`voucher_allocations` con `type != 'adminFee'`),
la reversión de comprobantes y **todas las reglas de `LEDGER_INTEGRITY_SQL`** sin cambiarlas. El cargo nunca
está `pending`, así que nunca genera multa ni recordatorio; igual se excluye explícitamente en
`checkOverdue`, notificaciones y listados de deuda.

**Borrar un comprobante de depósito** se rechaza si la bolsa extra del socio no tiene libre al menos ese monto
(ya está prestado).

### 3.2 Tablas nuevas (una migración)

```sql
-- Cómo quedó financiado cada préstamo o actividad. Se escribe al crearlo, nunca se modifica.
CREATE TABLE capital_fundings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
  loan_id uuid REFERENCES loans(id) ON DELETE CASCADE,
  activity_id uuid REFERENCES extra_activities(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id),          -- NULL = Fondo SOMA
  bucket varchar(10) NOT NULL CHECK (bucket IN ('fee','agasajo','extra','soma')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  CHECK ((loan_id IS NULL) <> (activity_id IS NULL)),   -- exactamente uno
  CHECK ((bucket = 'soma') = (user_id IS NULL))
);
-- Únicos parciales: (loan_id, user_id, bucket) y (activity_id, user_id, bucket), NULLS NOT DISTINCT.

-- Ventas de una actividad a personas de fuera del grupo (entran a caja como venta de la actividad).
CREATE TABLE extra_activity_sales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_id uuid NOT NULL REFERENCES extra_activities(id),
  group_id uuid NOT NULL REFERENCES savings_groups(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  sold_at timestamptz NOT NULL,
  buyer_note text, proof_url text, idempotency_key text UNIQUE,
  created_by text, created_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz, reversed_reason text   -- se revierte, nunca se borra
);

-- Solicitudes de retiro de ahorro extra.
CREATE TABLE extra_savings_withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES savings_groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  requested_amount numeric(12,2) NOT NULL CHECK (requested_amount > 0),
  status varchar(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','delivered','rejected','cancelled')),
  reason text, decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz, decided_by text
);
-- Una sola solicitud abierta (pending/approved) por socio y grupo.

-- Entregas (una solicitud aprobada puede entregarse en varios cortes).
CREATE TABLE extra_savings_withdrawal_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  withdrawal_id uuid NOT NULL REFERENCES extra_savings_withdrawals(id),
  group_id uuid NOT NULL, user_id uuid NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  delivered_at timestamptz NOT NULL DEFAULT now(),
  method varchar(10) NOT NULL CHECK (method IN ('cash','transfer','other')),
  reference text, idempotency_key text UNIQUE, created_by text
);
```

Configuración del grupo en `modules_config.extraSavings`:
`{ enabled, targetExtraPercent: 25, targetAgasajoPercent: 50, minDeposit: 20, lastDepositMonth: 11, depositsPaused: false }`.

Las bolsas se activan solo si `cycle_year >= 2027` (constante `CAPITAL_BOOKS_FROM_YEAR`).

### 3.3 Las bolsas no se guardan, se calculan

Los saldos de las bolsas son una función de hechos ya registrados, así que se calculan en vivo (pura, en
centavos, en `charges/capital-books.ts`) y no pueden desincronizarse:

```
aportado(socio, bolsa)   = cuota/agasajo: Σ base pagada (voucher_allocations − multa) − traspasos internos salientes
                           extra: Σ base pagada de cargos extra_savings − Σ entregas de retiro
financiado(socio, bolsa) = Σ capital_fundings (préstamos y actividades)
devuelto(socio, bolsa)   = por préstamo, capital pagado e interés pagado (sin multa, incluidos traspasos
                           internos) repartidos con mayor resto según sus capital_fundings
                         + por actividad, cobrado = Σ base pagada de sus cargos extra_activity (sin multa,
                           incluidos traspasos) + ventas externas no revertidas;
                           capital = min(cobrado, costo), ganancia = max(0, cobrado − costo),
                           cada uno repartido con mayor resto según sus capital_fundings
libre    = aportado − financiado + devuelto(capital) + devuelto(interés)
prestado = financiado − devuelto(capital)
ganado   = devuelto(interés)
```

Fondo SOMA libre = efectivo en caja (`getLiquidity`) − Σ libres de todas las bolsas.

Lo único congelado son los `capital_fundings`, que se calculan con las bolsas del momento dentro de la
transacción que crea el préstamo o la actividad, bajo un `pg_advisory_xact_lock` por grupo
(`capital:<groupId>`) que también toman depósitos, entregas de retiro y borrado de comprobantes de depósito.

Una actividad con costo 0 no tiene `capital_fundings`; todo lo que cobre es ganancia del Fondo SOMA (cae solo
en la resta `efectivo − Σ libres`, sin regla especial).

## 4. Backend

### 4.1 Módulo y servicios (`backend/src/capital/`)

- `capital-funding.ts` (puro): `planCapitalFunding(amountCents, libres, metas, excluidosPorRetiro)` → filas de
  `capital_fundings`, el mismo para préstamos y actividades. Con spec que cubra: 75/25 exacto, sin extra,
  extra insuficiente, agasajo agotado, cuota agotada, Fondo SOMA, socio sin agasajo, proporción y centavos.
- `capital-books.ts` (puro): saldos de bolsas a partir de filas crudas, incluida la regla "primero capital,
  después ganancia" de las actividades. Spec con los ejemplos numéricos de este documento (§6).
- `group-cash.ts`: la fórmula única del efectivo de la caja (`loadGroupCash`), que usan
  `LoansService.getLiquidity` y el Fondo SOMA; `capitalCashFlows` suma entregas de retiro y ventas externas
  (y cuenta 0 si la migración aún no se aplicó, para no romper la liquidez entre el deploy y la migración).
- `CapitalBooksService` (`CapitalModule`, sin dependencias, lo importan préstamos, actividades y cargos):
  `loadBooks`, `fundVentureWithClient`, `previewFunding`, `getGroupBooks`, `getMemberBooks`,
  `getVentureFundings`, `listNegativeBuckets`, `lockGroup`.
- `ExtraSavingsService`: `registerDeposit` (reutiliza `applyVoucherWithClient`), retiros
  (`request`/`cancel`/`approve`/`reject`/`deliver`).
- `LoansService.createLoanWithClient`: si el grupo tiene bolsas, llama a `planCapitalFunding` e inserta
  `capital_fundings` en la misma transacción. Así lo usan igual `createLoan` y la aprobación de solicitudes.
- `ExtraActivitiesService.createActivity`: igual, con el costo de la actividad, dentro de su transacción y bajo
  el mismo lock. `updateActivity` ya rechaza cambiar el costo, así que el financiamiento nunca queda desfasado.
  Nuevo `registerExternalSale` / `reverseExternalSale`.

### 4.2 Endpoints

| Método | Ruta | Rol |
|---|---|---|
| GET | `/capital/group/:groupId` (bolsas de todos + Fondo SOMA) | admin |
| GET | `/capital/group/:groupId/funding-preview?amount=` (cómo se financiaría un préstamo o actividad) | admin |
| GET | `/capital/loans/:loanId/fundings`, `/capital/activities/:activityId/fundings` (financiadores, capital devuelto, ganancia) | admin |
| GET/POST | `/extra-activities/:id/external-sales`, `POST .../:saleId/reverse` | admin |
| GET/POST | `/extra-savings/group/:groupId/deposits` | admin |
| GET | `/extra-savings/group/:groupId/withdrawals` | admin |
| POST | `/extra-savings/group/:groupId/withdrawals/:id/approve` · `reject` · `deliver` · `cancel` | admin |
| GET | `/extra-savings/mine/group/:slugOrId` (sus bolsas, depósitos, préstamos/actividades que financió sin nombre del deudor, retiros) | user (JWT `sub`) |
| POST | `/extra-savings/mine/group/:groupId/withdrawals`, `/extra-savings/mine/withdrawals/:id/cancel` | user |

DTOs con `class-validator` en cada propiedad; el frontend arma los cuerpos en `lib/apiPayloads.ts`.

### 4.3 Reportes, liquidez, integridad

- **Liquidez** (`getLiquidity`, `getMonthlyMetrics.physicalCash`): los depósitos ya entran por
  `voucher_allocations`; se **restan las entregas de retiro** (igual que `annual_closeout_payouts`) y se
  **suman las ventas externas** no revertidas. El costo de las actividades ya se resta hoy.
- **Recaudado / métricas**: `extra_savings` se muestra como concepto propio ("Ahorro extra"), nunca mezclado
  con cuotas; no cuenta para cumplimiento ni deuda.
- **Cierre 2026 y anteriores**: sin cambios. Las consultas de ahorro del cierre ya filtran `fee`/`agasajo`.
- **`LEDGER_INTEGRITY_SQL`** (y su spec), reglas nuevas:
  - `financiamiento_distinto_de_prestamo`: Σ `capital_fundings` ≠ monto del préstamo (para préstamos con
    financiamiento).
  - `financiamiento_distinto_de_inversion`: Σ `capital_fundings` ≠ costo de la actividad (actividades con
    financiamiento y costo > 0).
  - `retiro_entregado_mayor_que_aprobado`.
  - Para grupos 2027+ las dos de financiamiento también detectan un préstamo/actividad **sin** financiamiento.
  - `ahorro_extra_pendiente`: un cargo `extra_savings` que no está `paid`.
- **Bolsa negativa** (p. ej. se borró un pago de cuota que ya había financiado un préstamo): la detecta
  `CapitalBooksService` y la suma al aviso nocturno de integridad.

### 4.4 Depósito automático por WhatsApp (fase 2)

Solo si se cumplen **todas**: el texto dice explícitamente "ahorro extra" (o variantes acordadas), el remitente
resuelve a **un** socio, el grupo acepta depósitos (no pausado, ≤ noviembre), el monto ≥ $20, el socio **no
tiene cargos vencidos** (si los tiene, va a Revisar Pagos con la sugerencia), y pasan las compuertas normales de
`auto-apply` (id de transacción, fecha, duplicado, tope diario). Si falla alguna, queda en Revisar Pagos con un
botón **"Pasar a ahorro extra"**. Mensajes mixtos ("pago la cuota y el resto es ahorro") van siempre a revisión.

Cómo está hecho (2026-11-26):

- `receipts/extra-savings-intent.ts` (`detectExtraSavingsIntent`): normaliza tildes y reconoce "ahorro extra",
  "ahorro adicional", "extra de ahorro", "depósito (de ahorro) extra", "ahorrar extra". Si además nombra otro
  concepto (cuota, aporte, préstamo, capital, interés, multa, mora, agasajo, gestión, actividad, deuda, "el
  resto", "lo demás") es `mixed`. Lee el mismo texto de contexto que el resto del pipeline (pie de foto +
  mensajes de texto cercanos, `getContextText`).
- `shadow-mode.service.ts`: con un solo socio, monto y dirección normal, en un grupo 2027+ (`usesCapitalBooks`)
  pregunta la intención **antes** de proponer un reparto. `extra_savings` → `AutoApplyService.tryApplyExtraSavings`;
  `mixed` → `requestReview(..., 'extra_savings_mixed')`. La decisión queda en `shadow_voucher_decisions` con
  estrategia `extra_savings` / `extra_savings_mixed`. Los grupos 2026 no cambian.
- `tryApplyExtraSavings`: mismas compuertas que un pago (id de transacción, duplicado → se descarta solo, fecha,
  `auto_payment_config` activo, cuenta de destino, tope diario, bloqueos por socio y por tope) más: **cargos
  vencidos → revisión** (`extra_savings_has_overdue`). El depósito se escribe con
  `ExtraSavingsService.registerDepositWithClient` (mismo camino que el del admin: mínimo, ciclo, último mes,
  pausa, bloqueo de capital), con `autoApplied` → voucher `auto_applied`. Si el depósito no se acepta
  (mínimo, pausa, fuera de fecha) va a revisión (`extra_savings_not_accepted`).
- **"Pasar a ahorro extra"** (`member-payment/ToExtraSavingsButton.tsx`, en el panel de cobro cuando se abre un
  comprobante pendiente y el grupo tiene el ahorro extra activo): guarda el comprobante completo como depósito
  con `intakeId` (el comprobante queda resuelto; uno ya resuelto se rechaza). La fecha es la del comprobante;
  si el banco no la trae, el admin la pone.
- Confirmación al socio: la de siempre del outbox (`notifyReceiptStatus`), que dice "Ahorro extra registrado"
  cuando todo el comprobante fue depósito, o "De ese monto, $X van a tu ahorro extra" si fue una parte
  (vista previa `receipt_extra_savings`). El depósito con `intakeId` no manda el mensaje de depósito del admin
  (sería doble).
- Pruebas: `extra-savings-intent.spec.ts`, `shadow-mode.service.spec.ts` ("ahorro extra por WhatsApp") y
  `test/extra-savings-whatsapp-db.e2e-spec.ts` (contra Postgres real: automático, duplicado, vencidos, bajo
  el mínimo y el botón).

### 4.5 Mensajes de WhatsApp

Builders puros en la galería de vistas previas (`message-previews.ts`), según `docs/whatsapp-messages.md`:
depósito registrado (al socio), nueva solicitud de retiro (al admin), retiro aprobado con fecha estimada de
entrega / rechazado con motivo (al socio), entrega registrada (al socio). Deduplicados por
`notification_logs.receipt_key`, enviados después del COMMIT.

## 5. Interfaz

- **Admin — Caja**: concepto nuevo "Ahorro extra" (modal anual como los demás): depósitos por socio y mes,
  registrar depósito, solicitudes de retiro (aprobar / rechazar / entregar), y una vista **"Bolsas de
  capital"** (por socio: cuota, agasajo, extra — libre, prestado, ganado — y el Fondo SOMA).
- **Admin — Préstamos**: al aprobar o crear un préstamo, vista previa de cómo se financia; en el detalle del
  préstamo, sus financiadores con porcentaje.
- **Admin — Actividades** (modal "Actividad" de Caja): al crear, vista previa de cómo se financia el costo y
  la ganancia esperada (ventas − costo); en el detalle, financiadores con su %, cobrado, capital recuperado,
  ganancia repartida, y el botón "Registrar venta externa".
- **Admin — Configuración del grupo**: metas 25 % / 50 %, mínimo, último mes, pausar depósitos.
- **Socio — Resumen**: tarjeta "Mi capital trabajando": sus tres bolsas (libre / prestado / ganado), aclarando
  que el interés de cuota y agasajo se reparte en diciembre según las normas del grupo; préstamos que financió
  (mes, monto, su %, lo devuelto — **sin el nombre del deudor**) y actividades en las que invirtió (nombre,
  lo que puso, lo recuperado y lo ganado); botón "Retirar ahorro extra" y estado de sus
  solicitudes.
- Cálculos del frontend centralizados en `lib/memberFinance.ts` / un `lib/capitalBooks.ts` con tests; no se
  duplica la lógica de financiamiento (viene calculada del backend).

## 6. Ejemplos de referencia (para los tests)

### 6.1 Préstamo

4 socios, cuota $20/mes (pagadas ene–mar: $60 c/u), agasajo $60 (Ana, Beto, Carla; Diego no), extra Ana $300 y
Beto $50.

- Préstamo de $350 (5 meses, 2 %): extra 87,50 (Ana 75 · Beto 12,50 en proporción), agasajo 131,25 (43,75 c/u
  de Ana, Beto, Carla), cuota 131,25 (32,81–32,82 c/u). Interés total $35 → cuota 13,125 · agasajo 13,125 ·
  extra 8,75.
- Quien no pagó agasajo no financia con esa bolsa y su parte de interés la ganan los demás automáticamente.

### 6.2 Actividad: el chancho

Justo después de ese préstamo, el grupo compra un chancho por **$200** y lo vende por libras a los socios:
100 lb × $3 = **$300** de ventas esperadas, **$100** de ganancia esperada.

Dinero libre en ese momento: extra Ana 225 · Beto 37,50 (262,50); agasajo 16,25 c/u de Ana, Beto y Carla
(48,75); cuota Ana 27,18 · Beto, Carla, Diego 27,19 (108,75).

Financiamiento de los $200: extra **50,00** (25 %, hay de sobra), agasajo **48,75** (la meta era 75, pero es
todo lo que queda libre), cuota **101,25** (completa lo que el agasajo no pudo).

| Financiador | Puso | Si se cobran $300: recupera | Gana |
|---|---:|---:|---:|
| Extra Ana | 42,86 | 42,86 | 21,43 |
| Extra Beto | 7,14 | 7,14 | 3,57 |
| Agasajo Ana / Beto / Carla | 16,25 c/u | 16,25 c/u | 8,13 c/u |
| Cuota Ana / Carla / Diego | 25,31 c/u | 25,31 c/u | 12,65 c/u |
| Cuota Beto | 25,32 | 25,32 | 12,66 |
| **Total** | **200,00** | **200,00** | **100,00** |

Ganancia por bolsa: extra 25,00 · agasajo 24,39 · cuota 50,61. Diego no pagó agasajo ni tiene extra, pero
sí gana por su cuota.

**Si sale mal** (solo se cobran $180): no hay ganancia y se recupera el 90 % del capital — Ana pierde 4,29 de
su extra, cada agasajo 1,62–1,63, cada cuota 2,53. El admin podrá cubrir esos $20 con el Fondo SOMA (fase 3).

## 7. Fases

1. **Antes del primer préstamo de 2027**: migración, bolsas, financiamiento al crear préstamos **y
   actividades**, ventas externas, depósitos manuales, retiros, liquidez, integridad, pantallas de admin y
   socio, mensajes, casos en `test/ledger-db.e2e-spec.ts`.
2. **Depósito automático por WhatsApp** y "Pasar a ahorro extra" en Revisar Pagos.
3. **Antes de diciembre de 2027**: cierre anual con bolsas (§2.6), premios por desempeño (§2.9), préstamos
   impagos "por cobrar" y cobertura con Fondo SOMA. Hecha el 2026-11-26 (§8, "Fase 3").

## 8. Estado de la implementación (fase 1, motor)

Hecho y probado (2026-11-25):

- Migraciones `1788890000000_charges-period-width` (arregla un error previo: en una base nueva no se podía
  crear ninguna actividad porque `charges.period` era `VARCHAR(7)` y el período de una actividad mide 19;
  solo ensancha, nunca achica la de producción) y `1788900000000_capital-books` (tablas de §3.2,
  `charges.activity_id` rellenado desde las notas). Aplicar con `migrate:up:prod` **después** de desplegar.
- Financiamiento al crear préstamos (también al aprobar solicitudes) y actividades; ventas externas;
  depósitos del admin; retiros completos (pedir, cancelar, aprobar, rechazar, entregar por partes, con
  idempotencia); borrar un comprobante de depósito ya prestado se rechaza; liquidez y efectivo del mes
  descuentan entregas y suman ventas externas; `extra_savings` nunca genera multa (ambas copias de
  `checkOverdue`/`getFineConfig`, vector en `shared/fine-vectors.json`); reglas nuevas de integridad y
  bolsas negativas en la verificación nocturna; 5 mensajes de WhatsApp en la galería.
- Pruebas: `src/capital/*.spec.ts` (ejemplos §6.1 y §6.2 al centavo) y `test/capital-books-db.e2e-spec.ts`
  (flujo completo contra Postgres real, libro en cero tras cada paso).

Pantallas (2026-11-26, según los bocetos aprobados "SOMA 2027 · Bocetos", paleta de la marca: verde bosque
`#1E4D2B` y dorado `#C9A24A`, cifras en Bricolage Grotesque — clase `font-display`):

- **Admin → pestaña "Capital"** (solo grupos 2027+, `components/admin/groups/[slug]/capital/`): dona de la caja
  por dueño, columnas por bolsa (aportado / ganado / afuera), barras por socio (toque → sus tres anillos),
  "Dinero afuera" (toque → financiadores y, en actividades, ventas externas), y **Ahorro extra**: activar,
  ajustes (`POST /extra-savings/group/:groupId/settings`: mínimo, último mes, metas, pausa), depósitos por mes,
  registrar depósito, retiros con la barra partida (en el corte / en espera) y aprobar, rechazar, entregar o
  cerrar.
- **Vista previa del financiamiento** (`components/capital/FundingPreview.tsx`) en "Generar préstamo" y en
  "Crear actividad".
- **Socio → Inicio → "Mi capital trabajando"** (`components/user/panel/MemberCapitalCard.tsx`): la vasija,
  los tres anillos, "Así trabajó tu dinero" y el seguimiento de su retiro o el botón para pedirlo.
- Cálculos de las pantallas puros en `frontend/src/lib/capitalBooks.ts` (con pruebas). Para verlas en local con
  datos de ejemplo: `backend/scripts/seed-capital-demo.ts` (solo base local vacía).
- El guardado general de módulos conserva `modules_config.extraSavings` (tiene su propio formulario).

Fase 2 (2026-11-26): hecha — §4.4. Además, `extra_savings` tiene su etiqueta "Ahorro extra" en Caja, el
reporte del socio y el historial de multas, y "Así trabajó tu dinero" del socio muestra las entregas de su
retiro.

Fase 3 (2026-11-26): hecha — el cierre de diciembre de los grupos 2027+. Bocetos aprobados en el lienzo
"SOMA 2027 · Bocetos" (fila "Cierre de diciembre"). Los grupos 2026 siguen con el cierre de siempre.

- **Cálculo puro** `backend/src/capital/closeout-capital.ts` (`computeCapitalCloseout`): parte de los libros y
  da, por socio y bolsa, lo aportado, lo ganado, el aporte al fondo de premios (`computeRewardPool`, mismo %
  para todas las bolsas, extra y Fondo SOMA incluidos), lo que quedó afuera en préstamos o actividades sin
  cobrar (`lost`) y lo que cubre el Fondo SOMA (`covered`, repartido en proporción a lo que cada uno tenía
  afuera, mayor resto). De ahí: capital de cuota y de agasajo = aportado − perdido + cubierto; **extra** =
  aportado + ganado − aporte − perdido + cubierto (se entrega completo, sin umbral); interés de cuota y agasajo
  = ganado − aporte, que entra a las normas de siempre.
- **Normas**: `calculateInterestDistribution` acepta una atribución ya hecha (`InterestAttribution`). En 2027+
  `ChargesReportsService.getInterestDistribution` la arma con las bolsas en vez de repartir por aportes; umbral,
  bono y retención no cambian. Los ajustes de simulación no aplican a 2027+ (no se pueden atribuir a una bolsa).
- **Borrador** (`AnnualCloseoutService.capitalDraft`): devuelve `capital` con el flujo del interés, el fondo de
  premios, el ranking (`rankPerformers`: interés pagado, préstamos, cuotas tarde, multas, avisos de deuda o
  suspensión), lo que no volvió por préstamo o actividad y el Fondo SOMA antes y después (= efectivo − Σ libre −
  cubierto − aporte del propio fondo al premio). Comprobado contra Postgres: Σ lo que se entrega + Fondo SOMA
  después = efectivo.
- **Decisiones del admin** (solo en borrador): `PUT .../closeout/:year/rewards` (premiados y modo:
  proporcional, iguales, a mano en % o en $; los montos los calcula `splitRewardPool`) y
  `PUT .../closeout/:year/coverage` (cuánto cubre el Fondo SOMA de cada préstamo o actividad). Se guardan en
  `annual_closeouts.rewards` / `loss_coverage` (migración `1789000000000_annual-closeout-capital`).
- **Aprobar** exige premiados válidos (si el fondo es > 0) y ningún retiro de ahorro extra abierto. La foto
  (versión 4) guarda por socio `extraRefund`, `rewardAmount` y el detalle por bolsa, y `capital` con lo que
  quedó afuera (`frozenVentures`, en centavos).
- **Lo cobrado después de aprobar** (`lateRecovery`): si el deudor paga después, cada dólar se reparte como lo
  que estaba afuera; la parte cubierta y la del propio Fondo SOMA vuelven al fondo, el resto aparece como
  `recoveryAmount` del financiador y se entrega como cualquier saldo del cierre.
- **Entregas**: `annual_closeout_payouts` suma `extra_amount`, `reward_amount` y `recovery_amount`; una entrega
  cubre en orden cuota → interés → agasajo → extra → premio → recuperado (`splitCloseoutPayment`). El mensaje
  de WhatsApp nombra el extra, el premio, el aporte y lo perdido (vista previa `annual_closeout_2027`).
- **Pantallas** (`AnnualCloseoutTab`, cinco pasos en 2027+): "El interés del año" (`annual-cycle/CapitalYearPanel`:
  flujo de bolsas a destinos y "Dinero que no volvió" con la cobertura), "Premios" (`RewardsPanel`: podio,
  modo, montos a mano), recibos (el panel de cada socio suma `CapitalReceipt`, barras en cascada), aprobación y
  entregas como siempre. Cálculo puro en `frontend/src/lib/closeoutCapital.ts` (con pruebas). Con el cierre
  aprobado, la pestaña Capital avisa y mide el Fondo SOMA como antes de las entregas.
- **Arreglo de paso** (`1789010000000_closeout-actor-text`): las columnas de quién hizo cada acción del cierre
  (`updated_by`, `frozen_by`, `created_by`, `reversed_by`, `uploaded_by`) eran UUID con llave a `users`, pero el
  administrador tiene `sub = 'admin'`: guardar el agasajo, aprobar o registrar una entrega fallaba en todos los
  grupos (también 2026). Ahora son texto.
- Pruebas: `closeout-capital.spec.ts`, casos 2027+ en `interest-distribution-calculator.spec.ts` y
  `annual-closeout-calculator.spec.ts`, y `test/closeout-capital-db.e2e-spec.ts` (borrador, premios,
  cobertura, cuadre con la caja, aprobación, entregas y cobro posterior, contra Postgres real).

## 9. Bolsas de capital por grupo (2026-11-27)

Hasta aquí la regla era "desde 2027". Ahora es una opción de cada grupo (`savings_groups.capital_books`,
migración `1789020000000_group-capital-books`), en Configuración → "Bolsas de capital"
(`CapitalBooksSetting.tsx`; boceto aprobado en el lienzo, fila "Ajustes del grupo").

- **Grupos existentes**: conservan lo que tenían (2027 en adelante con bolsas, 2026 sin ellas).
- **Grupos nuevos**: la app los crea con las bolsas activadas. Un INSERT a mano que no la indique la toma
  del año, como antes (trigger `guard_capital_books`), así los scripts y las pruebas no cambian.
- **Candado**: se puede cambiar (`PUT /groups/:id/capital-books`) solo mientras el grupo no tenga préstamos,
  actividades ni depósitos de ahorro extra. Después queda fija: el servicio lo rechaza con un mensaje claro y el
  trigger lo rechaza también en la base. La tarjeta muestra desde cuándo quedó fija (`capital_books_locked_since`).
- **Todo sigue la opción, no el año**: financiamiento de préstamos y actividades, ahorro extra (también por
  WhatsApp), reparto de intereses y cierre con bolsas, premios (`policyForCycle(valor, capitalBooks)`), reglas de
  la verificación nocturna, la pestaña Capital, la vista previa del financiamiento y la tarjeta del socio.
- Pruebas: `test/capital-books-flag-db.e2e-spec.ts` (valor inicial por año, cambiar antes del primer movimiento,
  candado del servicio y del trigger, préstamo sin financiamiento en un grupo sin bolsas con el libro en cero).


## 10. Simulación del año 2027 (2026-11-29)

`backend/sim/` simula un grupo con bolsas de enero a diciembre de 2027 con el código real (servicios de
Nest, Postgres migrado, reloj movido a la vez en la app y en `NOW()`, WhatsApp reemplazado por una cola
que solo anota). Tres escenarios calibrados con el grupo 2026 (agregados, sin datos personales): `base`,
`estres` (más morosos, 3 préstamos impagos, una actividad que pierde, caja corta) y `bordes` (casos
límite inyectados). Corre en CI con el workflow **Simulación del año**; detalles en `backend/sim/README.md`.

Encontró dos errores reales, ya corregidos:

- **Cruzar ahorro con deuda (Suspensión) dejaba bolsas negativas.** `settleMemberSavings` usaba todo el
  ahorro pagado del socio, aunque parte estuviera prestada a otros socios. Con bolsas de capital ahora
  solo cruza lo **libre** de cada bolsa (bajo el candado del grupo) y devuelve `lentSavings`, lo que no se
  pudo usar porque está prestado; cuando el préstamo devuelve capital, se puede volver a cruzar.
  Prueba: `test/settlement-capital-db.e2e-spec.ts`.
- **El cierre entregaba de más cuando una pérdida superaba lo aportado.** Lo ganado por una bolsa se
  vuelve a prestar; si ese préstamo no vuelve, la pérdida puede superar el capital aportado. El capital
  negativo se recortaba a cero y el cierre ya no cuadraba con la caja. Ahora (`absorbDeficits` en
  `closeout-capital.ts`) la falta se descuenta primero del interés de esa misma bolsa y después de las
  otras partes del socio; lo que aún faltara queda en `deficit` (no se entrega ni se cobra).

Lo que conviene saber para operar 2027 (no son errores):

- El **Fondo SOMA puede quedar negativo** en los primeros meses si se presta más de lo que hay libre en las
  bolsas, y con salidas de liquidez que no vuelven. Se corrige solo a medida que entran cuotas y pagos.
- En un año malo (`estres`) lo que corresponde entregar en diciembre puede superar la caja, porque hay
  dinero afuera (préstamos impagos, liquidez no devuelta): las entregas quedan limitadas por la caja.
- Un socio recibe como máximo 4 mensajes en un día (cuando vencen varias cosas a la vez); ningún texto
  salió con `undefined`, `NaN` ni montos negativos.
