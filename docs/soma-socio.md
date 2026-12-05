# SOMA como socio ahorrador

SOMA puede participar en un grupo de ahorro como un socio más. No tiene celular ni inicia
sesión: en cada grupo tiene una **persona responsable** que recibe sus avisos y paga por él,
igual que un familiar.

## Decisiones (diciembre 2026)

- **Qué paga:** cuota de ahorro y agasajo. **No paga gestión** (sería pagarse a sí mismo):
  `GroupsService.generateConfiguredFees` no le genera `adminFee`.
- **Préstamos:** puede tenerlos como cualquier socio; los crea el administrador (SOMA no
  tiene sesión para pedirlos desde la app).
- **Responsable:** cualquier persona registrada y aprobada que tenga WhatsApp, sea o no
  socia de ese grupo. Se elige por grupo y se puede cambiar.
- **Cierre del año:** recibe su ahorro e interés como un socio más; la entrega se le avisa
  al responsable.

## Cómo está hecho

- `users.is_soma` (una sola cuenta, índice único parcial), creada por la migración
  `1789120000000_soma-member` con cédula `SOMA`, sin teléfono y con una contraseña que no es
  un hash: el login, la activación y la recuperación la rechazan, y no aparece en la lista de
  personas registradas (`getAllUsers`/`getPendingUsers`), ni se puede borrar.
- En `group_members`, la fila de SOMA guarda al responsable en `family_head_id` con
  `notification_mode = 'head_only'`. El trigger `guard_soma_membership` exige las dos cosas e
  impide que SOMA sea responsable de otro socio. Se agrega y se cambia de responsable solo con
  `POST /groups/:id/soma-member` (`setSomaMember`); `assignFamilyHead` y `setNotificationMode`
  rechazan tocar a SOMA.
- **Avisos.** El responsable puede no ser socio del grupo, así que:
  - los recordatorios (`resolveMessages`) y la confirmación de pagos (`notifyReceiptStatus`)
    cargan aparte a los jefes que no están en el grupo; el mensaje saluda al responsable y
    lista los valores de SOMA bajo `*SOMA:*`;
  - los demás mensajes directos al socio (plan de préstamo, solicitud rechazada, reporte de
    cierre de cuenta, comprobante borrado, ahorro extra, meses con atraso, entregas del
    cierre) leen el teléfono con la función SQL `soma_contact_phone(grupo, socio)`: el del
    socio, o el del responsable si es SOMA.
- **Comprobantes.** `PhoneResolutionService.findByPhone` toma el teléfono del responsable
  como si fuera de SOMA en ese grupo. Si el responsable no es socio del grupo, el comprobante
  es de SOMA; si lo es, SOMA aparece como su dependiente (igual que un familiar). Si el
  responsable es socio de *otro* grupo, el mismo teléfono queda en dos grupos: el grupo lo
  decide su respuesta, el grupo de WhatsApp vinculado o lo que escribió, y si no, SOMA le
  pregunta (docs/comprobantes-varios-grupos.md).
- **Pantalla.** Pestaña de miembros del grupo: tarjeta «SOMA ahorra con el grupo»
  (`SomaMemberCard.tsx`) con el responsable, su WhatsApp y «Cambiar responsable»; sin SOMA,
  una invitación «Sumar a SOMA». En la lista, SOMA no tiene Editar, Familia ni Avisos.
- Pruebas contra Postgres: `backend/test/soma-member-db.e2e-spec.ts`.
