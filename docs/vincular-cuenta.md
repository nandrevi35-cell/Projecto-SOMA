# Vincular la cuenta a la app (desde 0.5.0)

Decisión del usuario, 2026-12-16: la app Android entra como una app de banco. La
primera vez la cuenta se **vincula** al celular (cédula + contraseña + un código de
WhatsApp). Después se entra con huella, con un PIN de 6 números o con la contraseña.
Un mismo celular puede tener **varias cuentas vinculadas** (una familia que comparte el
teléfono).

La web no cambia: `/login` sigue con cédula y contraseña, sin código.

## Flujo en la app

1. **«Vincula tu cuenta»**: bienvenida con los tres pasos. Solo aparece cuando no hay
   ninguna cuenta vinculada. «Vincular otra cuenta» va directo al paso 2.
2. **«Vincular cuenta» (paso 1 de 2)**: cédula y contraseña →
   `POST /auth/device-link/start`.
   - Si la contraseña es la cédula (cuenta sin activar), aparece «Crea tu contraseña».
     Al guardarla se vuelve a pedir el código solo.
3. **«Revisa tu WhatsApp» (paso 2 de 2)**: 6 casillas. Se envía solo al completar las 6.
   Hay «Pedir otro código» con cuenta regresiva → `POST /auth/device-link/verify`.
4. **«¡Cuenta vinculada!»**: el socio elige cómo entrar la próxima vez:
   - **Huella o rostro**: solo si el celular la tiene configurada (`expo-local-authentication`).
   - **PIN de 6 números**: se crea y se repite.
   - **«Ahora no, entraré con mi contraseña»**.

   Con huella o PIN → `POST /auth/device-link/unlock`, con la sesión recién abierta.
5. Entra a su panel.

En las siguientes aperturas:

- **Una cuenta**: «Hola, Ana» con su forma de entrar. La huella se pide sola al abrir.
- **La sesión no queda abierta**: al abrir la app, o al volver después de un minuto fuera, se
  bloquea y se entra otra vez con la huella, el PIN o la contraseña. Sin internet se entra con
  la huella o el PIN y se ve lo último guardado (`docs/app-sin-internet.md`).
- **Varias cuentas**: «Hola de nuevo · ¿Con qué cuenta entras?», con el nombre completo
  y la forma de entrar de cada una.

Desde la pantalla de una cuenta hay tres opciones:

- «Usar mi contraseña».
- «Vincular otra cuenta».
- «Más opciones», con:
  - «Cambiar forma de entrar»: entra con la contraseña y vuelve a la elección.
  - «Desvincular» → `POST /auth/device-link/revoke`.

«Salir» en el panel solo cierra la sesión: la cuenta sigue vinculada.

«Más opciones», «¿Desvincular esta cuenta?» y «¿Salir de SOMA?» son hojas con el formato
de SOMA (`mobile/src/components/SomaDialog.tsx`), no el aviso gris del sistema
(`Alert.alert`), por decisión del usuario del 2026-12-16.

### ¿Olvidaste tu contraseña?

Está en «Vincular cuenta» y en la pantalla de una cuenta cuando se entra con la contraseña
(`RecoverPassword.tsx`). Es lo mismo que `/recuperar` en la web
(`docs/activacion-de-cuentas.md`):

1. La cédula → `POST /auth/recover-request`. Llega un código de 6 números por WhatsApp.
2. El código, la contraseña nueva y su repetición (las tres reglas de `passwordRules.ts`)
   → `POST /auth/recover-verify`.
3. Vuelve a donde estaba con «Listo: tu contraseña cambió». La huella o el PIN ya
   configurados siguen sirviendo: el cambio no revoca el vínculo.

Los límites son los del backend: 1 código por minuto, 5 al día por cédula, 5 intentos. Una
cuenta sin contraseña propia recibe «entra con tu número de cédula».

### Sin «¿Guardar contraseña?» de Google

Los campos de acceso (cédula, contraseña, códigos, contraseña nueva) llevan
`importantForAutofill="no"` y `autoComplete="off"` (`access/noAutofill.ts`). Así el
Administrador de contraseñas de Google no ofrece guardar la contraseña de SOMA: en la app
se entra con huella o PIN, y guardar la contraseña en otro lado no hace falta.

## Qué guarda cada lado

| | Celular (`expo-secure-store`) | Servidor |
|---|---|---|
| Identidad del celular | `soma.device`: un UUID al azar | `auth_device_links.device_id` |
| Llave del vínculo | `soma.link.<id>`: 32 bytes al azar | solo su SHA-256 (`secret_hash`) |
| Cuentas | `soma.accounts`: nombre, cédula y forma de entrar (sin secretos) | — |
| PIN | `soma.pin.<id>`: copia para entrar sin internet (docs/app-sin-internet.md) | bcrypt en `pin_hash` |

