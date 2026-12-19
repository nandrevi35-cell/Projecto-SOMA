# Administrador de un grupo

Decisión del usuario (2026-12-17): un socio marcado como **Admin** en un grupo de ahorro
(`group_members.is_group_admin`, la misma marca que ya existía en Miembros → Avisos y que hace
que reciba las alertas de comprobantes de ese grupo) puede abrir el panel de administración
**de ese grupo** y trabajar en él, en la web/PWA y en la app Android (ver «En la app»).

La marca se ve en la tabla de Miembros (etiqueta verde «Admin» bajo el nombre) y el
administrador de SOMA la pone o la quita con el escudo de Acciones (en el celular, «Hacer
administrador del grupo» al desplegar al socio), con confirmación. Antes solo existía dentro de
la ventana de Avisos (campana), que ni aparece si el grupo no usa avisos.

## Quién cuenta

Un socio es administrador de un grupo cuando, en ese grupo:

- tiene `is_group_admin = true`,
- está activo (`group_members.status` vacío o `active`; un suspendido o liquidado pierde el acceso),
- no es la cuenta de SOMA (`users.is_soma`) ni una cuenta adicional (`users.account_owner_id`).

La regla está en un solo lugar en el backend: `isActiveGroupAdmin`
(`backend/src/common/group-admin/group-admin-access.ts`). `GET /groups/user/:userId` devuelve la
misma regla como `can_manage` para que «Mis grupos» muestre el botón.

## Qué puede y qué no

| Puede | No puede |
|---|---|
| Ver todo su grupo: Miembros, Caja, Reportes, Capital, cierre, eventos, historial de mensajes | Ver otros grupos, Usuarios, Gestión personal, Canal de administración, Revisar Pagos general |
| Ver la configuración y las reglas del año **sin cambiarlas** | Cambiar cualquier configuración (módulos, avisos, bienvenida, cumpleaños, mensajes al grupo, comprobantes, multas al Fondo SOMA, gestión, reglas del cierre…) |
| Ver el reloj global | Mover el reloj |
| Registrar pagos en Caja (incluido «Pagar con ahorro»), revertir un comprobante, descartar o reintentar un comprobante de su grupo | Crear o borrar los valores del año, cambiar vencimientos, eliminar un mes o un cargo |
| Crear, reestructurar y borrar préstamos; aprobar o rechazar solicitudes | Enviar WhatsApp a mano (resumen de cierre, avisos de «pagar con ahorro», reintentos, «Ejecutar ahora», plan del préstamo) |
| Actividades, ventas externas, ingresos y salidas no oficiales, ahorro extra (depósitos y retiros) | Agregar o quitar socios, editar sus datos, nombrar administradores, familias, avales, cuentas adicionales, sumar a SOMA |
| Suspender, reactivar, las acciones de suspensión y deshacerlas | Cobrar al aval |
| Todo el cierre del ciclo: agasajo, premios, cobertura, congelar, entregas, fondo, revertir entregas | |

Los WhatsApp que el sistema ya envía solo cuando pasa algo (la confirmación de un pago con
«Avisar al socio por WhatsApp», el plan de un préstamo nuevo, la respuesta a una solicitud, el
mensaje de una entrega del cierre) siguen saliendo igual, porque son parte de esa acción.

## Cómo se aplica

**Backend (la autoridad).** Las rutas siguen siendo `@Roles('admin')`. Las que puede usar un
administrador de grupo llevan además `@GroupAdmin('read' | 'write', ...refs)`
(`common/group-admin/group-admin.decorator.ts`), que dice de dónde sale el grupo: un parámetro
(`groupParam('id')`, acepta id o slug), el cuerpo (`groupBody`) o una entidad
(`entityParam('loan', 'id')`, `entityBody('charge', 'charges', { many: true, field: 'id' })`…).
`RolesGuard` deja pasar a un socio (`role: 'user'`) solo si **todas** las referencias llevan a
**un mismo** grupo que existe y él lo administra; un id inválido, una entidad que no existe o
grupos mezclados (por ejemplo un `batch-pay` con cargos de dos grupos) es 403. El administrador
principal (`sub: 'admin'`) no pasa por esta consulta.

`group-admin-routes.spec.ts` recorre **todos** los controladores y fija la lista exacta de rutas
abiertas (104). Una ruta nueva marcada con `@GroupAdmin` lo hace fallar hasta agregarla a la
lista a propósito, y hay patrones que nunca pueden abrirse (configuración, valores del año,
reloj, envíos, socios, usuarios, gestión personal…). Antes de abrir una ruta nueva al
administrador de grupo, decide en cuál columna de la tabla de arriba está.

**Frontend (segunda barrera y la vista).**

- `middleware.ts`: un socio solo llega a `/api/admin/*` si la ruta está en la lista de
  `groupAdminApiAllowed` (`lib/groupAdminAccess.ts`), y a la página `/admin/groups/<slug>` y nada
  más del panel. Si administra ese grupo lo decide el backend.
- `app/admin/groups/[slug]/layout.tsx` redirige a `/dashboard` a un socio que no administra el grupo.
- `app/admin/layout.tsx` monta `AdminAccessProvider` (`context/AdminAccessContext.tsx`) con
  `mode: 'group'` para un socio. Las pantallas leen `useAdminAccess()` (`editConfig`,
  `manageYearValues`, `changeClock`, `sendWhatsApp`, `manageMembers`) para esconder lo que no
  puede hacer.
- La configuración se ve en solo lectura: `SettingDialog` envuelve su contenido en
  `ConfigReadOnly` (`components/admin/ReadOnly.tsx`: aviso dorado + `<fieldset disabled>`), y el
  modal de módulos, las reglas del cierre y los avisos automáticos hacen lo mismo.
- «Mis grupos» muestra la marca «Admin» y el botón «Administrar grupo»; dentro del panel, la
  franja «Administras este grupo» (Miembros) y «Volver a mi panel» en vez de «Volver a grupos».

## Sus propios préstamos

Decisión del usuario (2026-12-17): un administrador de grupo **puede** aprobar su propia
solicitud de préstamo y crearse un préstamo a sí mismo, igual que el administrador principal.
No hay un bloqueo a propósito; no lo agregues sin preguntar.

## En la app

Desde la versión de la app que sigue a 0.6.1 (sin publicar todavía), en el «Mis grupos» nativo la tarjeta
de un grupo que el socio administra lleva la marca «Admin» y el botón «Administrar grupo»
(`canManage`, que el gateway copia de `can_manage`). Abre `mobile/src/app/socio/administrar/[slug].tsx`:
el mismo panel web del grupo en UNA WebView viva, con las cuatro pestañas nativas (Miembros, Caja,
Reportes, Configuración) que navegan dentro de ella por `window.__somaNavigate`, igual que la gestión
principal. Solo cuentan como pantallas conocidas las de ESE grupo. Necesita internet (sin conexión el
botón queda deshabilitado).

La entrega de sesión (`/api/mobile-session`, `lib/mobileSession.ts`) deja a un token de socio abrir
`/admin/groups/<slug>[?tab=…]` (`groupAdminTarget`) solo si `GET /groups/user/:id` dice
`can_manage` para ese slug; cualquier otra pantalla de gestión sigue siendo 403. El backend sigue
siendo la autoridad en cada ruta.
