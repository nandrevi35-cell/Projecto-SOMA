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

## Exigir la activación a todos los socios (una sola vez)

Deja inutilizables las contraseñas de los socios y los obliga a crear una nueva con un código
por WhatsApp. Requiere la migración aplicada y el código desplegado.

```sql
-- Respaldo antes: pg_dump de SOMAdb (ver respaldo-y-restauracion.md)
BEGIN;
UPDATE users SET password = '!activacion-pendiente', password_set_at = NULL,
                 recovery_token = NULL, recovery_expires_at = NULL;
DELETE FROM auth_active_sessions WHERE subject <> 'admin';
COMMIT;
```

`'!activacion-pendiente'` no es un hash bcrypt válido, así que ninguna contraseña coincide.
Un socio sin teléfono registrado no podría recibir el código: revisar antes con
`SELECT count(*) FROM users WHERE telefono IS NULL OR telefono = ''`.

## Cambiar el workflow de n8n a la verificación en el backend

1. Exportar y guardar el workflow actual (contiene secretos: fuera de Git, permisos 600):
   `docker exec n8n n8n export:workflow --id=<id> --output=/tmp/verificacion-backup.json`.
2. Parchear: `node backend/scripts/n8n-whatsapp-verification.cjs backup.json parcheado.json`.
3. Importar `parcheado.json` en n8n, publicarlo y reiniciar n8n.
4. Probar con un número real: un mensaje desde el número registrado verifica; desde otro
   número responde "Número distinto al registrado".

Volver atrás = importar el respaldo del paso 1.
