# Activación de cuentas y verificación del número por WhatsApp

## Cómo entra un socio

1. **Registro** (`/registro`): llena sus datos y crea su contraseña (mínimo 8 caracteres).
2. **Verifica su número**: el botón abre WhatsApp con el mensaje "Mi cédula es: XXXXXXXXXX".
   n8n lo reenvía a `POST /webhooks/whatsapp-verification` y el backend **solo verifica si el
   mensaje llega desde el número registrado** (`AuthService.verifyWhatsappNumber`). Si llega
   desde otro número, o WhatsApp oculta el número y no hay forma de saberlo, responde "Número
   distinto al registrado" y no verifica.
3. **Aprobación**: la administración aprueba la cuenta y el socio recibe "Cuenta aprobada".
4. **Primera vez / olvidé mi contraseña** (`/activar`): cédula → código de 6 dígitos al
   WhatsApp registrado (vence en 15 min, 5 intentos) → nueva contraseña (8+ caracteres,
   distinta de la cédula, repetida). El mismo camino sirve para activar y para recuperar; el
   mensaje de WhatsApp cambia ("Activa tu cuenta" o "Recuperar acceso").

`users.password_set_at` (migración `1788700000000_password-activation`) marca cuándo el socio
creó su contraseña. Si es NULL la cuenta está **pendiente de activar**: el login responde
`code: ACTIVATION_REQUIRED` y el frontend lleva a `/activar`. Crear la contraseña con el código
la rellena y cierra las sesiones abiertas. La administración no es una fila de `users` y no se
ve afectada.

## Paso al nuevo sistema: ya se hizo, no se repite

Al pasar al nuevo sistema de acceso se anularon, una sola vez, las contraseñas de los socios que
ya existían, para que cada uno creara la suya con un código por WhatsApp. **Eso ya se hizo y no
se vuelve a hacer**: no hay que anular contraseñas en masa nunca más. Si se repitiera, también
anularía la contraseña de quienes se registraron después con el formulario, y les obligaría a
crearla dos veces.

Quien se registra crea su contraseña en el formulario y su cuenta queda activada desde ese
momento (`password_set_at` se rellena al registrarse): no pasa por `/activar`. `/activar`
queda para el socio que olvidó su contraseña.

## Cambiar el workflow de n8n a la verificación en el backend

1. Exportar y guardar el workflow actual (contiene secretos: fuera de Git, permisos 600):
   `docker exec n8n n8n export:workflow --id=<id> --output=/tmp/verificacion-backup.json`.
2. Parchear: `node backend/scripts/n8n-whatsapp-verification.cjs backup.json parcheado.json`.
3. Importar `parcheado.json` en n8n, publicarlo y reiniciar n8n.
4. Probar con un número real: un mensaje desde el número registrado verifica; desde otro
   número responde "Número distinto al registrado".

Volver atrás = importar el respaldo del paso 1.
