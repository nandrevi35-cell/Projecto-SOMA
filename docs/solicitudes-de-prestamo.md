# Solicitudes de préstamo

El socio pide un préstamo desde su panel (Resumen → **Solicitar préstamo**) y la administración lo aprueba, lo aprueba con cambios o lo rechaza desde **Caja → Préstamos → Solicitudes**. Hasta noviembre de 2026 los préstamos solo los creaba la administración con «Generar préstamo»; ese camino sigue igual.

## Reglas de negocio (decididas con el usuario, 2026-11-23)

- **El socio propone monto, plazo y, si quiere, un motivo.** El plazo va de 1 mes hasta diciembre del ciclo: las cuotas empiezan el mes siguiente y ninguna puede pasar de diciembre (`assertLoanWithinCycle`).
- **Monto:** mínimo $1.00 y máximo el «Monto máximo» configurado en el grupo (`modules_config.loans.maxAmount`, 0 = sin límite).
- **Una sola solicitud pendiente por socio y grupo.** Para pedir otra, cancela la pendiente o espera la respuesta.
- **No se puede pedir si los meses del préstamo chocan con cuotas de otro préstamo** (misma regla que `assertNoOverlappingLoanInstallments`). El plazo máximo que se ofrece ya se corta en el primer mes ocupado; si el mes siguiente ya tiene una cuota, el socio ve por qué no puede pedir.
- **Socios suspendidos o liquidados no pueden pedir**, ni se les puede aprobar.
- **La administración puede cambiar monto y plazo al aprobar.** El préstamo usa siempre la tasa vigente del grupo al aprobar; si cambió desde que el socio pidió, cuenta como cambio.
- **Liquidez:** si el monto supera la liquidez disponible, la pantalla de aprobación lo advierte y pide confirmar; no lo bloquea (igual que «Generar préstamo»). El socio nunca ve la liquidez del grupo.

## Flujo y estados

`pending` → `approved` | `rejected` | `cancelled`. Una solicitud resuelta no vuelve a cambiar.

| Acción | Quién | Qué pasa |
|---|---|---|
| Crear | Socio | Valida las reglas de arriba y guarda la solicitud con la tasa vigente. Avisa por WhatsApp a `ADMIN_WHATSAPP_PHONE`. |
| Cancelar | Socio | Solo la suya y solo si está pendiente. Queda en el historial como «Cancelada por el socio». |
| Aprobar | Administración | En **una transacción**: bloquea la fila (`FOR UPDATE`), comprueba que siga pendiente, crea el préstamo con `LoansService.createLoanWithClient` (las mismas validaciones y el mismo cronograma que «Generar préstamo») y marca la solicitud con `loan_id`, monto y plazo aprobados. Dos clics simultáneos crean un solo préstamo: el segundo recibe «Esta solicitud ya fue aprobada». |
| Rechazar | Administración | Exige un motivo (mín. 3 caracteres), que se guarda y se envía al socio. No se crea nada. |

La fecha del préstamo es el reloj del negocio (`TimeService.now()`), igual que el `simulatedDate` que manda `LoanRequestModal`; las marcas `created_at`/`resolved_at` son la hora real.

Si después se elimina un préstamo creado desde una solicitud (solo se puede si no tiene pagos), `loan_id` queda en NULL y la solicitud sigue como aprobada; el socio y la administración ven que «el préstamo se anuló después».

## WhatsApp

Todos los textos están en `backend/src/loans/loan-request-message-builder.ts`, tienen ejemplo en la galería (`message-previews.ts`) y se envían después del COMMIT por `NotificationQueueService`. Cada aviso se registra en `notification_logs` con una `receipt_key` única (`loan-request:<id>:new|rejected|adjusted`), así un reintento nunca duplica el mensaje.

- **Nueva solicitud → administración** (`custom` / `loan_request_admin`): socio, grupo, monto, plazo y motivo.
- **Rechazo → socio** (`loan_disbursed` / `loan_request_rejected`): aclara que no se registró ningún préstamo y da el motivo.
- **Aprobada con cambios → socio** (`loan_disbursed` / `loan_request_adjusted`): solo lo que cambió (monto, plazo o tasa) y la nota de la administración. Llega **antes** del plan de pago.
- **Aprobada → socio:** el plan de pago de siempre (`notifyLoanPlan`, idempotente por `loans.notified_at`).

Sin teléfono registrado no se envía nada al socio; sin `ADMIN_WHATSAPP_PHONE`, no se avisa a la administración.

## Implementación

- **Tabla** `loan_requests` (migración `1788800000000_loan-requests.ts`): monto, plazo y tasa pedidos; `approved_amount`/`approved_term_months`; `resolution_note` (motivo del rechazo o nota de aprobación); `resolved_by` (texto: `'admin'` o el id del socio que canceló); `loan_id`. Índice único parcial `(group_id, user_id) WHERE status = 'pending'` y CHECKs de coherencia (pendiente ⇔ sin `resolved_at`, rechazo con motivo, aprobación con monto y plazo).
- **Backend** `backend/src/loans/`: `loan-requests.service.ts` (`maxRequestTerm` es puro), `loan-requests.controller.ts`, DTOs en `dto/loans.dto.ts`.
  - Socio (`@Roles('user')`, siempre el `sub` del JWT, nunca un `userId` del cliente): `GET /loan-requests/mine/group/:slugOrId` (sus solicitudes + `eligibility`: si puede pedir, por qué no, plazo y monto máximos, tasa, día de pago, primer mes), `POST /loan-requests`, `POST /loan-requests/:id/cancel`.
  - Administración (`@Roles('admin')`): `GET /loan-requests/group/:groupId`, `POST /loan-requests/:id/approve` (`amount`, `termMonths`, `note` opcionales), `POST /loan-requests/:id/reject` (`reason`).
- **Frontend:** proxies en `app/api/user/groups/[slug]/loan-requests`, `app/api/user/loan-requests/[id]/cancel` y `app/api/admin/loan-requests/...`, con cuerpos exactos (`lib/apiPayloads.ts`). La vista previa de cuotas sale de `lib/loanSchedule.ts` (`buildLoanSchedule`, `maxLoanTermForCycle`), que también usa `LoanRequestModal`: misma fórmula que el backend (`computeLoanSplit` + `splitCents`). Socio: `components/user/resumen/LoanRequestsCard.tsx` y `LoanRequestForm.tsx`, hook `useLoanRequests`. Administración: `components/admin/groups/[slug]/loan-requests/` (bandeja, aprobar, rechazar), estado y handlers en `useGroupPageLogic.ts`, aviso y contador en Caja (`PagosTab.tsx`).
- **Pruebas:** `loan-requests.service.spec.ts` (reglas, permisos, idempotencia, orden de los avisos), caso con Postgres real en `test/ledger-db.e2e-spec.ts` (doble aprobación simultánea → un préstamo, `LEDGER_INTEGRITY_SQL` limpio), `lib/loanSchedule.test.ts`, `lib/loanRequests.test.ts` y `lib/apiPayloads.test.ts`.

## Despliegue

La migración **no** se aplica sola: después de desplegar el código, `npm run migrate:up:prod` dentro del contenedor del backend (ver CLAUDE.md → Deployment). Mientras no se aplique, el Resumen del socio no muestra la tarjeta (la consulta falla y la tarjeta no se dibuja) y la bandeja del admin queda vacía; el resto de la app no se ve afectado.
