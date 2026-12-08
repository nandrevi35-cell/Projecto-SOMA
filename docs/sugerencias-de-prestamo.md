# Sugerencias de préstamo: camino al 65 %

> Estado: **implementado** (2026-12-07). Enfoque elegido por el usuario: **B, proyección con el ritmo del grupo**; los cuatro puntos abiertos se aprobaron como estaban propuestos (§8). Maqueta: [`docs/maquetas/sugerencias-de-prestamo.html`](maquetas/sugerencias-de-prestamo.html).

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
| Canales | Tarjeta en el panel del socio (Préstamo, con un aviso corto en Inicio) **y** propuestas por WhatsApp **de una en una** (§6, decidido el 2026-12-07) |
| Pérdida | Se muestra la cifra estimada: «si llegas, unos $X; si no, unos $Y» |
| Frecuencia | Se recalcula cada vez; la ronda de propuestas empieza cada mes el día siguiente al día de pago |
| Exclusiones | Cualquier cargo vencido hoy, ≥ 1 mes fallado en el ciclo, un préstamo vigente (cuotas sin pagar), suspendido o liquidado |
| Préstamo | Nunca se crea solo: responder 1 o 2 (o «Pedir» en el panel) registra la solicitud de siempre, y la administración la aprueba |

## 3. La proyección

Todo en centavos (`common/money.ts`) y en una función pura, `backend/src/loan-suggestions/loan-suggestions.ts`.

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
- no tiene un préstamo vigente (cuotas de préstamo sin pagar);
- no tiene una solicitud de préstamo pendiente;
- `maxRequestTerm > 0`: le queda al menos un mes libre antes de diciembre sin cuotas de otro préstamo;
- `Faltaᵢ > 0`;
- es de enero a noviembre (en diciembre no hay préstamos).

Quien queda fuera por atraso o meses fallados **sí ve** en su tarjeta cuánto le falta, con el motivo («Primero ponte al día con tus pagos»), pero sin opciones de préstamo ni WhatsApp.

### 4.2 Qué préstamo se sugiere

Interés que debe cubrir: `N = Faltaᵢ`. Para cada plazo T posible (de 1 a `maxRequestTerm`), el monto es `⌈N / (tasa × T)⌉`, redondeado hacia arriba a múltiplos de $10. Debe ser como mínimo $10 y como máximo el `maxAmount` del grupo.

Se ofrecen **dos opciones**: el plazo más largo posible (monto menor) y 1 mes (pago único). Si ni con el máximo del grupo alcanza, se ofrece el máximo y se dice que «te acerca» a la meta, sin prometer que llega.

### 4.3 La fila y la caja

Los socios que pueden recibir una propuesta forman una **fila** (`rank`): primero quien más perdería en diciembre (lo que recibiría si llega − si no llega), luego quien menos se ha prestado en el ciclo, luego el nombre. Las propuestas por WhatsApp salen **de una en una** en ese orden (§6); a cada uno solo se le pregunta si su préstamo (la opción de menor monto) cabe en lo que el grupo puede prestar en ese momento (caja − solicitudes pendientes). La fila se recalcula antes de cada pregunta, con las cifras del momento: si alguien aceptó, su solicitud ya descuenta la caja.

### 4.4 «Si llegas / si no llegas»

Se calcula con **la misma función del cierre**, `calculateInterestDistribution`, sobre los participantes proyectados, dos veces: una con el socio sin préstamo y otra con el socio tomando la sugerencia. Se muestra redondeado a dólares, con «unos» y la aclaración de que es una estimación. Si el socio está suspendido, nunca recibe sugerencia (§4.1).

## 5. Qué ve cada uno

### 5.1 Socio (panel)

- **Préstamo:** la tarjeta «Tu interés en diciembre» muestra:
  - una barra con lo pagado frente a la meta, y cuánto falta;
  - la comparación «si llegas / si no llegas»;
  - **solo si SOMA le está haciendo la propuesta a él** (pregunta abierta de la ronda, §6): «Te reservamos uno de estos préstamos hasta …» con las mismas opciones del WhatsApp, cada una con el botón **Pedir**, que abre `LoanRequestForm` ya lleno. Los demás ven cuánto les falta, sin opciones, y que pueden pedir un préstamo en «Solicitar préstamo»;
  - si ya llega: «Ya llegas al 65 % ✓», sin más.
- **Inicio:** una línea con enlace a Préstamo, solo si le falta (o «Te reservamos un préstamo» si la propuesta es suya).
- **Datos:** `GET /loan-suggestions/mine/group/:slug` (`@Roles('user')`, `sub` del JWT) devuelve **solo sus números**, nunca los de otros socios ni la caja.

### 5.2 Administración

En Caja → Préstamos, una pestaña nueva **Camino al 65 %**, junto a Solicitudes:

