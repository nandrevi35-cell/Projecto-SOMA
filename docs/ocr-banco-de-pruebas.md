# Banco de pruebas del OCR

**Para qué:** en 2027 habrá muchos más comprobantes por WhatsApp. Revisarlos a mano no escala. Cada cambio del OCR o del parser se mide contra **todas las imágenes reales** de producción antes de desplegarlo. Arreglar un caso a la vez no alcanza.

## Qué mide

`backend/scripts/ocr-benchmark.ts` vuelve a leer cada imagen con el mismo `OcrService` de producción y la pasa por el parser. Por cada pago que quedó registrado en `vouchers` mide:
- **Campo leído:** monto, N.º de transacción, fecha, banco, cuenta destino y cuenta destino verificada contra la cuenta del grupo (`matchesDestinationAccount`).
- **Coincide con lo registrado:** monto, N.º de transacción y fecha.
- **Pasa las compuertas del OCR:** monto, N.º de transacción, fecha y cuenta destino verificada. Es lo mínimo para que un comprobante se registre solo. Las demás compuertas (asignación exacta, duplicado, tope) no dependen del OCR.
- **Pagos marcados como «no es comprobante»:** tiene que ser siempre 0 (`docs/comprobantes-que-no-son-pago.md`).

El resumen (`resumen-<variante>.json`) no trae nombres ni montos: solo porcentajes e ids de comprobante. Los textos leídos (`textos-<variante>.json`) sí traen nombres. Quedan en la carpeta de salida, privada y fuera del repo.

## Cómo correrlo (en el VPS)

```bash
cd ~/SOMA && git pull && (cd backend && npm ci)
scripts/ocr-benchmark.sh                       # todos los comprobantes
scripts/ocr-benchmark.sh --desde=2027-01-01    # solo los del año
scripts/ocr-benchmark.sh --limit=10            # prueba rápida
```

- Tarda unos 7 s por imagen y corre con prioridad baja (`nice`).
- Las imágenes se copian a una carpeta temporal que se borra al terminar.
- Los resultados quedan en `~/ocr-benchmark/<fecha>/`.

## Cuándo correrlo

- **Antes de desplegar cualquier cambio** en `receipt-parser.ts`, `ocr.service.ts`, `not-a-receipt.ts` o `matchesDestinationAccount`. Se corre antes y después, y el PR incluye los dos resúmenes. No se acepta un cambio que baje «pasan compuertas» ni que marque un pago como «no es comprobante».
- **Una vez al mes** durante 2027, con `--desde`, para ver bancos o formatos nuevos antes de que se acumulen en Revisar Pagos.

## Resultados (14 dic 2026, 123 comprobantes, 93 pagos registrados)

| | Una lectura (antes) | Dos lecturas del monto (ahora) |
|---|---|---|
| Pasan las compuertas del OCR | 86 de 93 (92.5 %) | 86 de 93 (92.5 %) |
| **Monto mal leído que igual pasó** | **1** ($119.50 leído $119.80) | **0** |
| Monto leído | 100 % | 100 % (98.9 % confirmado por las dos lecturas) |
| Pagos marcados «no es comprobante» | 0 | 0 |
| Segundos por imagen | 6 | 9 |

Los 7 que no pasan:
- 5 son depósitos en efectivo en un agente, con la cuenta enmascarada «22XXXXXX24». Es una decisión pendiente; ver `docs/auditoria-ocr-2026-12.md`.
- 1 es una app donde la «J» del titular abreviado salió como «|».
- 1 es una foto de la pantalla, no una captura.

Todos van a revisión: ninguno se registra con un dato equivocado.

## Lo que se aprendió (y por qué hay dos compuertas)

1. **Releer la imagen entera con otros ajustes no sirve para el N.º de transacción.** Se probaron 6 procesamientos (tamaños y umbrales). El de producción es el mejor: lee mal 3 de 88 números, y los demás leen mal 23–24. Exigir que dos lecturas coincidan en el número habría mandado casi un tercio a revisión.
2. **El monto sí se confirma con una segunda lectura independiente** (gris, sin umbral, 1600 px). Coincide en 92 de 93, y la única diferencia es justo el monto mal leído. Es la compuerta `amount_unconfirmed`.
3. **La fuente de Pichincha confunde 5↔8 y 0↔6** en el N.º de comprobante. El riesgo de un número mal leído es un **duplicado**: el mismo comprobante reenviado, en otra captura, puede leerse con otro número y pasar por pago nuevo. La compuerta `possible_duplicate` lo manda a revisión si ya hay un pago del mismo socio con el mismo monto, la misma fecha y un número a 1–2 dígitos de distancia. En los 230 pagos con número de 2026 no junta dos pagos distintos.
4. **Algunos números guardados en `vouchers` están mal leídos**, por el OCR de entonces. Mirando las imágenes, el comprobante dice 14860164 y 53618915, y se guardó 11860164 y 55618915. No afecta el dinero, pero la «verdad registrada» no es perfecta. Cuando el banco de pruebas marca un número distinto, hay que mirar la imagen antes de dar por malo el OCR.

## En Revisar Pagos

**Caso real (14 dic 2026):** un recibo térmico de depósito por $106.50.
- La primera lectura dio $106.80; la segunda, $106.50.
- No se registró solo: le faltaba el N.º de documento y las lecturas no coincidían.
- Aun así, el panel de pago precargaba $106.80 y la fecha con el año «2094».

Ahora, cuando las dos lecturas del monto no coinciden (`diagnosis.evidence.amountSecondReading`):
- el panel no precarga ningún monto ni propone un reparto;
- muestra en rojo los dos valores leídos, para que quien registra mire la imagen.

Una fecha a más de un año de cuando llegó el comprobante se descarta (`plausibleReceiptDate`): no se usa ni se muestra.
