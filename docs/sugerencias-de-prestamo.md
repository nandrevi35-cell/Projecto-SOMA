# Sugerencias de préstamo: camino al 65 %

> Estado: **propuesta para acordar** (2026-12-07). Enfoque elegido por el usuario: **B, proyección con el ritmo del grupo**. Maqueta: [`docs/maquetas/sugerencias-de-prestamo.html`](maquetas/sugerencias-de-prestamo.html).

## 1. Qué problema resuelve

En el cierre anual, cada socio recibe el interés que ganaron sus bolsas de cuota y agasajo (**interés atribuido**) solo si en el año pagó, en sus propios préstamos, al menos el **65 %** de ese interés (`thresholdPercent` de `groups/annual-policy.ts`, editable por grupo). Quien no llega recibe solo su **interés propio** más el **bono** (10 % del promedio), y lo demás se reparte entre quienes sí llegaron (`charges/interest-distribution-calculator.ts`; la regla es final, ver `AGENTS.md`).

Hoy un socio que ahorra mucho y no pide préstamos se entera en diciembre de que perdió la mayor parte de su interés, cuando ya no hay meses para pedir uno. El objetivo es **avisarle a tiempo cuánto le falta y qué préstamo lo cubre**, siempre que el grupo tenga dinero para prestárselo. No existe un «mínimo de caja»: la caja solo pone el tope de lo que se puede sugerir.

Ejemplo (tasa 5 % mensual): las bolsas de Ana van a ganar $30 en el año → necesita $19.50 de interés propio. Lleva $5 → le faltan $14.50. Un préstamo de $150 a 2 meses ($15 de interés) la hace llegar. Si llega, recibe unos $31; si no, unos $10.

Alcance: **grupos con bolsas de capital** (`savings_groups.capital_books`, todos los grupos 2027+). Los grupos 2026 ya no pueden dar préstamos (ninguna cuota después de diciembre).

## 2. Reglas acordadas

| Decisión | Valor |
|---|---|
| Enfoque | B: proyección con los préstamos vigentes **más** los que vendrán al ritmo del grupo |
| Meta de cada socio | `thresholdPercent` del grupo (65 % por defecto) del interés atribuido **proyectado a diciembre** |
| Canales | Tarjeta en el panel del socio (Préstamo, con un aviso corto en Inicio) **y** WhatsApp mensual |
| Pérdida | Se muestra la cifra estimada: «si llegas, unos $X; si no, unos $Y» |
| Frecuencia | Se recalcula cada día; el WhatsApp sale **una vez al mes**, después del día de pago |
| Exclusiones | Cualquier cargo vencido hoy, ≥ 1 mes fallado en el ciclo, suspendido o liquidado |
| Préstamo | Nunca se crea solo: «Pedir» abre la solicitud de siempre ya llena, y la administración la aprueba |

## 3. La proyección

Todo en centavos (`common/money.ts`) y en una función pura, `backend/src/loans/loan-suggestions.ts`.

### 3.1 Interés atribuido proyectado de cada socio (Aᵢ)

`Aᵢ = ganado hasta hoy + por cobrar de préstamos vigentes + esperado de préstamos futuros`, solo bolsas cuota y agasajo, ya sin el aporte al fondo de premios (`rewardPercent`):

1. **Ganado hasta hoy:** lo de `capitalCloseout` (lo mismo que usa el cierre).
2. **Por cobrar de préstamos vigentes:** el interés pendiente de cada préstamo (sin cuotas condonadas, `interest_waived`) se reparte con sus porcentajes congelados en `capital_fundings`. Es exacto: ya se sabe quién financió cada préstamo. (La vista «future» del cierre de hoy suma el interés pendiente al interés **propio** pero no al **atribuido**. La proyección corrige eso.)
3. **Esperado de préstamos futuros:** el ritmo del grupo es el promedio mensual prestado en los últimos 3 meses completos (desde enero si hay menos), con el plazo promedio T̄. Para cada mes m que queda hasta noviembre:
   - **Interés esperado:** `ritmo × tasa × min(T̄, meses hasta diciembre)`.
   - **Parte de cuota y agasajo:** el reparto observado en las `capital_fundings` del ciclo (meta 75 %).
   - **Reparto entre socios:** en proporción a su dinero libre de cuota y agasajo hoy, como lo reparte `planCapitalFunding`.

### 3.2 Interés propio proyectado de cada socio (Oᵢ)

`Oᵢ = interés pagado en sus préstamos + interés por pagar de sus préstamos vigentes` (sin multas ni cuotas condonadas), igual que `interestGenerated + interestPending` del cierre. No incluye préstamos futuros: eso es lo que se sugiere.