- **Cifras:** socios que no llegarían, cuántos pueden recibir una propuesta, lo que el grupo puede prestar hoy e interés en riesgo.
- **La ronda del mes:** si está apagada, en prueba o en real; a quién se le está preguntando y hasta cuándo, quién sigue en la fila y cuántas preguntas, aceptadas, con «no» y sin respuesta lleva el mes.
- **Gráfico por socio:** interés pagado y por pagar frente a la marca del 65 % proyectado, con nombres completos «Apellidos - Nombres» y el estado (llega, en la fila, le estamos preguntando, aceptó, dijo que no, no respondió, excluido y por qué).
- **Gráfico de la caja:** lo que se puede prestar de enero a diciembre, con lo real hasta hoy y la proyección «al ritmo de hoy» frente a «con sugerencias». Una sola escala y una vista de tabla.
- **Detalle de cada socio** (al tocar su fila): interés pagado y por pagar, «si llega / si no», la propuesta de este mes y cómo terminó (o lo que se le propondría, o por qué no). Las propuestas quedan en `loan_suggestion_offers` (§7) y las solicitudes que crearon, en el historial de Solicitudes.
- **Datos:** `GET /loan-suggestions/group/:groupId` (`@Roles('admin')`).

## 6. WhatsApp: propuestas de una en una (decidido el 2026-12-07)

Escribirle a todos a la vez no sirve: tres personas toman préstamos y la caja ya no alcanza para los demás. Por eso SOMA **pregunta a una persona a la vez**, espera su respuesta y recién entonces pasa a la siguiente.

- **La ronda:** cada mes, desde el día siguiente al día de pago (`roundPeriod`, de enero a noviembre) hasta que empieza la del mes siguiente. Un cron cada 10 min (de 9:30 a 20:00 de Ecuador, reloj real, nunca `TimeService`; después de la corrida diaria del grupo, `privateMessagesDone`) da un paso (`LoanOffersService.step`):
  1. cierra lo resuelto solo: la pregunta vencida (`expired`) o la del socio que pidió desde la app (`accepted`, con esa solicitud);
  2. si hay una pregunta abierta en el grupo, espera;
  3. si no, recalcula todo y le pregunta al primero de la fila (§4.3) que no fue preguntado este mes y cuyo préstamo cabe en la caja (`nextOffer`).
- **La pregunta** (`buildLoanOfferMessage`): cuánto le falta, «Te reservamos uno de estos préstamos» con dos opciones numeradas (plazo largo y un mes), «si llegas / si no» y «Responde *1* o *2* para pedirlo, o *NO* si no interesa», con la hora límite: **24 horas** (`OFFER_TTL_HOURS`). Después se lo ofrece a otra persona.
- **La respuesta** llega por `POST /webhooks/whatsapp-text` (`LoanOffersService.tryAnswer`, antes que los comprobantes y el canal de administración), desde un teléfono (o chat) al que se le preguntó; `parseOfferAnswer` solo acepta mensajes cortos:
  - **1 o 2** (o «la 2», «dos», «sí» cuando hay una sola opción): se registra la solicitud con `LoanRequestsService.create` (mismas validaciones que en la app, motivo «Propuesta de SOMA…»; la administración recibe su aviso de siempre y la aprueba o rechaza) y se le confirma (`buildLoanOfferAcceptedMessage`). Si ya no se puede (pidió otra, cambió algo), `failed` y se le explica (`buildLoanOfferFailedMessage`).
  - **NO**: se cierra sin registrar nada (`buildLoanOfferDeclinedMessage`) y en el siguiente paso se le pregunta al siguiente.
  - **«Sí»** con dos opciones: se le pide el número (`buildLoanOfferWhichMessage`); sigue abierta.
  - Cualquier otro texto sigue su camino normal (comprobantes, pedidos de préstamo).
- **Una vez por mes:** a cada socio se le pregunta como mucho una vez por ronda; quien dijo que no o no respondió vuelve a la fila el mes siguiente, con cifras nuevas.
- **A quién:** la regla única de `messaging/recipients.ts` (`head_only` → al jefe, en tercera persona; puede responder cualquiera de los números que recibieron la pregunta).
- **Activación por grupo:** `modules_config.loanSuggestions = { enabled, test, since }`, con su endpoint (`GET/PUT /groups/:id/loan-suggestions`) y la tarjeta «Sugerencias de préstamo» en Configuración → Avisos y atrasos (solo grupos con bolsas). El guardado general de módulos lo preserva. Nace **apagado y en prueba**. Un grupo cerrado (`groups/group-closed.ts`) no envía.
- **Prueba:** la ronda funciona igual, pero cada pregunta le llega a la administración (canal o `ADMIN_WHATSAPP_PHONE`) como «🧪 Prueba: a <nombre> le llegaría esto»; la administración puede responder 1, 2 o NO para probar: no se crea ninguna solicitud y nada le llega al socio. Prueba y real llevan rondas separadas (`mode`).
- **Texto:** constructores puros en `loan-suggestion-message.ts`, en la galería (`message-previews.ts`) y en `message-wording.spec.ts`.
- **Aprobación:** **no se pasa a «A cada socio» en ningún grupo sin la confirmación del usuario.**

## 7. Implementación

