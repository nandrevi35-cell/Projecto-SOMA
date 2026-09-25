# Guía de mensajes de WhatsApp

Los avisos de SOMA deben responder, en este orden: **qué ocurrió**, **a quién y a qué grupo afecta**, **qué importe o estado está confirmado** y **qué hacer después**. Usa un título `SOMA · …`, párrafos cortos y una sola acción principal. No añadas saludos aleatorios extensos ni emojis como sustituto de una etiqueta.

## Veracidad de los estados

- Un comprobante recibido o ilegible **no** equivale a un pago registrado.
- Distingue «importe declarado», «aplicado a la cuenta» y «saldo pendiente». Una respuesta de la API proveedora no prueba entrega ni lectura en WhatsApp.
- Un saldo al día se refiere solo a los cargos registrados hasta el periodo indicado; no promete que obligaciones futuras estén pagadas.
- En comunicaciones personales, separa dinero que el usuario debe de dinero que le deben. No lo mezcles con cargos del grupo.
- Nunca incluyas contraseñas. Los códigos de recuperación se muestran solo al destinatario y se advierte que no debe compartirlos.

## Implementación y revisión

Los textos puros viven en `backend/src/messaging/message-catalog.ts`, `backend/src/notifications/message-builder.ts`, `backend/src/notifications/personal-message-builder.ts`, `backend/src/loans/loan-message-builder.ts` y `backend/src/charges/closure-report.ts`. La galería administrativa usa esos mismos constructores con **datos ficticios** (`message-previews.ts`); abrirla no envía mensajes. Al agregar un flujo, añade un caso ficticio y una prueba que compruebe el estado financiero comunicado.

El envío manual puede saltarse la deduplicación diaria, pero **nunca borra registros anteriores**. Revisa destinatario, importes, multas y periodo en la vista previa antes de confirmar. Evita incluir datos personales en alertas a números no verificados.

Para validar cambios, ejecuta `cd backend && npm test -- --runInBand`, `npm run build` en backend y frontend, y `cd frontend && npm test`. Las pruebas no sustituyen una revisión humana de los textos con datos reales antes de habilitar envíos masivos.