### 3.3 Cuánto le falta

`Metaᵢ = ⌈Aᵢ × 65 %⌉` y `Faltaᵢ = max(0, Metaᵢ − Oᵢ)`.

**La meta se mueve:** cada préstamo nuevo, de cualquiera, sube el atribuido de los que lo financian, incluido quien lo pide, porque también pone de su dinero libre. Por eso el cálculo se repite hasta 3 veces, sumando a la proyección los préstamos sugeridos a todos (financiados con la regla de las bolsas), y se agrega un **margen del 10 %**.

### 3.4 La caja: cuánto se puede prestar

- **Hoy:** `max(0, loadGroupCash().cash)`, menos lo que piden las solicitudes pendientes.
- **Meses siguientes, hasta diciembre:** caja anterior
  - **más** las cuotas y el agasajo que vencen ese mes, por la tasa de cobro del ciclo;
  - **más** el capital y el interés de los préstamos vigentes, por la misma tasa;
  - **más** el ahorro extra al ritmo del ciclo;
  - **menos** los préstamos al ritmo del grupo y las entregas de retiros aprobados.
- **Diciembre:** sale el cierre.

Es la línea «al ritmo de hoy» del gráfico; la línea «con sugerencias» resta además los préstamos sugeridos. No hay reserva mínima.

## 4. La sugerencia

### 4.1 Quién puede recibirla

Un socio recibe sugerencia si **todo** se cumple:

- el grupo usa bolsas de capital y tiene préstamos habilitados;
- `group_members.status = 'active'` y no es SOMA (`users.is_soma`);
- no tiene ningún cargo vencido hoy (día de Ecuador, `checkOverdue`);
- tiene 0 meses fallados en el ciclo (`charges/failed-months.ts`);
- no tiene una solicitud de préstamo pendiente;
- `maxRequestTerm > 0`: le queda al menos un mes libre antes de diciembre sin cuotas de otro préstamo;
- `Faltaᵢ > 0`;
- es de enero a noviembre (en diciembre no hay préstamos).

Quien queda fuera por atraso o meses fallados **sí ve** en su tarjeta cuánto le falta, con el motivo («Primero ponte al día con tus pagos»), pero sin opciones de préstamo ni WhatsApp.

### 4.2 Qué préstamo se sugiere

Interés que debe cubrir: `N = Faltaᵢ`. Para cada plazo T posible (de 1 a `maxRequestTerm`), el monto es `⌈N / (tasa × T)⌉`, redondeado hacia arriba a múltiplos de $10. Debe ser como mínimo $10 y como máximo el `maxAmount` del grupo.

Se ofrecen **dos opciones**: el plazo más largo posible (monto menor) y 1 mes (pago único). Si ni con el máximo del grupo alcanza, se ofrece el máximo y se dice que «te acerca» a la meta, sin prometer que llega.

### 4.3 Reparto cuando no alcanza la caja

La suma de lo sugerido en el mes no pasa de lo que el grupo puede prestar hoy. El orden de prioridad es:

1. **Mayor pérdida estimada** (lo que recibiría si llega − si no llega).
2. **Menos prestado en el ciclo** (rotación).
3. **Nombre.**

Quien no entra este mes queda para el siguiente; su tarjeta dice «este mes el grupo no tiene dinero libre para prestarte», sin cifras de la caja (el socio nunca ve la liquidez).

### 4.4 «Si llegas / si no llegas»

Se calcula con **la misma función del cierre**, `calculateInterestDistribution`, sobre los participantes proyectados, dos veces: una con el socio sin préstamo y otra con el socio tomando la sugerencia. Se muestra redondeado a dólares, con «unos» y la aclaración de que es una estimación. Si el socio está suspendido, nunca recibe sugerencia (§4.1).

## 5. Qué ve cada uno

### 5.1 Socio (panel)

- **Préstamo:** la tarjeta «Tu interés en diciembre» muestra:
  - una barra con lo pagado frente a la meta, y cuánto falta;
  - la comparación «si llegas / si no llegas»;
  - las dos opciones con su cuota mensual (`buildLoanSchedule`), cada una con el botón **Pedir**, que abre `LoanRequestForm` ya lleno;
  - si ya llega: «Ya llegas al 65 % ✓», sin más.
- **Inicio:** una línea con enlace a Préstamo, solo si le falta.
- **Datos:** `GET /loan-suggestions/mine/group/:slug` (`@Roles('user')`, `sub` del JWT) devuelve **solo sus números**, nunca los de otros socios ni la caja.