- **Backend** `backend/src/loan-suggestions/` (módulo `LoanSuggestionsModule`; escribe solo en `loan_suggestion_offers`, las solicitudes con `LoanRequestsService`):
  - `loan-suggestions.ts`, puro: `computeSuggestions` (meta, opciones, prioridad y tope de caja, con `SUGGESTION_ITERATIONS = 3` y margen `SUGGESTION_MARGIN_PERCENT = 10`), `projectAttribution` (las bolsas con `computeCapitalBooks` + `computeCapitalCloseout`, sumando lo que falta cobrar de cada préstamo y los préstamos esperados; lo sugerido reemplaza el ritmo del mes actual), `paceFromLoans`/`paceFromPreviousCycle` y `projectCash`;
  - `loan-suggestions.service.ts`: reúne los datos (`getInterestDistribution` para el interés propio, `CapitalBooksService.loadBookInputs`, `loadGroupCash` menos solicitudes pendientes, `maxRequestTerm`, `failedMonths`, estado de cuenta de la caja para los meses pasados) y la configuración;
  - `loan-suggestions.controller.ts`: `GET /loan-suggestions/mine/group/:group` (`@Roles('user')`, solo sus números), `GET /loan-suggestions/group/:group` (admin) y la configuración;
  - `loan-offers.service.ts`: la ronda (`step`), las respuestas (`tryAnswer`, llamado desde `ReceiptsTextWebhookService`) y lo que leen los paneles;
  - `loan-suggestion-notifier.service.ts`: cron `*/10 8-19` Ecuador, un paso por grupo abierto y encendido;
  - `loan-suggestion-message.ts`: la pregunta y sus respuestas, en la galería y en `message-wording.spec.ts`;
  - puras también: `nextOffer`, `parseOfferAnswer` y `roundPeriod`.
- **Frontend:**
  - pura en `lib/loanSuggestions.ts` (textos, barras y geometría del gráfico, con pruebas);
  - socio: `components/user/panel/LoanSuggestionCard.tsx` en Préstamo (`useLoanSuggestion`) y una línea en Inicio que reemplaza la invitación genérica a pedir préstamo; `LoanRequestForm` acepta `initial` para llegar lleno;
  - admin: pestaña «Camino al 65 %» en Caja → Préstamos (`loan-suggestions/LoanGoalView.tsx`, trae sus propios datos) y `LoanSuggestionsSetting.tsx`;
  - proxies `api/user/groups/[slug]/loan-suggestions` y `api/admin/groups/[slug]/loan-suggestions[/config]`.
- **Migración `1789240000000_loan-suggestion-offers`:** tabla `loan_suggestion_offers` (una fila por pregunta: opciones congeladas, `status` asked/accepted/declined/expired/failed, `reply_keys`, `expires_at`, `loan_request_id`), con a lo sumo una abierta por grupo y modo y una por socio, ronda y modo. Se aplica después del despliegue (`migrate:up:prod`); hasta entonces la ronda no corre y los paneles se ven sin propuestas. La configuración va en `modules_config`.
- **Pruebas:** `loan-suggestions.spec.ts` (opciones, ritmo, atribución proyectada, exclusiones, tope de caja, prioridad, caja proyectada), `message-wording.spec.ts`, `lib/loanSuggestions.test.ts` y `test/loan-suggestions-db.e2e-spec.ts` con Postgres real: el atribuido proyectado con los préstamos vigentes es **al centavo** el que da el cierre cuando terminan de pagarse; el socio solo ve lo suyo; la ronda en prueba pregunta a uno, espera, vence a las 24 horas y pasa al siguiente, y un NO lo cierra; en real, responder 1 registra la solicitud y repetir la respuesta no crea otra.

## 8. Decisiones (2026-12-07)

1. **Margen:** 10 % sobre la meta para calcular el préstamo; al socio se le muestra la meta real (el 65 %).
2. **Ignorados:** tras 2 sugerencias sin pedir nada, no más WhatsApp ese ciclo.
3. **Atrasos:** el socio excluido ve cuánto le falta y el motivo, sin opciones de préstamo.
4. **Ritmo:** promedio de los últimos 3 meses completos del ciclo; sin meses completos (enero), el del grupo del año anterior que comparte más socios (enero a noviembre ÷ 11, escalado por socios).

5. **Propuestas de una en una** (pedido del usuario): una pregunta a la vez por grupo, 24 horas para responder, respuesta 1, 2 o NO; aceptar crea la solicitud (la administración aprueba); solo a socios sin préstamo vigente; las opciones del panel solo las ve quien tiene la propuesta abierta. Reemplaza el WhatsApp mensual a todos y la regla de «2 sugerencias ignoradas».

## 9. Cómo encenderlo

1. Desplegar y aplicar la migración (`npm run migrate:up:prod` en el contenedor del backend).
2. Revisar en Caja → Préstamos → «Camino al 65 %» que las cifras tengan sentido.
3. Configuración → «Sugerencias de préstamo»: encender **en prueba**. Desde el día siguiente al día de pago, cada pregunta te llega a ti; responde 1, 2 o NO para probar.
4. Solo con el visto bueno del usuario, pasar a «A cada socio».
