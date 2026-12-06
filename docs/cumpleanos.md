# Felicitaciones de cumpleaños

Un saludo por WhatsApp el día del cumpleaños de cada socio (dic 2026).

## Cómo se enciende

Se enciende en **Configuración → Avisos y atrasos → Cumpleaños** de cada grupo (`modules_config.birthdays.enabled`). Viene apagado. La tarjeta muestra:
- quién cumple años en los próximos 30 días (nombres completos, «Hoy», «Mañana» o «En N días»);
- cuántos saludos salieron este año;
- un ejemplo del mensaje;
- cuántos socios no tienen fecha de nacimiento.

## Reglas

- **Cuándo:** el día del cumpleaños, desde las 8:00 de Ecuador. Un cron revisa cada 15 minutos hasta las 20:00 y usa el **reloj real**, nunca `TimeService`.
- **Quién:** socios de los grupos con la opción encendida, activos o suspendidos (no los liquidados) y con fecha de nacimiento. SOMA no cumple años.
- **Una vez por persona y año**, con la clave `receipt_key = birthday:<año>:<socio>[:head]`. Si está en dos grupos, el saludo sale por el del ciclo más reciente.
- **Nacidos un 29 de febrero:** en los años no bisiestos se les saluda el 28.
- **A quién le llega:** la misma regla que todos los avisos (`messaging/recipients.ts`, según `notification_mode`):
  - **al socio** (`own`): «SOMA · ¡Feliz cumpleaños!», con una de cuatro frases elegida de forma estable por persona y año;
  - **a su responsable** (`head`): «Hoy cumple años *Eva*. Por favor, salúdala de parte de toda la familia SOMA». Si responde por varias personas que cumplen el mismo día, recibe un solo mensaje («Hoy cumplen años *Eva y Leo*»). Usa «salúdalo» o «salúdala» según el sexo registrado.
- **No dice la edad.**
- **Envío:** pasa por la cola normal de WhatsApp, con su ritmo y su tope diario, como `subtype='birthday'` en `notification_logs`.

## Código

- Reglas y textos puros: `backend/src/notifications/birthday.ts` y su spec.
- Envío y estado: `BirthdayService` (`birthday.service.ts`).
- Rutas: `GET/PUT /groups/:id/birthdays` (`birthday.controller.ts`).
- Ejemplos en el catálogo de mensajes: `birthday` y `birthday_relay`.
- Pantalla: `frontend/src/components/admin/groups/[slug]/BirthdaySetting.tsx`.
- Prueba contra Postgres: `backend/test/birthday-db.e2e-spec.ts`.
