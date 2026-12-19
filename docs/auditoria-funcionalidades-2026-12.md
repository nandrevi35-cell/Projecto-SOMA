# Auditoría de funcionalidades (15 de diciembre de 2026)

En diciembre varias sesiones en paralelo agregaron muchas funciones (PR #104 a #151): mensajes
en grupos, canal de administración, pago de gestión, camino al 65 %, cuenta adicional, pagar
con ahorro, fondo del cierre, app 0.4.0 y optimización. Esta auditoría busca lógica repetida,
lógica que no trabaja como debería y lo que se puede unificar u optimizar.

## Cómo se hizo

- Se leyó el código de backend, web y app contra `CLAUDE.md` y los `docs/` de cada función.
- Se buscaron con scripts: parámetros SQL reutilizados (`SET col = $n … CASE WHEN $n =`), DTO sin
  decoradores, endpoints sin uso, exportaciones sin uso y copias de «hoy en Ecuador».
- Cada error de dinero se confirmó en **Postgres real**: la prueba
  `backend/test/savings-fines-db.e2e-spec.ts` se subió primero sola, el CI la hizo fallar en los
  cuatro casos, y recién después se subió la corrección (PR #152).
- **Producción no se consultó:** el permiso para entrar por SSH fue denegado en esta sesión. Abajo
  van las consultas de solo lectura para saber si algún caso ya ocurrió.

Prioridad: primero lo que mueve dinero de los socios, después lo que muestra números distintos,
al final la limpieza.

---

## A. Errores que afectan dinero — corregidos en el PR #152 (falta fusionar)

Los seis están en el mismo motor: `settleMemberSavings` (Suspensión → «Liquidar con ahorro»,
cobro al aval y «Pagar con ahorro» en Caja) y dos acciones de Suspensión.

| # | Qué pasaba | Dónde | Riesgo |
|---|---|---|---|
| A1 | **Pagar con ahorro un cargo vencido que no alcanza a cubrirse.** La multa se cobra primero y queda en los traspasos, pero no en `charges.fine_amount`. El cargo parece tener más base pagada de la real y el libro marca `multa_distinta_de_asignada`. | `charges-suspension.service.ts`, rama del cargo parcial | Alto: un socio con atrasos pagando con su ahorro de diciembre es el caso normal. |
| A2 | **Multa cobrada dos veces.** Si el cargo ya tenía un abono con multa por comprobante, al terminar de pagarlo con ahorro se cobraba otra vez la multa entera (no solo la que faltaba) y se pisaba la multa ya registrada. | `finalizeTarget` | Alto: el socio pierde ahorro de más. En la prueba: $12.10 en vez de $11. |
| A3 | **Borrar cuotas pendientes (Suspensión) borraba una cuota parcial pagada con ahorro.** El traspaso quedaba sin destino (`to_charge_id` NULL): el ahorro salía del socio y no llegaba a ningún lado. **El chequeo nocturno no lo detecta.** | `deletePendingFeesForMember` | Medio: hace falta liquidar con ahorro y después borrar cuotas. |
| A4 | **Consolidar capital borraba cuotas con abono.** Sus `voucher_allocations` se borraban en cascada: el comprobante quedaba sin repartir y lo cobrado desaparecía de los reportes. «Deshacer» no lo devolvía. | `consolidateLoanCapital` | Medio: socio que se retira habiendo abonado parte de una cuota. |
| A5 | **Condonar el interés de una cuota con abono** la dejaba en $0 con dinero adentro (`base_sobrepagada`). | `waiveLoanInterest` | Bajo: lo cobrado seguía contado, solo el libro alertaba. |
| A6 | **Dos acciones a la vez podían usar el mismo ahorro.** Pagar con ahorro no tomaba el candado del grupo que sí toman el egreso con ahorro y el pago de gestión. | `settleMemberSavings` | Bajo: hace falta que coincidan en el mismo segundo. |

**Corrección (PR #152):**
- A1 y A2: el cargo guarda la multa cobrada (la anterior más la de ahora), y solo se cobra la
  multa que falta. Es el mismo criterio de `computeLiveFineForCharge.outstanding` que usan los
  pagos con comprobante y el fondo del cierre.
- A3: se omite una cuota que recibió ahorro, igual que una con comprobante.
- A4: solo se consolidan cuotas sin dinero; la cuota con abono queda como está.
- A5: el monto nunca baja de lo ya cobrado.
- A6: el candado `capital:<grupo>` va al inicio.

Ningún monto ya registrado se reescribe: solo cambian las acciones nuevas.

**¿Ya pasó en producción?** A1, A2, A4 y A5 habrían disparado la alerta nocturna del libro por
WhatsApp (`multa_distinta_de_asignada`, `base_sobrepagada`, `comprobante_mal_repartido`). Si
esa alerta nunca llegó, no pasó. A3 no alerta. Consultas de solo lectura:

```sql
-- A3: traspasos de ahorro sin cargo destino u origen (debería dar 0)
SELECT id, amount, date FROM internal_transfers WHERE to_charge_id IS NULL OR from_charge_id IS NULL;
-- A1/A2/A4/A5: el chequeo completo (también GET /charges/integrity-check)
```

## A bis. Segunda pasada — corregidos en el PR #154 (falta fusionar)

Todos son del mismo tipo: una acción deshace o reutiliza dinero que otra ya contó. Dos casos
importan ahora mismo, porque el cierre 2026 se aprueba en estos días:
- **A9:** liquidar con ahorro con el cierre ya aprobado.
- **A8:** borrar un pago que el cierre aprobado ya contó.

| # | Dónde | Qué pasaba | Qué se hizo |
|---|---|---|---|
| A7 | Borrar comprobante (`deleteVoucherWithClient`) | Se podía borrar el comprobante de una cuota o agasajo cuyo ahorro ya había pagado algo. Ese algo podía ser una deuda («Pagar con ahorro», Suspensión, aval), un egreso «Con su ahorro» o un anticipo del pago de gestión. Ese pago quedaba hecho con un ahorro que ya no existe. Con una deuda, la alerta nocturna lo detecta (`traspaso_mayor_que_ahorro`). Con un egreso, nada lo detecta, y el cierre devolvería menos de cero. | Se rechaza y se pide deshacer primero ese uso. Toma el lock `capital:<grupo>`, el mismo que esos pagos. |
| A8 | Borrar comprobante con el cierre aprobado | Las entregas salen de la foto que se toma al aprobar el cierre. Borrar un pago que ya estaba en la foto hacía entregar dinero que nunca entró a la caja. | Se rechaza si el comprobante es anterior a la aprobación. Los pagos posteriores se borran igual que antes. No existe forma de reabrir un cierre. |
| A9 | «Liquidar con ahorro» (Suspensión) y cobro al aval con el cierre aprobado | El ahorro ya es la entrega de cada socio. Usarlo para pagar deudas lo entregaba dos veces. «Pagar con ahorro» de Caja y el egreso con ahorro ya lo bloqueaban; `settleMemberSavings` no. | Se rechaza y se indica usar «Descontar» del fondo del cierre. |
| A10 | «Deshacer» en Suspensión y en «Pagado con ahorro» con el cierre aprobado | Deshacer una acción que el cierre ya contó reabría deudas y devolvía ahorro sin cambiar la entrega. El «deshacer» del egreso con ahorro ya lo bloqueaba. | Se rechaza si la acción es anterior a la aprobación. |
| A11 | Pago automático de la gestión (cron del día siguiente al vencimiento) con el cierre aprobado | La gestión impaga se cubría con un anticipo del ahorro del socio. Ese ahorro el cierre ya lo entrega entero. La documentación supone que el pago ocurre antes de aprobar. En diciembre de 2026 el corte es el 16. | Con el cierre aprobado, lo que falta lo pone el grupo y queda como deuda del socio, que se cobra con «Descontar» del fondo. |
| A12 | Ahorro voluntario de diciembre con el cierre aprobado | El sobrante se guardaba como cuota de diciembre que la foto del cierre no incluye. Nunca se devolvía. | Se rechaza. Un comprobante automático va a revisión. |

Prueba contra Postgres real: `test/voucher-delete-used-savings-db.e2e-spec.ts`.
- Los dos primeros commits del PR llevan solo la prueba. En CI fallaron los tres casos de A7 y A8: los borrados se hacían, y el primero dejó el libro descuadrado.
- Con la corrección pasa.

---

## A ter. Encontrado y no corregido (decide el usuario)

- **Una cuota o agasajo atrasado que se paga después de aprobar el cierre no se devuelve nunca.**
  - Causa: la foto del cierre solo incluye el ahorro pagado hasta ese momento. Pagos después de aprobar, sea por WhatsApp automático o registrados a mano, entran a la caja, pero no a la entrega del socio.
  - Lo mismo pasa con el interés de un préstamo cobrado después de aprobar: queda en la caja y no se reparte.
  - Opciones:
    1. Exigir, para aprobar, que no haya cuotas ni agasajo pendientes. Suspender o borrar antes.
    2. Rechazar después de aprobar los pagos de cuota y agasajo.
    3. Sumar esos pagos tardíos a la entrega del socio, como hoy se hace con la recuperación en los grupos con bolsas.
  - Para el cierre 2026 conviene revisar, antes de aprobar, quién tiene cuotas o agasajo pendientes.
- **Ahorro extra con el cierre aprobado (solo grupos con bolsas, desde diciembre de 2027).**
  - Qué falta: `ExtraSavingsService` no revisa el cierre al pedir, aprobar o entregar un retiro, ni al registrar un depósito.
  - Retiro después de aprobar: el cierre ya incluyó ese ahorro extra completo, así que se entregaría dos veces.
  - Depósito después de aprobar: no está en la foto y no se devolvería.
  - Préstamos y actividades no tienen el problema: ninguno puede crearse en diciembre.
  - El arreglo es pequeño, el mismo bloqueo que A9. No urge hasta diciembre de 2027.
- **Reestructurar préstamo pierde un centavo de capital.**
  - Causa: `restructureLoan` calcula el capital que falta como `monto ÷ plazo × meses pagados`. No usa lo que realmente sumaban las cuotas pagadas.
  - Ejemplo, $100 a 3 meses: las cuotas son 33.33, 33.33 y 33.34. Si se reestructura con 2 pagadas, la última queda en 33.33. El socio paga 99.99 y el centavo falta en las bolsas de quien financió.
  - Arreglo: restar las cuotas de capital pagadas reales. Solo afecta reestructuras futuras.

---

## B. Lógica repetida que da números distintos

Aquí no se cambió nada: cada punto necesita una decisión.

### B1. La multa en vivo está calculada en unos 10 lugares del frontend, con dos bases distintas

Prioridad: **alta**.

- **Backend, panel del socio y Suspensión:** calculan la multa sobre lo que **falta** de la base
  (`computeFineBase`; `memberFinance` usa `pendingBase`; `suspensionModel` igual).
- **Pantallas del administrador:** la calculan sobre el **monto completo** del cargo. Son el panel
  de pago (`MemberPaymentPanel.getFineBaseAmount` y `PaymentPanelFooter`), la matriz anual
  (`AnnualMatrix.fineBaseFor`), el detalle de celda (`CellDetailPopover`) y el resumen de Caja
  (`groupPageDerived`).
- **Ninguna del frontend resta la multa ya cobrada** de un abono anterior. El backend sí la resta.

Efecto con un abono parcial vencido (con la regla real de 12,5 % + 2,5 % diario):
- el administrador ve más multa que el socio;
- si registra «todo», el backend rechaza el pago («La multa aplicada… supera el valor
  pendiente») y parece que el botón no funciona;
- el socio ve otra vez una multa que ya pagó.

Es el mismo tema abierto en `auditoria-reglamento-2026.md` (H1: base de multas en pagos parciales).

**Propuesta:**
- Una sola función pura `liveFine(charge, loan, config, now)` en `utils/financialUtils.ts`, copia
  de `computeFineBase` + `outstanding`.
- Agregar sus vectores a `shared/fine-vectors.json`, para que backend y frontend no se separen.
- Que todas las pantallas la usen.

Ojo: **cambia números que ve el administrador.** Bajan a lo que el backend ya cobra. El socio solo
ve un cambio cuando ya había pagado parte de la multa.

### B2. Dos fórmulas para «el efectivo de la caja»

Prioridad: **media**.

- `loadGroupCash` (`capital/group-cash.ts`): lo usan la liquidez para prestar, el Fondo SOMA, el
  camino al 65 % y el cierre con bolsas.
- `getMonthlyMetrics.physicalCash` (`charges-reports.service.ts`): lo usan la tarjeta «Capital
  disponible» del Resumen y el estado de cuenta.

El comentario de las dos dice «misma fórmula», pero no lo es:

| | `loadGroupCash` | `physicalCash` |
|---|---|---|
| Pagos de gestión | Los excluye | Los suma |
| Lo que sale hacia la administración | Resta los anticipos abiertos | Resta las liquidaciones de gestión |
| Ahorro que paga gestión (traspaso) | Lo resta | No lo mira |

Difieren en **la gestión cobrada que todavía no se entregó**. En un grupo sin «pago de gestión»
encendido (el 2026) eso es **toda la gestión del año**. La prueba
`admin-fee-payout-db.e2e-spec.ts` ya lo deja escrito: caja $40, tarjeta $41.

**Propuesta:**
- Decidir cuál es la verdad: ¿la gestión cobrada está en la caja hasta que se entrega?
- Dejar una sola función, que use también la tarjeta.

Cambia un número que ve el administrador, no el socio.

### B3. «Ahorro disponible de un socio»: cinco cálculos del mismo número

Prioridad: **media**.

| Dónde | Diferencia |
|---|---|
| Cierre anual (`draftMembers`) | La referencia. |
| Pagar con ahorro y Suspensión (`settleMemberSavings`) | No usa cuotas **parciales** como fuente. |
| Egreso con ahorro (`liquidity-savings.service.ts`) | Solo cuota; corta en `period <= diciembre`. |
| Pago de gestión (`admin-fee-payout.service.ts availableSavings`) | Cuota y agasajo. |
| Libro (`anticipo_gestion_mayor_que_ahorro`) | — |

Hoy coinciden en lo que importa, pero cada función nueva que gaste ahorro tiene que acordarse de
restar las otras tres (anticipos de gestión, egresos con ahorro, traspasos).

**Propuesta:** una función `savingsByMember(q, groupId)` en `capital/`, usada por las cinco. El
único cambio de comportamiento sería permitir cuotas parciales como fuente en Suspensión; se
puede mantener la exclusión si se prefiere.

### B4. «Hoy en Ecuador» copiado unas 30 veces

Prioridad: **baja**, solo limpieza.

- **Backend:** 19 funciones con el mismo `Intl.DateTimeFormat`: `ecuadorDateKey` ×4 en gestión
  personal, `ecuadorToday` ×2, `ecuadorDay` ×2, `ecuadorYearMonth` ×2, `ecuadorYear`,
  `ecuadorMinutes`…
- **Frontend:** 10 copias más, y el mismo `Intl` escrito a mano en unos 40 archivos.

Hoy todas dan lo mismo, pero `ecuadorYMD` ya costó ~170 ms en Caja por crear el formateador en
cada llamada.

**Propuesta:** `backend/src/common/ecuador-time.ts` y `frontend/src/lib/ecuadorTime.ts` (día,
mes, año, minutos, inicio de día), con el formateador creado una vez. No cambia ningún número.

### B5. Reloj simulado en fechas de auditoría

Prioridad: **baja**.

`AuthService.register` y `updateUser` guardan `created_at` y `updated_at` con `TimeService`. Va
contra la regla de `CLAUDE.md`: los sellos de auditoría usan el reloj real. Cambiarlo a `NOW()`.

---

## C. Optimización y código muerto

Prioridad: **baja**.

- **C1.** `memberFinance.ts`: `buildMatrix`, `pendingComposition`, `conceptBreakdown`,
  `savingsSeries` y `availableYears` ya no tienen pantalla; solo los usan sus tests. Se pueden
  borrar.
- **C2.** `POST /charges/migrate-voucher-url` y `POST /charges/group/:id/migrate-loan-split`
  (`ChargesMigrationsService`) son migraciones de una sola vez, ya aplicadas, y siguen expuestas
  al administrador. Retirarlas.
- **C3.** `computeLiveFineForCharge` lee la configuración del grupo (y el préstamo) una vez **por
  cargo**. Se llama en cada cargo de un pago y en cada cargo del fondo del cierre. Pasar la
  configuración una sola vez.
- **C4.** Quedan dos redondeos de dinero a mano (`Math.round(x * 100) / 100`):
  `lib/fineHistory.ts` y `components/admin/personal/Forms.tsx`. Cambiarlos a `roundMoney`.
- **C5.** Hay cinco formas de «pagar con ahorro», pero solo **tres motores**, y está bien así:
  - `settleMemberSavings`: Suspensión, cobro al aval y Caja. Usa traspasos entre cargos.
  - Egreso con ahorro: los egresos no son cargos.
  - Fondo del cierre: es después de aprobar el cierre, con comprobante interno.

  No conviene unirlos más. Sí conviene compartir el cálculo de B3.

---

## D. Revisado y correcto

- **Parámetros SQL reutilizados:** ninguno nuevo. El único que el script señala
  (`notification-queue.service.ts finish`, `$3`) compara texto con una columna `text`, así que no
  falla.
- **DTO:** todos los `@Body()` tienen clase con decoradores. Los cuerpos nuevos (fondo del cierre,
  pagar con ahorro, cuenta adicional) coinciden con `apiPayloads.ts`.
- **Rutas de socio:**
  - todas quedan acotadas (`assertCanReadMemberAccount`, `memberAccountId`, `@PersonalOwner`);
  - vincular un grupo a la gestión personal exige ser administrador de ese grupo.
- **Reloj real en envíos:** ningún envío ni cron lee `TimeService`. Solo lo usan la fecha del
  préstamo aprobado, los paneles del camino al 65 % y B5.
- **Borrados:** `deleteCharge`, «Eliminar cuotas», quitar socio, borrar préstamo y borrar usuario
  revisan dinero antes, traspasos incluidos. Los dos que no lo hacían son A3 y A4.
- **Cuenta adicional:**
  - nace con WhatsApp verificado, así que no dispara la alerta de registros sin verificar;
  - el trigger la deja siempre en `head_only` con su dueño;
  - no recibe propuestas del camino al 65 %;
  - no puede ser aval ni responsable.
- **SOMA como socio:** sin gestión en «Crear valores del año» ni en «Cuotas del socio nuevo». Sus
  avisos van a su responsable.
- **Fondo del cierre:**
  - cobra solo la multa pendiente (`outstanding`);
  - cada cargo pasa por el tope de `applyVoucherWithClient`;
  - no paga cuotas, agasajo ni ahorro extra;
  - la caja queda igual, salvo cuando paga gestión, que se comporta como cualquier pago de
    gestión (ver B2).
- **App móvil:** el gateway reutiliza `memberFinance`. Las pantallas nativas viejas solo quedan
  para las consultas del administrador. No se encontró lógica de dinero propia.

---

## E. Qué decide el usuario

1. Fusionar los **PR #152** (A1–A6) y **#154** (A7–A12). Conviene hacerlo antes de aprobar el
   cierre 2026. Después, revisar en producción la consulta de A3.
2. **B1** (multa en las pantallas del administrador): ¿se unifica, aceptando que cambien los
   números del administrador?
3. **B2:** para 2026 no importa (decisión del usuario, 15/12/2026: el grupo está por cerrar). Queda
   decidir para 2027 si la gestión cobrada y no entregada está en la caja.
4. **B3, B4, B5 y C:** limpieza sin cambio de números. ¿Se hace y en qué orden?
5. **A ter:**
   - qué hacer con las cuotas pagadas después de aprobar el cierre (es lo más urgente);
   - el bloqueo del ahorro extra con el cierre aprobado;
   - el centavo de la reestructura.
