# Activación de cuentas y verificación del número por WhatsApp

## Cómo entra un socio

1. **Registro** (`/registro`): llena sus datos y crea su contraseña (mínimo 8 caracteres).
2. **Verifica su número**: el botón abre WhatsApp con el mensaje "Mi cédula es: XXXXXXXXXX".
   n8n lo reenvía a `POST /webhooks/whatsapp-verification` y el backend **solo verifica si el
   mensaje llega desde el número registrado** (`AuthService.verifyWhatsappNumber`). Si llega
   desde otro número, o WhatsApp oculta el número y no hay forma de saberlo, responde "Número
   distinto al registrado" y no verifica.
3. **Aprobación**: la administración aprueba la cuenta y el socio recibe "Cuenta aprobada".
4. **Primera vez: contraseña = cédula.** Una cuenta pendiente (`users.password_set_at` NULL)
   tiene como contraseña su número de cédula. El socio entra con la cédula como usuario y como
   contraseña; el login responde `code: ACTIVATION_REQUIRED` (sin sesión) y la misma pantalla
   le pide crear la suya (8+ caracteres, distinta de la cédula, repetida). Al guardarla
   (`POST /auth/change-password` con la cédula, la contraseña actual y la nueva) entra solo.
   **Sin códigos por WhatsApp** (decisión del usuario, 15 dic 2026).

`users.password_set_at` (migración `1788700000000_password-activation`) marca cuándo el socio
creó su propia contraseña. Con la provisional (la cédula) no se puede entrar al panel: solo
crear la propia. Una contraseña equivocada responde el mismo mensaje que cualquier fallo y
cuenta para la pausa de 15 min; nunca revela que la cuenta está pendiente. La administración no
es una fila de `users` y no se ve afectada.

## Olvidé mi contraseña

`/recuperar` (enlace «¿Olvidaste tu contraseña? Recupérala por WhatsApp» en el login y en
`/activar`; en la app Android, «¿Olvidaste tu contraseña?» hace lo mismo con pantallas nativas
desde el 2026-12-16, ver `docs/vincular-cuenta.md`): cédula → código de 6 dígitos al WhatsApp registrado (vence en 15 min de reloj real,
5 intentos, 1 por minuto y 5 al día por cédula, 40 al día en todo SOMA) → nueva contraseña
(8+ caracteres, distinta de la cédula). `POST /auth/recover-request` y `/auth/recover-verify`; el
código se guarda solo como HMAC ligado al usuario. Una cuenta que todavía no tiene contraseña
propia (`password_set_at` NULL) **no recibe código**: la respuesta le dice que entre con su
cédula. Decisión del usuario (16 dic 2026): solo se quitó el código de la *activación*; la
recuperación por código se mantiene.

De respaldo, la administración puede tocar **Restablecer contraseña** en Usuarios
(`POST /auth/admin/reset-password/:id`): la contraseña vuelve a ser la cédula, `password_set_at`
queda NULL y se cierra la sesión abierta.

## `/activar`

Ya no envía códigos: pide cédula, contraseña actual (la primera vez, la cédula) y la nueva, y
lleva a `/login`. Los enlaces viejos `/activar?modo=recuperar` van a `/recuperar`. La abre la app Android cuando el login responde `ACTIVATION_REQUIRED` (por eso
el código conserva ese nombre) y vuelve a su ingreso al llegar a `/login`; así funciona con el
APK ya instalado sin publicar otro.

## Historia

- Hasta el 15 dic 2026 la primera vez también pasaba por un código de 6 dígitos al WhatsApp
  registrado. Se quitó de la activación porque los socios no lograban activar su cuenta; el 15
  dic se quitó por error también de la recuperación y se restauró el 16 dic.
- El 15 dic 2026 se pusieron, una sola vez, las contraseñas de las cuentas pendientes
  (`password_set_at` NULL, sin SOMA ni cuentas adicionales) en su cédula. Quien ya tenía su
  propia contraseña no se tocó. No se repite en masa: para una persona, «Restablecer contraseña».
- Antes, al pasar al sistema de activación, se habían anulado una vez las contraseñas de los
  socios existentes; eso tampoco se repite.

Quien se registra crea su contraseña en el formulario y su cuenta queda activa desde ese
momento (`password_set_at` se rellena al registrarse).

## Cambiar el workflow de n8n a la verificación en el backend

1. Exportar y guardar el workflow actual (contiene secretos: fuera de Git, permisos 600):
   `docker exec n8n n8n export:workflow --id=<id> --output=/tmp/verificacion-backup.json`.
2. Parchear: `node backend/scripts/n8n-whatsapp-verification.cjs backup.json parcheado.json`.
3. Importar `parcheado.json` en n8n, publicarlo y reiniciar n8n.
4. Probar con un número real: un mensaje desde el número registrado verifica; desde otro
   número responde "Número distinto al registrado".

Volver atrás = importar el respaldo del paso 1.
