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

## Historial (administración)

En **Caja → Préstamos → Solicitudes**, debajo de las pendientes, está el historial completo del ciclo (`components/admin/groups/[slug]/loan-requests/LoanRequestsHistory.tsx`, lógica pura en `lib/loanRequestHistory.ts`, datos de `GET /loan-requests/group/:groupId/history`):

- **Cifras del ciclo:** % aprobadas (sobre las que se decidieron), monto prestado desde solicitudes frente a lo pedido, respuesta típica (mediana de horas entre pedir y aprobar/rechazar) y pedidos por WhatsApp.
- **Barras por mes** (Ene–Dic, día de Ecuador) por cómo terminaron, con los pedidos por WhatsApp rayados; tocar un mes filtra la lista.
- **Filtros** por estado y búsqueda por socio, motivo o nota (sin importar tildes).
- **Cada solicitud** muestra cómo va el préstamo que creó (pagado de capital + interés sin multas, cuotas vencidas, próxima cuota). Al abrirla, su **línea de tiempo**: pedido, aviso a la administración, respuesta (con motivo o nota), avisos al socio con su estado de entrega (`notification_logs.receipt_key = loan-request:<id>:…`), plan de pago enviado (`loans.notified_at`) y avance del préstamo.
- **Descargar CSV** de lo filtrado (UTF-8 con BOM para Excel; las celdas que empiezan con `= + - @` se escapan para que no se ejecuten como fórmula).

## Pedidos por WhatsApp

Los préstamos se piden desde SOMA. Si un socio escribe al número de SOMA algo como «quiero un préstamo», «me pueden prestar 100?» o «cómo pido un préstamo», SOMA le responde con los pasos y el enlace al video tutorial `https://bancasoma.online/ayuda/prestamo` (`buildLoanInquiryReplyMessage`, con ejemplo en la galería). Si ya tiene una solicitud en revisión, se le recuerda esa en vez del enlace.

- **Detección** (`backend/src/loans/loan-request-intent.ts`, pura): exige intención de *pedir* y descarta los mensajes sobre pagar un préstamo existente (pago, cuota, abono, comprobante, transferencia, deuda, interés…), que son la mayoría de los que mencionan «préstamo».
- **Cuándo responde** (`receipts/loan-inquiry.service.ts`, desde `POST /webhooks/whatsapp-text`): por privado o en un grupo de WhatsApp donde está SOMA, solo si el texto no acompaña a un comprobante (ventana de correlación) y solo a números de socios. Al mismo número se le responde como máximo una vez cada 72 h; los demás pedidos se registran igual.
- **En un grupo de WhatsApp:** n8n manda como remitente al participante que escribió (`participantAlt`, o `participant`), no el chat. Si el chat está vinculado a un grupo de SOMA (`savings_groups.whatsapp_chat_jid`, el mismo vínculo de los comprobantes), el socio se busca **en ese grupo** (quien no es socio de él no recibe respuesta) y la solicitud en revisión se busca ahí; si no está vinculado, se busca en todos sus grupos. La respuesta va **por privado**, para no llenar el chat del grupo, y empieza con «Vimos tu mensaje en el chat del grupo…», con el nombre del grupo. Si WhatsApp oculta el número del participante (solo llega un identificador `@lid`), no se lo puede identificar y no se responde.
- **Registro:** `loan_whatsapp_inquiries` (migración `1789220000000`) con el resultado (`replied`, `already_pending`, `repeated`, `unknown_sender`); aparecen en el historial. La respuesta pasa por la cola durable con `receipt_key = loan-inquiry:<mensaje>`, así un reenvío de n8n no responde dos veces.
- **El video** no está en el repositorio: se sirve desde el volumen del servidor (`TUTORIALS_PATH`, por defecto `RECEIPTS_STORAGE_PATH/tutorials`, en el host `/var/lib/soma/receipts/tutorials/prestamo.mp4` y su portada `prestamo.jpg`) por `GET /tutorials/:archivo` (público, con `Range` para los reproductores del celular); `/api/tutoriales/:archivo` lo reescribe el middleware de Next directo al backend (una ruta de API no sirve: Next 16 quita el `Content-Length`, y sin él Cloudflare no atiende rangos y el iPhone no reproduce) → la página `/ayuda/prestamo`. Para reemplazarlo basta con subir el archivo nuevo; no hace falta desplegar. Cómo se genera: `docs/tutorial-video/README.md`.

## Implementación

- **Tabla** `loan_requests` (migración `1788800000000_loan-requests.ts`): monto, plazo y tasa pedidos; `approved_amount`/`approved_term_months`; `resolution_note` (motivo del rechazo o nota de aprobación); `resolved_by` (texto: `'admin'` o el id del socio que canceló); `loan_id`. Índice único parcial `(group_id, user_id) WHERE status = 'pending'` y CHECKs de coherencia (pendiente ⇔ sin `resolved_at`, rechazo con motivo, aprobación con monto y plazo).
- **Backend** `backend/src/loans/`: `loan-requests.service.ts` (`maxRequestTerm` es puro), `loan-requests.controller.ts`, DTOs en `dto/loans.dto.ts`.
  - Socio (`@Roles('user')`, siempre el `sub` del JWT, nunca un `userId` del cliente): `GET /loan-requests/mine/group/:slugOrId` (sus solicitudes + `eligibility`: si puede pedir, por qué no, plazo y monto máximos, tasa, día de pago, primer mes), `POST /loan-requests`, `POST /loan-requests/:id/cancel`.
  - Administración (`@Roles('admin')`): `GET /loan-requests/group/:groupId`, `POST /loan-requests/:id/approve` (`amount`, `termMonths`, `note` opcionales), `POST /loan-requests/:id/reject` (`reason`).
- **Frontend:** proxies en `app/api/user/groups/[slug]/loan-requests`, `app/api/user/loan-requests/[id]/cancel` y `app/api/admin/loan-requests/...`, con cuerpos exactos (`lib/apiPayloads.ts`). La vista previa de cuotas sale de `lib/loanSchedule.ts` (`buildLoanSchedule`, `maxLoanTermForCycle`), que también usa `LoanRequestModal`: misma fórmula que el backend (`computeLoanSplit` + `splitCents`). Socio: `components/user/resumen/LoanRequestsCard.tsx` y `LoanRequestForm.tsx`, hook `useLoanRequests`. Administración: `components/admin/groups/[slug]/loan-requests/` (bandeja, aprobar, rechazar), estado y handlers en `useGroupPageLogic.ts`, aviso y contador en Caja (`PagosTab.tsx`).
- **Pruebas:** `loan-requests.service.spec.ts` (reglas, permisos, idempotencia, orden de los avisos), caso con Postgres real en `test/ledger-db.e2e-spec.ts` (doble aprobación simultánea → un préstamo, `LEDGER_INTEGRITY_SQL` limpio), `lib/loanSchedule.test.ts`, `lib/loanRequests.test.ts` y `lib/apiPayloads.test.ts`.

## Despliegue

La migración **no** se aplica sola: después de desplegar el código, `npm run migrate:up:prod` dentro del contenedor del backend (ver CLAUDE.md → Deployment). Sin `1789220000000` el historial sale igual (sin los pedidos por WhatsApp) y los pedidos por WhatsApp no se responden. Mientras no se aplique, el Resumen del socio no muestra la tarjeta (la consulta falla y la tarjeta no se dibuja) y la bandeja del admin queda vacía; el resto de la app no se ve afectado.
