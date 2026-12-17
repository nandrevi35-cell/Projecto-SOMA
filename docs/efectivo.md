# Efectivo en «Mis finanzas»

Decisión del usuario (2026-12-16): la gestión personal llevaba solo el dinero de la cuenta del
banco. Ahora también el **efectivo** (billetera, casa), sin estorbar a quien no lo usa.

## Qué ve la persona

- **Es opcional.** Mientras no lo active, todo se ve como antes; en el saldo aparece solo un enlace
  discreto «¿Tienes dinero en efectivo? Anótalo también». Al activarlo dice cuánto efectivo tiene
  hoy (monto inicial, con fecha de hoy).
- **Dinero propio = banco + efectivo.** Sin grupos vinculados, el saldo muestra dos cajitas «En el
  banco» y «En efectivo». Con grupos, la línea «Dinero propio» lleva debajo cuánto está en el banco
  y cuánto en efectivo. La gráfica del saldo es la de la cuenta del banco.
- **Gasto / Ingreso** preguntan «¿Con qué pagaste?» / «¿Dónde entró?»: cuenta del banco o efectivo
  (solo si el efectivo está activo; por defecto, el banco).
- **Retirar o depositar**: «Retiré del banco» (sale del banco, entra al efectivo) o «Deposité
  efectivo» (al revés). No es ingreso ni gasto: el dinero propio no cambia.
- **Movimientos** tiene dos estados de cuenta, «Cuenta del banco» y «Efectivo», cada uno con su
  saldo al empezar el mes, su gráfica y el saldo que dejó cada movimiento. Los filtros Gastos e
  Ingresos juntan las dos cuentas (el gasto del mes es uno solo) y marcan con «Efectivo» lo que se
  pagó en efectivo.
- **Quitar el efectivo** solo se puede cuando ya no queda efectivo (se deposita o se anota en qué
  se gastó). Ajustar el monto inicial se puede siempre.

## Reglas de dinero (backend)

- `personal_transactions.account` (`bank` por defecto | `cash`) y `transfer_id` (los dos
  movimientos de un retiro/depósito comparten el id; nunca llevan categoría). `personal_profiles`
  gana `cash_enabled`, `cash_opening_balance` y `cash_opening_on`. Migración `1789340000000`.
- Un traspaso son **dos movimientos**: un gasto en la cuenta de origen y un ingreso en la de
  destino. Así cada saldo se calcula igual que siempre (ingresos − gastos) sin un tipo nuevo.
- Saldos (`getDashboard`): banco = apertura + movimientos `bank` − préstamos a otros; efectivo =
  apertura de efectivo + movimientos `cash`; `personal_balance` = los dos. `balance_after` se
  acumula **por cuenta** (`PARTITION BY account`). `statement` es el del banco y `cash_statement`
  el del efectivo; el resumen del mes (`income`/`expense`) deja fuera los traspasos.
- **El interés diario y la proyección solo cuentan el banco** (`bankOnlySql` en
  `personal-interest.service.ts` y `personal-plans.service.ts`): el efectivo no gana interés. El
  estado de cuenta de toda la cuenta del banco (con grupos vinculados) tampoco lleva el efectivo.
- **Las metas sí cuentan el efectivo**: lo libre para apartar es banco + efectivo.
- No se deposita más efectivo del que hay («Solo tienes $X en efectivo.»). Un gasto en efectivo no
  se frena por el saldo (puede venir de la cola sin internet de la app).
- `requestId` en el traspaso evita duplicarlo si la app lo reenvía.
- El código lee las columnas con `to_jsonb(...)`, así que funciona antes de aplicar la migración;
  activar el efectivo o anotarlo responde «El efectivo todavía no está disponible.» hasta entonces.

Rutas: `PUT /personal-management/:userId/cash` `{enabled, openingAmount?}` y
`POST /personal-management/:userId/cash/transfers` `{direction: withdraw|deposit, amount,
occurredOn, description?, requestId?}`; `account` opcional en `POST .../transactions`.
Pruebas: `personal-management.service.spec.ts`, `test/personal-cash-db.e2e-spec.ts` (Postgres
real), `statement.test.ts`.

## En la app (0.6.0)

Igual que la web y con el mismo dinero calculado en el servidor: el teléfono solo dibuja.

- El gateway (`GET /api/mobile/personal`) añade `cash_view` (`buildMobileCash` en
  `lib/mobilePersonalView.ts`: banco, efectivo, apertura, entradas y salidas del mes sin traspasos,
  y el estado del efectivo con `balance_after`). `statement_view` es solo el banco; cada fila trae
  `account` y `transfer`. `overview_view.hero.split` da «$X banco · $Y efectivo» y
  `flows_view.days` reúne los gastos e ingresos de las dos cuentas para el filtro.
- Escrituras por la lista cerrada `personalWriteRoute`: `PUT cash` y `POST cash/transfers`
  (además de `account` en `transactions`).
- Pantallas (`mobile/src/member/`): en Resumen, «Retirar o depositar» o el enlace discreto
  «¿Tienes dinero en efectivo? Anótalo»; en Movimientos, el selector Cuenta del banco · Efectivo;
  en Gasto/Ingreso, «¿Con qué pagaste?» / «¿Dónde entró?» solo si el efectivo está activo.
  Los traspasos se ven como «Salió del banco» / «Entró al efectivo».
- Sin internet: un gasto o ingreso en efectivo entra en la cola como cualquier otro (lleva
  `account`). Activar el efectivo y los retiros/depósitos necesitan conexión.
