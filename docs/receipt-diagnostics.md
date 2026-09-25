# Diagnóstico y trazabilidad de comprobantes

El diagnóstico automático indica **qué observó SOMA**, no quién tuvo la culpa. Un monto, fecha o número de transacción no extraído se clasifica como brecha de extracción: puede deberse al OCR, a un formato bancario no soportado o a la imagen. Solo una persona que compare imagen y texto OCR debe marcar «calidad del documento» como causa verificada.

## Flujo de un caso

1. El webhook conserva imagen, teléfono y hora en `whatsapp_receipt_intakes`.
2. OCR y parser proponen campos; una fecha no reconocida permanece vacía. La autoaplicación exige fecha válida, identidad no ambigua, comprobante no duplicado y asignación inequívoca.
3. `shadow_voucher_decisions.diagnosis` guarda código, categoría, acción sugerida y evidencia no personal (presencia de campos, cantidad de coincidencias, estrategia y sobrante). `auto_apply_reason` conserva el motivo técnico del gate.
4. `receipt_diagnostic_events` añade eventos de decisión, reintento, falla OCR, clasificación humana y descarte. El voucher y su fecha siguen siendo la fuente de verdad del pago.
5. En «Centro de evidencias», la administración compara imagen y OCR, registra una causa verificada y una nota. Clasificar **no** registra, revierte ni modifica valores financieros.

Si el motor OCR falla antes de producir una decisión, el caso se muestra como fallo técnico, no «sin identificar». El botón «Reintentar lectura OCR» está limitado a esos casos abiertos. El reintento puede autoaplicar el pago si esta vez el comprobante satisface todas las reglas; la interfaz exige confirmación.
Todo reintento de autoaplicación vuelve a comprobar que el teléfono siga correspondiendo al socio y que el titular no figure como destinatario de un desembolso.

Los casos previos a esta migración mantienen diagnóstico nulo y aparecen como «Sin diagnóstico histórico»; no se inventa una causa retrospectiva. Los códigos automáticos son revisables: `extraction`, `identity`, `allocation`, `operational`, `system`, `duplicate`, `not_incoming` y `document_review`.

## Auditoría histórica (julio–septiembre de 2026)

Consulta de solo lectura en producción: 78 imágenes recibidas, 49 autoaplicadas, 7 vinculadas manualmente, 15 descartadas y 7 aún abiertas al momento de la revisión. Hubo 30 avisos al administrador: 21 por falta de asignación exacta, 4 por duplicado, 4 por número de transacción no reconocido y 1 por fecha fuera de ventana. Son **avisos**, no 30 pagos diferentes.

En tres de las cuatro vinculaciones manuales sin número de transacción, la propuesta de cargos coincidió exactamente con lo registrado después por la persona; el bloqueo fue la lectura del identificador. Dos formatos físicos observados (`Documento. - <número>` y `Documento. * <número>`) ya se cubren con una extracción delimitada y pruebas. El cuarto caso y los tres pagos de asignación secuencial no justifican autoaplicar: algunas asignaciones finales difirieron de la propuesta.

Cuatro capturas descartadas el 17 de julio eran estadísticas/conversaciones, aunque el OCR encontró cifras y fechas. Si la imagen es de tipo desconocido, confianza ≤ 0,2 y no tiene banco, identificador ni vocabulario de pago, se conserva para inspección, pero no se intenta autoaplicar ni se envía una alerta que la describa como pago. Otro descarte era un desembolso hacia el socio; la detección de dirección invertida lo excluye del flujo de ingresos. Los reenvíos repetidos se deduplican antes de alertar. Estas medidas no alteran vouchers históricos.

## Despliegue seguro

La migración `1787200000000_receipt-diagnostics.ts` añade columnas y una tabla; no reescribe pagos ni comprobantes históricos. Aplicarla junto al backend nuevo, antes de procesar nuevos intakes. En producción seguir `GUIA_DE_TRABAJO.md` (`npm run migrate:up:prod` dentro del contenedor backend). No ejecutar un reproceso masivo ni reinterpretar automáticamente registros antiguos. Validar un caso de cada categoría con imagen, OCR y asignaciones antes de aumentar la autonomía.
