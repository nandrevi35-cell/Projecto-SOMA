# Perfil del socio

Decisión del usuario (2026-12-16): cada socio tiene un perfil donde elige un avatar, pone un
**apodo** y ve todos sus datos; algunos los cambia él y otros pasan por la administración.

## Dónde está

- **Web:** `/dashboard/perfil` (`components/user/profile/ProfileWorkspace.tsx`). Se abre con el
  avatar de la barra superior en el celular (`MobileHeader`, reemplaza el antiguo «Salir»), con
  «Mi perfil» al pie del menú lateral (`UserSidebar`) y con el avatar del héroe de «Mis grupos».
  «Cerrar sesión» quedó dentro del perfil.
- **App:** `mobile/src/app/socio/perfil.tsx`, abierto con el avatar de «Mis grupos» (reemplaza
  «Salir», que quedó dentro del perfil). La app solo dibuja: el gateway agrega `view`
  (`buildMobileProfileView` en `frontend/src/lib/profile.ts`) con cada dato ya en palabras.
- **Administración:** tarjeta «Cambios de datos pedidos por los socios» en Usuarios
  (`components/admin/ProfileRequestsPanel.tsx`), visible solo con solicitudes pendientes.

## Qué se puede cambiar

| Dato | Cómo |
| --- | --- |
| Apodo, avatar, correo | Lo cambia el socio, al instante. |
| WhatsApp | Código de 6 números al número **nuevo**; el anterior sigue hasta escribirlo. |
| Fecha de nacimiento, sexo | «Pedir cambio»: lo aprueba la administración. |
| Nombres y apellidos, cédula | «Pedir corrección»: lo aprueba la administración. |
| Contraseña | La de siempre (`/auth/change-password`); luego se vuelve a entrar con la nueva. |

## Apodo

`users.nickname` (1–30 letras, sin formato de WhatsApp ni emojis; vacío = sin apodo). Es **cómo se
saluda** al socio en todas partes: la web (`greetingOf` en `lib/loginResponse.ts`), la app
(`appSession` en el gateway pone `firstName` = apodo) y **todos los WhatsApp** de SOMA — en SQL
siempre con `greetingNameSql(alias)` (`common/member-name.ts`), que lee el apodo con
`to_jsonb(alias)->>'nickname'` para no romper los avisos si el código llega antes que la migración.
Las listas, tablas y documentos siguen con el **nombre completo** («Apellidos - Nombres»). La
búsqueda de comprobantes por nombre (`phone-resolution`) nunca usa el apodo.

## Avatares

Doce dibujos de SOMA (`AVATAR_IDS` en `profile/profile-rules.ts`): `frontend/public/avatars/<id>.svg`
y, como PNG de 192 px (React Native no dibuja SVG), `mobile/assets/avatars/<id>.png`
(`rsvg-convert -w 192 -h 192`). Sin avatar se ven las iniciales en dorado. No se suben fotos.

## Cambio de WhatsApp

`auth_phone_changes`: el código se guarda solo como HMAC (`JWT_SECRET`, ligado al id del cambio y
al número), vence a los 10 min (reloj real), 5 intentos, 1 por minuto, 5 por día por socio y 40 por
día en todo SOMA. Pedir otro invalida el anterior. Al acertar, `users.telefono` cambia y queda
`whatsapp_verified_by = 'perfil'`, y el número **anterior** recibe «Cambiaste de número… termina en
NN… Si no fuiste tú, avisa enseguida» (`phone_changed` en `message-catalog.ts`). Los dos mensajes
van por la cola con prioridad alta y como código de acceso (no cuentan para el tope diario).

## Solicitudes

`profile_change_requests`: una pendiente por socio y dato (índice único parcial), con el valor
actual y el pedido. Aprobar aplica el cambio en la misma transacción (cédula: si el socio aún no
creó su contraseña, la provisional pasa a ser la cédula nueva). No aprobar no cambia nada; el motivo
se ve en el perfil del socio. No se manda WhatsApp al resolver: la respuesta aparece en el perfil.

## Rutas

- Socio (`@Roles('user')`, siempre sobre el `sub` de la sesión): `GET/PUT /profile/me`,
  `POST /profile/me/phone`, `POST /profile/me/phone/verify`, `POST /profile/me/requests`,
  `DELETE /profile/me/requests/:id`. Web: `/api/user/profile/*`; app: `/api/mobile/profile/*`
  (lista cerrada `backendProfilePath` en `lib/profileProxy.ts`).
- Administración: `GET /profile/requests?status=`, `POST /profile/requests/:id/approve|reject`
  (web `/api/admin/profile-requests/*`).

Migración `1789330000000_member-profile` (aplicar con `migrate:up:prod` después del despliegue).
Pruebas con Postgres real: `backend/test/member-profile-db.e2e-spec.ts`.

«Eliminar mi cuenta» (tarjeta «Tu cuenta» del perfil): ver [eliminar-cuenta.md](eliminar-cuenta.md).
