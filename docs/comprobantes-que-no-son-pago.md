# Imágenes que no son comprobantes

**Caso real (7 dic 2026):** una socia nueva mandó dos capturas al número de SOMA mientras entraba por primera vez:
- la pantalla de inicio de sesión con el error «Debes verificar tu número de WhatsApp primero»;
- su panel, para preguntar si debía instalar la app.

Las dos entraron como comprobantes y quedaron en Revisar Pagos. A los 3 días saltó la alerta «Comprobantes sin resolver». Antes ya se habían descartado a mano capturas de la tabla del reparto de interés que se mandaron por error.

## Qué hace SOMA ahora

Cada imagen pasa por el OCR, como siempre. Si es una pantalla de SOMA, se descarta sola:
- `dismissed_by = 'auto'`, con el motivo «No es un comprobante: captura de una pantalla de SOMA»;
- diagnóstico con categoría `not_a_receipt`.

Además:
- No se pregunta el grupo, no pasa a revisión y no se avisa a nadie: ni al socio ni a la administración.
- No se marca el chat como leído. SOMA no contesta esa imagen, así que el chat queda pendiente para que una persona responda la duda.
- En Revisar Pagos se cuenta en la casilla «No eran comprobantes».

Código: `backend/src/receipts/not-a-receipt.ts` (puro, `detectNotAReceipt`) y `ShadowModeService.processIntake`.

## Cuándo se considera «pantalla de SOMA»

Tienen que cumplirse las dos cosas:
1. **Se reconoce una pantalla de SOMA**, de una de estas dos formas:
   - al menos dos frases distintas de pantallas de SOMA, por ejemplo: «bancasoma», «Ingresa tus credenciales», «Usuario o cédula», «Iniciar sesión», «Mis grupos», «Entrar al grupo», «Instala SOMA», «Estás en N grupo», «lo que debes», «Cómo pagar», «equitativa»;
   - o «cumple» repetido 3 veces o más, como en cada fila de la tabla del reparto (el OCR a veces lo lee «GUMPLL»). Esto basta solo, porque ningún comprobante lo dice ni una vez.
2. **Ninguna señal de pago:**
   - sin banco ni N.º de transacción detectados;
   - sin palabras de comprobante bancario: transferencia, depósito, beneficiario, efectivo, cuenta de origen/destino/ahorros, N.º de comprobante, referencia…

Con una sola frase de SOMA, o con cualquier señal de pago, la imagen sigue el camino de siempre.

## Lo que NO se descarta solo

Una imagen **ilegible**, o que no se parece a nada conocido, sigue yendo a revisión, como antes:
- puede ser un pago real mal fotografiado;
- descartarla sola haría que la administración nunca lo viera.

Ejemplos: una foto borrosa, la captura de un chat o la foto de otra cosa. Solo se descarta lo que SOMA **reconoce** como otra cosa.

Antes de activarlo se pasó la regla por todos los comprobantes guardados en producción (122). Solo marcó las 2 capturas de la socia y las 4 capturas de la tabla del reparto que ya se habían descartado a mano. Ningún pago real quedó marcado.

Pruebas: `not-a-receipt.spec.ts`, con textos OCR reales de producción y los datos personales cambiados.
