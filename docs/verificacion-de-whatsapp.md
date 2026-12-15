# Verificación del WhatsApp en el registro

## Cómo funciona

El socio siempre escribe primero (decisión del usuario, 2026-12-14): SOMA nunca abre la conversación.

1. Al terminar el registro, la página abre `wa.me/593979400335` con el texto «Hola SOMA, solicito validación. Mi cédula es: X».
2. Evolution recibe el mensaje y lo pasa a n8n («Verificación Humanizada SOMA»).
3. n8n llama a `POST /webhooks/whatsapp-verification`.
4. `AuthService.verifyWhatsappNumber` verifica solo si el mensaje viene **del número registrado**.
5. n8n envía la respuesta.

Queda registrado por qué camino se verificó cada cuenta: `users.whatsapp_verified_at` y `users.whatsapp_verified_by` (migración `1789270000000`). Los valores de `whatsapp_verified_by` son:

| Valor | Significa |
|---|---|
| `whatsapp` | Camino normal: n8n procesó el mensaje. |
| `respaldo` | n8n no lo procesó y el backend lo encontró en Evolution. |
| `admin:<sub>` | El administrador lo marcó a mano. |

## Qué puede fallar y qué lo cubre

**El 2026-12-14**, dos socios escribieron y nadie les respondió. WhatsApp mostró sus mensajes en el celular de SOMA, pero **no se los entregó al dispositivo vinculado** (Evolution): no hubo `messages.upsert`, ni un error de descifrado, ni el aviso `Message ignored with messageStubParameters`.

Es una limitación conocida de los dispositivos vinculados. La documentación y los reportes señalan estas causas:

- Mensajes temporales en el chat: [evolution-api #2773](https://github.com/evolution-foundation/evolution-api/issues/2773).
- «Chat restringido» de quien escribe: [Baileys #3121](https://github.com/WhiskeySockets/Baileys/issues/3121).
- Sesiones atascadas: [evolution-api #2790](https://github.com/evolution-foundation/evolution-api/issues/2790).

Ese mensaje **no se puede recuperar** desde el servidor. `requestPlaceholderResend` necesita que haya llegado al menos un aviso del mensaje, y `fetchMessageHistory` falla en dispositivos vinculados ([Baileys #2452](https://github.com/WhiskeySockets/Baileys/issues/2452)). Solo la API oficial de WhatsApp Cloud garantiza la entrega, y se descartó por ahora (decisión del usuario: solo detección).

Por eso el sistema **detecta** el problema y lo deja resolver en un toque:

| Falla | Qué la cubre |
|---|---|
| n8n caído, reiniciado o el webhook falló: el mensaje está en Evolution, pero nadie lo procesó. | `WhatsappVerificationRecoveryService`: cada 2 min, solo si hay cuentas sin verificar de las últimas 72 h, lee en Evolution los «Mi cédula es…» con más de 90 s y aplica la misma regla. Responde al socio solo si esa pasada lo verificó (UPDATE condicional), así que no hay doble respuesta. A un número distinto no le escribe. |
| WhatsApp no entregó el mensaje a Evolution. | `scripts/soma-monitor.sh`: al abrir ese chat en el celular, Evolution registra «Original message not found for update» (un «leído» de un mensaje que no tiene). El monitor avisa una vez por mensaje: «Mensaje que no llegó al servidor». |
| Cualquier causa: el socio sigue sin verificar. | `OperationalMonitorService.unverifiedRegistrations`: a los 10 min de registrarse, un aviso por cuenta al canal de administración con el nombre completo, el número y la hora. |
| Hay que destrabarlo. | Usuarios → «No WA · Verificar» (`POST /auth/admin/verify-whatsapp/:id`). Úsalo solo después de ver en el celular de SOMA que el mensaje vino del número registrado. Queda `admin:<sub>`. |

## Todo lo que llega (comprobantes y textos)

Las dos primeras capas de la tabla valen para **cualquier** mensaje, no solo para la cédula. El monitor del servidor no distingue: avisa de cualquier mensaje privado que WhatsApp no entregó a Evolution.

El respaldo con n8n caído también es general: `InboundRecoveryService` (`receipts/inbound-recovery*.ts`).

- **Cuándo corre:** cada 3 minutos.
- **Qué mira:** los mensajes de las últimas 6 horas en Evolution que tienen más de 3 minutos.
- **Qué elige:** los que n8n habría reenviado, con las mismas reglas que «Detectar Comprobante» y «Detectar Texto Suelto». Quedan fuera los mensajes propios, las cédulas, el canal de administración, los audios, las reacciones y las difusiones.
- **Qué hace con ellos:** si SOMA no los tiene (`whatsapp_receipt_intakes`, `whatsapp_text_messages`), los pasa por el mismo camino que el webhook: `ReceiptsWebhookService.ingest` (la imagen se descarga de Evolution como hace n8n) o `ReceiptsTextWebhookService.ingest`.
- **Registro:** cada mensaje recuperado queda una sola vez en `whatsapp_inbound_recoveries` (migración `1789280000000`) y nunca se vuelve a pasar. Así un texto viejo no puede responder a una propuesta de préstamo abierta después.
- **Aviso:** la administración recibe «Mensajes recuperados» con cuántos fueron y cuántos no se pudieron recuperar. Si llega, n8n está fallando.

**Comprobación del 2026-12-14:** se comparó lo guardado en Evolution en los 10 días anteriores contra SOMA. Fuera de las cédulas, no faltaba nada. Lo único ausente fueron dos textos del canal de administración y una foto repetida en un grupo de WhatsApp, que ya había llegado por privado 48 s antes.

## Probar

- Backend: `npx jest src/auth/whatsapp-verification src/notifications/operational-monitor src/receipts/inbound-recovery`.
- Monitor del servidor: `DRY_RUN=1 soma-monitor` lista los «MENSAJE QUE NO LLEGÓ» de los últimos 11 minutos, sin enviar nada.