- **El PIN se comprueba en el servidor**: 5 fallos seguidos revocan el vínculo y hay que
  vincular de nuevo con código.
- PIN débil rechazado: todos iguales (`111111`) o escaleras (`123456`, `654321`).
- `app.json` ya no bloquea `USE_BIOMETRIC` ni `USE_FINGERPRINT` (antes sí, y la opción de huella
  no aparecía). Son permisos normales: no se le pregunta nada al socio.
- **La huella** solo desbloquea en el celular la llave guardada. Se pide con
  `disableDeviceFallback`: el patrón del celular no sirve como huella. Luego la llave
  va a `POST /auth/device-login`.

## Código de WhatsApp

| Regla | Valor |
|---|---|
| Formato | 6 números con `crypto.randomInt`; se guarda HMAC-SHA256 con `JWT_SECRET`, atado al id del intento |
| Vence | 10 minutos de reloj real |
| Intentos | 5 por código |
| Reenvío | 1 por minuto (`LINK_WAIT` con `retryAfter`) |
| Límite diario | 6 por cuenta y 60 para todo SOMA, por día de Ecuador |

- Un código nuevo anula los anteriores de esa cuenta.
- El código va al WhatsApp registrado de la cuenta. El del administrador de entorno va
  a `ADMIN_WHATSAPP_PHONE`, en privado, nunca al canal.
- Es prioridad alta y `access: true`: sale en segundos y no cuenta en el tope de
  100 al día.
- Texto: `buildAccessMessage('device_link', …)` en `message-catalog.ts`, con vista
  previa «Código para vincular la app». No lleva el nombre del celular (lo escribe
  el cliente).
- Una cuenta sin WhatsApp registrado no puede vincular. Una cuenta de SOMA o una cuenta
  adicional no entra a ninguna parte, tampoco a la app.

## Cuándo se cae un vínculo

`AuthService.revokeSessions` revoca los vínculos junto con la sesión:

- Suspender o eliminar al socio.
- «Restablecer contraseña» desde Usuarios (motivo `contraseña restablecida`).

Además:

- **Cada ingreso con huella o PIN vuelve a comprobar la cuenta** (`assertCanSignIn`:
  activa, verificada, con contraseña propia). Si ya no cumple, el vínculo se revoca y la
  app lo olvida (`LINK_REVOKED`).
- Cambiar la contraseña uno mismo **no** revoca los vínculos: solo la sesión abierta.
- Vincular de nuevo la misma cuenta en el mismo celular reemplaza el vínculo anterior.

La pausa de 15 minutos por contraseñas fallidas no bloquea la huella ni el PIN: la
llave del celular ya prueba que es el dueño. Al vincular se limpian los fallos.

## Rutas

Todas pasan por la pasarela móvil (`/api/mobile/auth/...`, `lib/mobileGateway.ts`), que
solo deja pasar los campos de cada ruta.

| Ruta | Acceso | Límite por IP |
|---|---|---|
| `POST /auth/device-link/start` | pública | 5 / min |
| `POST /auth/device-link/verify` | pública | 10 / min |
| `POST /auth/device-link/unlock` | con sesión, solo el dueño | — |
| `POST /auth/device-login` | pública | 10 / min |
| `POST /auth/device-link/revoke` | pública, con la llave | 10 / min |
| `POST /auth/recover-request` | pública (solo `cedula`) | la de la web |
| `POST /auth/recover-verify` | pública (`cedula`, `otp`, `newPassword`) | la de la web |

Tablas (migración `1789310000000_device-links`):

- `auth_link_challenges`: los códigos.
- `auth_device_links`: un vínculo activo por cuenta y celular.

## Orden para publicar

Una app con esta pantalla **no tiene ingreso sin vincular**. Por eso, antes de publicar
el APK:

1. Desplegar el backend.
2. Aplicar la migración con `migrate:up:prod`.
3. Probar la vinculación de punta a punta en un celular con un código real.

Si el APK sale antes, nadie puede entrar. Quien ya tenía sesión abierta sigue dentro al
actualizar. La vinculación se le pide recién cuando sale o cuando vence su sesión de 12 h.

## Probar

- Backend:
  - `src/auth/device-link.spec.ts`: funciones puras.
  - `src/auth/device-link-db.spec.ts`: el flujo completo sobre PGlite. Cubre fallos de
    PIN que revocan, dos cuentas en un celular, el restablecimiento y la pausa por
    contraseña.
- App: `mobile/src/access/model.test.ts`.
- Sin teléfono: el simulador de `docs/app-nativa.md` → «Probar sin teléfono».
