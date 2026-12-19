# Eliminar mi cuenta

Decisión del usuario del 2026-12-19, porque Google Play exige que una cuenta se pueda borrar desde la
app y desde una página web ([google-play.md](google-play.md)).

## Para el socio

- En su perfil (web `/dashboard/perfil`, app `socio/perfil`), la tarjeta «Tu cuenta» tiene
  «Eliminar mi cuenta». Primero ve qué se borra y qué se conserva, y puede escribir un motivo
  (opcional, hasta 300 caracteres).
- Mientras el pedido está pendiente, ve «Pediste eliminar tu cuenta» y puede cancelarlo.
- Si la administración no lo atiende, lo ve en el mismo lugar con su respuesta. No se manda WhatsApp.
- La página pública `/eliminar-cuenta` lo explica sin entrar (es el enlace que se da a Google). La política de privacidad está en `/privacidad`.

## Para la administración

Usuarios → «Socios que pidieron eliminar su cuenta» (`DeletionRequestsPanel`). Cada pedido dice qué
pasará y qué lo impide. Hay dos botones: «Ahora no», con un motivo que el socio verá, y «Eliminar
cuenta» o «Cerrar cuenta».

## Reglas (`backend/src/profile/account-deletion.ts` + `account-deletion.service.ts`)

Un socio con dinero nunca desaparece del libro del grupo. Por eso hay dos resultados:

- **Se borra** (`deleted`): no tiene pagos, préstamos, transferencias internas, entregas de cierre,
  financiamientos ni retiros, y nadie lo tiene como responsable o dueño de una cuenta adicional. Se
  borran la fila de `users` y todo lo que cuelga de ella. El pedido queda como «Cuenta eliminada», sin
  cédula.
- **Se cierra** (`closed`): `users.closed_at` se llena. Se borran el teléfono, el correo (queda
  `cerrada-<id>@cuenta-cerrada.invalid`, porque la columna es NOT NULL), la fecha de nacimiento, el
  sexo, el apodo y el avatar. También se borran la familia, «Mis finanzas» (todas las tablas
  `personal_*`), las sesiones, los celulares vinculados y los cambios de teléfono. La contraseña pasa
  a ser una al azar. Quedan el nombre y la cédula, junto a sus pagos y préstamos. Una cuenta cerrada
  no entra (login y `device-login`) y no sale en Usuarios.
- **No se puede todavía:** si sigue en un grupo con el ciclo abierto (`openGroupSql`), o si responde
  por alguien, es su aval o es dueño de una cuenta adicional en un ciclo abierto. Primero hay que
  terminar el ciclo, sacarlo del grupo o cambiar el responsable o aval.

Todo pasa en una transacción, con el pedido y el usuario bloqueados. SOMA, las cuentas adicionales y
las cuentas ya cerradas no pueden pedirlo.

## Rutas

- Socio: `POST /profile/me/deletion` `{reason?}` y `DELETE /profile/me/deletion/:id`. Las dos devuelven
  el perfil, que trae `deletionRequest`. Web: `/api/user/profile/deletion`. App:
  `/api/mobile/profile/deletion`, que agrega `view.deletion` ya en palabras (`lib/accountDeletion.ts`).
- Administración: `GET /profile/deletion-requests?status=all` y
  `POST /profile/deletion-requests/:id/complete|reject`. Web: `/api/admin/profile-requests/deletion*`.

Migración `1789350000000_account-deletion`, que se aplica con `migrate:up:prod` después del
despliegue. Pruebas con Postgres real: `backend/test/account-deletion-db.e2e-spec.ts`.
