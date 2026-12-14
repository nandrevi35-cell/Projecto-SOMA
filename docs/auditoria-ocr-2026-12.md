# Auditoría del OCR de comprobantes (dic 2026)

**Origen:** el 14 dic 2026 un comprobante correcto de $108.85 quedó en revisión con el motivo «la cuenta o el titular receptor no pudieron verificarse». El OCR había leído «Cuenta destino» como «Cuertacestira» (PR #133). A partir de ese caso se revisaron todos los comprobantes guardados en producción.

## Método

- Se tomó el texto OCR guardado de los 123 comprobantes (`shadow_voucher_decisions.raw_ocr_text`).
- Se pasó por `parseReceiptText` y se comparó con lo que quedó registrado en `vouchers` (93 con pago): monto, N.º de transacción, fecha, banco y cuenta destino.
- Las imágenes no se volvieron a leer: se midió solo el parser.

## Lo que se encontró y se corrigió

| Campo | Antes | Después | Causa |
|---|---|---|---|
| Cuenta destino (Pichincha) | 16 registrados sin ella | 0 apps de Pichincha sin ella | La etiqueta pálida «Cuenta destino» llega de mil formas: «Crrrracestiroa», «Cierta cestiro», «Cteria», «CtePIAa Cstipo». A veces el `***` de la máscara se pega como un 2 o un 7 («20824»). |
| Fecha del recibo térmico de depósito | 4 sin fecha | 0 | El mes se lee con dígitos: «ju1», «ag0», «n0v», «0t». |
| Banco | 3 sin banco | 1 | «PICMINCIA», «ESCMINCHA», «BancoPichincaa». |
| N.º de documento del depósito | 1 sin él | 0 | «pocumento». |

Monto y N.º de transacción de las transferencias por app ya salían bien en los 93.

Las 3 «fechas distintas» que quedan no son errores del OCR: el comprobante dice 15 de octubre y quien lo registró a mano puso el 16.

**Por qué importa la cuenta destino:** desde que SOMA exige verificar la cuenta que recibe el dinero (`matchesDestinationAccount`), un comprobante sin cuenta destino no se registra solo. Va a revisión con aviso a la administración. Con el parser anterior, 16 de los pagos que en su momento se aplicaron solos hoy habrían ido a revisión.

**Cómo se lee ahora la cuenta destino de Pichincha:**
- Si la etiqueta no se reconoce, la línea de la cuenta destino es la que precede a «Banco destino <banco>». El OCR la lee como «Barco cestira Banco Pichincha», y esa línea nunca empieza por «Banco».
- Solo se toman los cuatro dígitos del final de esa línea.
- El titular y la cuenta completa los sigue verificando `AutoApplyService`.

Pruebas: `receipt-parser.spec.ts` → «lecturas OCR rotas de comprobantes reales».

## Segunda fase: las imágenes reales

La primera fase midió solo el parser sobre el texto guardado. Después se volvieron a leer **las 123 imágenes** con el OCR actual, con un banco de pruebas que queda en el repo (`docs/ocr-banco-de-pruebas.md`).

Resultado: una sola lectura deja pasar errores que parecen válidos. Por eso ahora hay dos compuertas nuevas:
- el monto confirmado por dos lecturas independientes;
- la detección de duplicados tolerante a dígitos mal leídos.

Detalle y números en `docs/ocr-banco-de-pruebas.md`.

## Propuestas pendientes (no implementadas, requieren decisión)

1. **Depósitos en efectivo en un agente Pichincha** (recibo térmico «COPITIENDA EXPRESS»): 5 en el año, todos registrados a mano.
   - El recibo imprime la cuenta enmascarada **«22XXXXXX24»**: solo se ven los dos primeros y los dos últimos dígitos. Hoy nunca se verifica.
   - Se podría aceptar con estas condiciones: prefijo y sufijo iguales a los de la cuenta del grupo, 10 dígitos y el nombre completo del titular impreso.
   - Es una verificación más débil que la de las transferencias (4 dígitos visibles en lugar de 4 más el titular de la app). Además, el recibo no dice quién depositó: el socio sale solo del teléfono.
   - Recomendación: dejarlos en revisión mientras sean pocos.
2. **Correr el banco de pruebas una vez al mes en 2027** (`scripts/ocr-benchmark.sh --desde=2027-01-01`), para ver bancos o formatos nuevos antes de que se acumulen en Revisar Pagos.
