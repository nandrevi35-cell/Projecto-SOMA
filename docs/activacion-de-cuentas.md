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

La administración toca **Restablecer contraseña** en Usuarios (`POST /auth/admin/reset-password/:id`):
la contraseña vuelve a ser la cédula, `password_set_at` queda NULL y se cierra la sesión abierta.
El socio entra con su cédula y crea otra. No hay códigos de recuperación.

## `/activar`

Ya no envía códigos: pide cédula, contraseña actual (la primera vez, la cédula) y la nueva, y
lleva a `/login`. La abre la app Android cuando el login responde `ACTIVATION_REQUIRED` (por eso
el código conserva ese nombre) y vuelve a su ingreso al llegar a `/login`; así funciona con el
APK ya instalado sin publicar otro.

## Historia

- Hasta el 15 dic 2026 la primera vez y el olvido pasaban por un código de 6 dígitos al
  WhatsApp registrado (`recover-request`/`recover-verify`, columnas `users.recovery_*`, que
  siguen en la base sin uso). Se quitó porque los socios no lograban activar su cuenta.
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
