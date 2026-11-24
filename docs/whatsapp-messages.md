# Guía de mensajes de WhatsApp

Los avisos de SOMA deben responder, en este orden: **qué ocurrió**, **a quién y a qué grupo afecta**, **qué importe o estado está confirmado** y **qué hacer después**. Usa un título `SOMA · …`, párrafos cortos y una sola acción principal. No añadas saludos aleatorios extensos ni emojis como sustituto de una etiqueta.

## Veracidad de los estados

- Un comprobante recibido o ilegible **no** equivale a un pago registrado.
- Distingue «importe declarado», «aplicado a la cuenta» y «saldo pendiente». Una respuesta de la API proveedora no prueba entrega ni lectura en WhatsApp.
- Un saldo al día se refiere solo a los cargos registrados hasta el periodo indicado; no promete que obligaciones futuras estén pagadas.
- En comunicaciones personales, separa dinero que el usuario debe de dinero que le deben. No lo mezcles con cargos del grupo.
- Nunca incluyas contraseñas. Los códigos de recuperación se muestran solo al destinatario y se advierte que no debe compartirlos.

## Lenguaje y formato (auditoría 2026-10-27)

Escribe para un socio que no conoce términos financieros ni las reglas del grupo:

- **Dinero**: siempre `money()` de `message-catalog.ts` → `$4,800.50` (punto decimal, coma de miles), igual que el panel del socio. Nunca `toFixed` a mano ni `Intl` con `es-EC` (daba `$4.800,50` y el socio veía dos formatos).
- **Fechas**: `ecDate()` / `ecDayMonth()` en hora de Ecuador (`dd/mm/aaaa`). Nunca `getDate()`/`getMonth()`: el servidor corre en UTC y un vencimiento del 15 salía como 16.
- **Conceptos**: los mismos nombres que la app (`Cuota mensual`, `Agasajo`, `Cuota de préstamo`, `Cuota de gestión`, `Multa por atraso`, `Actividad extra`); nunca un tipo interno (`extra_activity`).
- **Multas**: cada multa se explica en una línea (`describeFine`: días de atraso, porcentaje y sobre qué monto). Solo se dice "sube cada día" cuando la regla es diaria.
- **Sin jerga**: «lo prestado» en vez de «capital» en el plan de préstamo; nada de «regularización», «importe aplicado», «redistribución del interés no asignado» o «promedio del fondo» sin explicar.
- **Promesas**: si un mensaje dice «te escribiremos», tiene que existir el aviso que lo cumple (p. ej. `buildReceiptDismissedMessage` cuando la administración descarta un comprobante en revisión).
- **Alertas al admin**: nombre del socio y conteos, nunca UUID.

«Responde a este mensaje» es válido: además de quedar como pista para comprobantes, las respuestas las lee la administración directamente en el WhatsApp del número de SOMA.

## Implementación y revisión

Los textos puros viven en `backend/src/messaging/message-catalog.ts`, `backend/src/notifications/message-builder.ts`, `backend/src/notifications/personal-message-builder.ts`, `backend/src/loans/loan-message-builder.ts`, `backend/src/loans/loan-request-message-builder.ts`, `backend/src/charges/closure-report.ts` y `backend/src/charges/annual-closeout-message.ts`. La galería administrativa usa esos mismos constructores con **datos ficticios** (`message-previews.ts`); abrirla no envía mensajes. **Ningún texto que se envía a un socio se arma en línea dentro de un servicio**: va en un constructor y tiene su ejemplo en la galería (`message-previews.spec.ts` lista los obligatorios). La confirmación de pago real se armaba aparte y la galería mostraba otra distinta. Al agregar un flujo, añade un caso ficticio y una prueba que compruebe el estado financiero comunicado.

El envío manual puede saltarse la deduplicación diaria, pero **nunca borra registros anteriores**. Revisa destinatario, importes, multas y periodo en la vista previa antes de confirmar. Evita incluir datos personales en alertas a números no verificados.

Para validar cambios, ejecuta `cd backend && npm test -- --runInBand`, `npm run build` en backend y frontend, y `cd frontend && npm test`. Las pruebas no sustituyen una revisión humana de los textos con datos reales antes de habilitar envíos masivos.
