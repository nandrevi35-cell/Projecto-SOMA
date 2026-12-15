# Cuenta adicional de un socio

**Decisión del usuario (15 dic 2026):** algunos socios quieren «una cuenta más» en el grupo.
Para eso ya no hace falta un segundo registro con cédula y WhatsApp propios: el administrador
le abre una **cuenta adicional** al socio.

## Qué es

Es una fila de `users` con `account_owner_id` = el socio dueño (migración `1789290000000`).
Se crea con `POST /groups/:id/members/:userId/extra-account` (admin, `{ name? }`), desde el botón
«Cuenta adicional» de cada socio en la pestaña Miembros. Al crearla se abre «Cuotas del socio
nuevo» (`MemberChargesModal`), como con quien entra tarde al grupo.

- **Nombre:** «Cuenta N de <nombres del dueño>», con los apellidos del dueño. En las listas se
  lee completo, «Pérez López - Cuenta 2 de Ana María». N empieza en 2 y cuenta todas las cuentas
  adicionales del dueño (puras en `groups/extra-account.ts`).
- **Nombre elegido (15 dic 2026, pedido del usuario):** al abrirla, el diálogo pide un nombre
  opcional («Mateo») y la cuenta queda «Cuenta Mateo»: «Pérez López - Cuenta Mateo de Ana María».
  - Se cambia después con «Cambiar nombre» (`PATCH /groups/:id/extra-accounts/:accountId`).
  - Vacío vuelve a su número.
  - Solo se admiten letras, números y espacios, hasta 30 caracteres (`normalizeAccountLabel`).
  - Dos cuentas del mismo dueño no pueden llamarse igual.
  - Los avisos al dueño la nombran «tu cuenta «Mateo»» (`memberMention`).
- **Debajo de su dueño:** en Miembros y en Caja cada cuenta adicional se dibuja justo debajo de
  la persona a la que pertenece, sangrada y unida con una línea dorada (`lib/extraAccountOrder.ts`,
  `nestUnderOwner`). Si una búsqueda deja fuera al dueño, se ve sola, en su lugar.
- **Debajo de su dueño se muestra solo su nombre** («Molly Andrade», iniciales MA), sin «de
  <dueño>» ni la línea «Dueño:». La línea que la une ya dice de quién es (pedido del usuario,
  15 dic 2026, `extraAccountShortName`). Es la única excepción a la regla de nombres completos.
  Donde aparece sola (búsqueda, recibos, cierre, comprobantes) sigue el nombre completo.
- **Sin sesión ni registro:** la cédula es interna (`C` + 9 caracteres, nunca 10 dígitos) y la
  contraseña `'!'` no es un hash. El login, la activación y la recuperación la rechazan, y no
  aparece en Usuarios ni en Pendientes.
- **No tiene teléfono ni fecha de nacimiento,** así que no tiene cumpleaños ni puede ser aval.
- **En el grupo** paga cuota, agasajo y gestión como cualquier socio, y puede tener su propio
  préstamo. Así una persona puede tener dos préstamos, uno por cuenta, y en el cierre su
  cuenta adicional recibe su parte como un socio más.

## A quién le llega cada aviso

Su `group_members` tiene siempre `family_head_id` = el dueño y `notification_mode = 'head_only'`.
El trigger `guard_extra_account_membership` hace cumplir esas dos reglas, además de que el dueño
sea socio del mismo grupo. El mismo trigger impide que una cuenta adicional sea responsable de
otro socio o aval de alguien.

Con eso, todo lo que ya existe la lleva sin cambios:

- **Avisos:** van al dueño por la regla de `messaging/recipients.ts`. `soma_contact_phone` lee el
  teléfono del dueño. En el texto, «Cuenta 2» se nombra «tu cuenta 2» (`memberMention`).
- **Comprobantes:** el teléfono del dueño lo resuelve a él, con su cuenta adicional como
  dependiente formal. Si el monto cubre las dos cuentas, el pago se reparte entre ambas.
- **Cierre del año:** el aviso le llega al dueño.

## Lo que ve el dueño

En Inicio, Pagos y Préstamo aparece el selector «Mi cuenta / Cuenta 2» (`AccountSwitcher`).
Solo aparece si el dueño tiene una cuenta adicional en ese grupo. La lista sale de
`member-view` (`extraAccounts`). La elección se recuerda por grupo en el navegador
(`lib/memberAccount.ts`).

Al elegir la cuenta adicional, las mismas pantallas muestran sus datos:

- **Cuotas y préstamos:** `userId` = la cuenta adicional.
- **Cierre, meses con atraso y capital:** `?cuenta=<id>`.

El backend comprueba en cada lectura que la cuenta es del dueño de la sesión
(`common/member-account.ts`: `assertCanReadMemberAccount`, `memberAccountId`).

Desde la cuenta adicional el dueño no puede pedir préstamos ni retiros: los registra el
administrador. Por eso no recibe propuestas del «camino al 65 %».

## Quitarla

«Quitar» la cuenta adicional del grupo sigue las reglas de cualquier socio: si tiene dinero o
préstamos, no se puede quitar y hay que usar Suspensión. Si sale del grupo sin historial, se borra
su fila de `users`.

Al dueño no se le puede quitar del grupo, ni borrarlo de Usuarios, mientras tenga ahí una
cuenta adicional.