### 5.2 Administración

En Caja → Préstamos, una pestaña nueva **Camino al 65 %**, junto a Solicitudes:

- **Cifras:** socios que no llegarían, sugerencias del mes, monto sugerido frente a lo que se puede prestar, e interés en riesgo.
- **Gráfico por socio:** interés pagado y por pagar frente a la marca del 65 % proyectado, con nombres completos «Apellidos - Nombres» y el estado (llega, le faltan $X, excluido y por qué).
- **Gráfico de la caja:** lo que se puede prestar de enero a diciembre, con lo real hasta hoy y la proyección «al ritmo de hoy» frente a «con sugerencias». Una sola escala y una vista de tabla.
- **Lista del mes:** a quién se le sugirió, si se le avisó por WhatsApp, si pidió y si se aprobó. Se deriva de `notification_logs` y `loan_requests`: no hace falta una tabla nueva.
- **Datos:** `GET /loan-suggestions/group/:groupId` (`@Roles('admin')`).

## 6. WhatsApp

- **Activación por grupo:** `modules_config.loanSuggestions = { enabled, test, since }`, con su propio endpoint y una tarjeta «Sugerencias de préstamo» en Configuración. El guardado general de módulos lo preserva. Nace en **modo prueba**: todo llega a la administración envuelto como «🧪 Prueba», como en `group-chat.ts`.
- **Cuándo:** con el reloj real de Ecuador (nunca `TimeService`), un cron cada 10 min de 08:00 a 19:59. Sale el día siguiente al día de pago del grupo, después de su corrida diaria y de que su cola privada se vació (hasta 2 días tarde, nunca dos veces), de enero a noviembre.
- **Tope:** **1 por socio y mes**, con la clave `loan-suggestion:<test|live>:<grupo>:<socio>:<AAAA-MM>` en `notification_logs.receipt_key`. Si el socio ignoró **2 meses seguidos** (no pidió), deja de recibir WhatsApp ese ciclo; la tarjeta sigue en su panel. Prioridad normal en la cola durable: cuenta en el tope diario de 100.
- **A quién:** la regla única de `messaging/recipients.ts`:
  - `head_only` le llega al jefe, en tercera persona;
  - los avisos para un mismo número van en un solo mensaje (`groupByPhone`).
- **Texto:** constructores puros (`buildLoanSuggestionMessage` y su versión familiar), en la galería (`message-previews.ts`) y en `message-wording.spec.ts`. Siguen `docs/whatsapp-messages.md`: `money()`, nada de futuro sin datos y «unos $X» como estimación. Ejemplo en la maqueta.
- **Aprobación:** **no se activa en vivo para ningún grupo sin la confirmación del usuario.**

## 7. Implementación prevista

- **Backend** `backend/src/loans/`:
  - `loan-suggestions.ts`, puro: proyección, meta, opciones, prioridad y caja proyectada;
  - `loan-suggestions.service.ts`: lee los datos y reutiliza `loadGroupCash`, `capitalCloseout`, `maxRequestTerm`, `failed-months` y `calculateInterestDistribution`;
  - `loan-suggestions.controller.ts` y `loan-suggestion-notifier.service.ts` (el cron).
- **Frontend:**
  - pura en `lib/loanSuggestions.ts` (geometría de los gráficos);
  - `components/user/panel/LoanSuggestionCard.tsx`;
  - `components/admin/groups/[slug]/loan-suggestions/`;
  - proxies con cuerpos exactos.
- **Sin migración:** la configuración va en `modules_config` y el registro en `notification_logs`.
- **Pruebas:**
  - spec de la función pura con casos a mano (el ejemplo de Ana, la meta que se mueve, el tope de caja, las exclusiones y noviembre con 1 mes);
  - wording spec del mensaje;
  - un caso con Postgres real que compare Aᵢ con lo que da el cierre al terminar los préstamos.
- **Simulación** (`backend/sim/`): medir cuántos socios llegan al 65 % sin sugerencias y cuántos llegarían tomándolas (escenarios `base` y `estres`), antes de activar el WhatsApp.

## 8. Por acordar

1. **Margen:** ¿un margen del 10 % sobre la meta, o justo el 65 %?
2. **Ignorados:** ¿cortar el WhatsApp tras 2 meses ignorados?
3. **Atrasos:** ¿el socio excluido por atraso ve igual cuánto le falta, sin opciones de préstamo?
4. **Ritmo:** ¿el ritmo del grupo es el promedio de los últimos 3 meses? En enero no hay historia: ¿usar el ritmo del grupo del año anterior, si existe?
