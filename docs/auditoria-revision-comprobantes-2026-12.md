# Auditoría de la revisión de comprobantes (14 dic 2026)

**Qué se revisó:** todo el recorrido de un comprobante por WhatsApp, desde que llega hasta que queda registrado, descartado o pendiente. Se midió con los datos de producción (127 comprobantes, jul–dic 2026) y se cruzó con el código después de los arreglos del día: PR #131, #133–#137, #139 y #140.

No incluye nombres ni teléfonos. El OCR ya tiene su propia auditoría: `docs/auditoria-ocr-2026-12.md` y `docs/ocr-banco-de-pruebas.md`.

## 1. Cómo terminan los comprobantes

| Mes | Recibidos | Con pago | Descartados solos | Descartados por el admin | Abiertos |
|---|---|---|---|---|---|
| jul | 33 | 21 | 0 | 12 | 0 |
| ago | 20 | 17 | 0 | 3 | 0 |
| sep | 25 | 18 | 1 | 6 | 0 |
| oct | 19 | 17 | 1 | 1 | 0 |
| nov | 20 | 17 | 3 | 0 | 0 |
| dic (al 14) | 10 | 5 | 1 | 2 | **2** |

El registro automático está encendido en los dos grupos desde octubre. Desde entonces:

| | Pagos | Tiempo hasta quedar registrado |
|---|---|---|
| Se registraron solos | **22** (56 %) | inmediato (máx. 2 h, por reproceso) |
| Los registró el admin desde Revisar Pagos | **17** (44 %) | mediana ≈ 1 h; los peores, **84 h, 53 h y 41 h** |

Nada quedó sin procesar: 0 comprobantes con error de procesamiento y como máximo 2 intentos.

## 2. Por qué fueron a mano (los 17 desde octubre)

| Motivo | Casos | ¿Lo corrigen los arreglos de hoy? |
|---|---|---|
| No se leyó la fecha (`missing_receipt_date`) | 6 | **Sí**: el parser actual lee la fecha en los 6. |
| Fecha «fuera de rango» (`date_out_of_range`) | 3 | **Sí**: eran transferencias de fin de semana fechadas el lunes. Hoy se aceptan hasta 7 días hacia adelante. |
| No se leyó el N.º de transacción | 2 | **Sí** el número. Uno sigue sin cuenta destino: es un depósito en agente, que va a revisión a propósito. |
| Cuenta destino sin verificar | 1 | **Sí** (PR #133/#134). |
| Las dos lecturas del monto no coinciden | 1 | No, y está bien: es la compuerta nueva funcionando. |
| El reparto entre cargos no es exacto | 4 | Ver §3. Dos ya no irían a mano (ahorro voluntario de diciembre, multas). Dos son dudas reales. |

**Estimación:** con el código de hoy, entre 10 y 11 de esos 17 se habrían registrado solos. Eso lleva el registro automático de ~56 % a **~80 %**.

Es una estimación hecha con el parser sobre el texto guardado. Las demás compuertas no se volvieron a correr. El banco de pruebas da 86 de 93 pagos que pasan las compuertas del OCR.

## 3. Hallazgos

### H1. Un reenvío correcto se descarta en favor de una copia que no se puede registrar — **alta**

**Caso real (14 dic):** un pago de $525 de un préstamo.

1. El socio envió el comprobante por un grupo de WhatsApp a las 18:30. Las cuotas de su préstamo en el grupo 2026 todavía no existían; se crearon 12 minutos después, al reestructurarlo. SOMA dedujo el grupo 2027, donde no debía $525, y lo mandó a revisión.
2. A las 18:46 lo reenvió por privado. Esa copia **calzaba exacto** con las cuotas del préstamo y se habría registrado sola.
3. SOMA la descartó como «Reenvío duplicado» de la primera, porque `findEquivalentPendingIntake` (`shadow-mode.service.ts`) siempre se queda con la copia más antigua que siga pendiente.
4. «Reintentar» sobre la primera siguió proponiendo 2027.
5. El administrador terminó descartando la primera como «Comprobante duplicado» y registrando los $525 a mano desde el panel de pagos.

**Propuesta:** cuando una copia nueva del mismo comprobante (mismo N.º, banco y monto) pasa todas las compuertas, registrarla y descartar la vieja pendiente. Lo correcto es descartar la vieja, no la que sí se puede registrar.

### H2. El pago de $525 quedó registrado sin su N.º de comprobante — **alta**

Ese registro manual (`source = admin_manual`) no guarda el N.º de transacción ni queda ligado a ninguno de los dos comprobantes. Ya pasaba con otros: **3 de 50 pagos** desde octubre no tienen N.º.

La protección contra duplicados (`findExistingVoucher`) busca por N.º y banco. Si ese mismo comprobante vuelve a llegar dentro de un año, o se reenvía por error, nada lo reconoce como ya registrado.

Esta vez no pasaría nada, porque el préstamo ya está pagado y el reparto no calzaría. Con una cuota mensual, en cambio, podría registrarse dos veces.

**Propuestas:**
- Completar el N.º en ese pago (dato que ya está en el comprobante: 192539999, Pichincha). Es un cambio de un dato en producción; requiere tu OK.
- Que el panel de pagos pida el N.º cuando el pago viene de un comprobante, y que Revisar Pagos permita **cambiar el grupo** de un comprobante. Así no hay que descartarlo y registrarlo por fuera.

### H3. Dos capturas de pantalla de SOMA siguen abiertas en Revisar Pagos desde el 8 dic — **media**

Son una captura del panel de un socio y una de la pantalla de ingreso con el aviso «Debes verificar tu número de WhatsApp primero». Esa segunda captura muestra a una persona trabada en la verificación seis días antes del caso del 14 dic.

Llegaron antes del arreglo de hoy (PR #131), que ya descarta solas estas imágenes, pero no se volvieron a procesar. El aviso de comprobantes sin resolver funcionó: salió el 11 y el 14 de diciembre.

**Propuesta:** volver a pasarlas por el filtro, para que se descarten solas sin avisos. Toca datos de producción; requiere tu OK.

### H4. Ninguno de los dos grupos tiene tope por comprobante — **media**

`auto_payment_config.max_amount` está vacío en los dos grupos. El OCR lee la imagen, no el banco, así que una captura editada se registra por lo que diga, hasta el tope diario.

El pago más alto registrado en todo el año fue de $525. Además, una lectura del OCR dio $5,155.60; nunca se registró, pero muestra que un monto absurdo puede llegar a las compuertas.

**Propuesta:** fijar un tope por grupo, por ejemplo $600 en 2027. Lo que lo supere va a revisión con el motivo «Los pagos de este monto los confirma la administración». Es una decisión tuya.

### H5. Pagos con multas de varios meses que no calzan — **baja**

**Caso del 16 nov:** $373.50 cubría dos meses de cuota, préstamo y gestión, más las multas de octubre ($17.50 y $35). SOMA propuso el reparto sin las multas y le sobraron justo $52.50, la suma de esas multas.

La búsqueda exacta ya considera base + multa, pero con 8 cargos no encontró la combinación. Pasó una vez en el año, así que no urge. Conviene revisarla antes de 2027: con más socios y más meses atrasados habrá más casos así.

### H6. Una gestión vieja de $0.50 sin pagar vuelve ambiguo el pago del mes — **baja, correcto**

**Caso del 12 nov:** $20.50 podía ser la cuota y la gestión de noviembre, o la cuota de noviembre más la gestión pendiente de octubre. SOMA no adivinó y lo mandó a revisión (`ambiguous_exact_match`). Es lo que debe hacer.

## 4. Lo que ya funciona bien

- **Ninguna pérdida de mensajes:** Evolution y SOMA coinciden en los últimos 10 días (ver `docs/verificacion-de-whatsapp.md`). Desde el PR #140 cualquier mensaje que n8n no entregue se recupera solo.
- **Duplicados del mismo comprobante:**
  - 5 reenvíos se descartaron solos.
  - Ninguna imagen repetida creó dos pagos. La misma foto por privado y por un grupo se junta por su huella (`image_sha256`).
- **Sin errores ni bloqueos:** ningún comprobante con error de procesamiento, ninguna entrega de aviso fallida.
- **Aviso de comprobantes olvidados:** el aviso de los de más de 3 días salió cuando correspondía.
- **Al socio ya no le llega «en revisión»** (PR #139). Hasta hoy se habían enviado 25 de esos avisos, 12 desde noviembre. Lo que sí recibe es la confirmación cuando su pago queda registrado. Con revisiones que en el peor caso tardaron 84 h, eso hace más importante el tiempo de respuesta del administrador (§5).
- **Pregunta «¿Para qué grupo?»:** salió una vez y se respondió.

## 5. Recomendaciones, en orden

1. **H1 + H2:**
   - una copia que se puede registrar le gana a una pendiente;
   - no se pierde el N.º en los registros manuales;
   - Revisar Pagos permite corregir el grupo.

   Evita que se repita lo del $525.
2. **H3:** volver a pasar las 2 capturas por el filtro. **H2:** completar el N.º del pago de $525. Los dos con tu OK.
3. **H4:** decidir el tope por comprobante para 2027.
4. **Tiempo de respuesta:** el aviso al administrador sale al instante, pero hubo revisiones de 41–84 h. Ahora el socio no recibe nada mientras espera. Conviene un recordatorio a las 24 h de un comprobante en revisión sin resolver; hoy el recordatorio llega a los 3 días.
5. **Una vez al mes en 2027:**
   - correr el banco de pruebas del OCR (`docs/ocr-banco-de-pruebas.md`);
   - correr las consultas de esta auditoría (§6), para ver el porcentaje automático real y los motivos nuevos.

## 6. Cómo repetir las mediciones

En el VPS, contra `SOMAdb`:
- **Embudo por mes:** `whatsapp_receipt_intakes` con `voucher_id`, `dismissed_by` y `dismissed_at`.
- **Automático o a mano:** `vouchers.source`. `auto_applied` = solo; `whatsapp_auto` = admin desde Revisar Pagos; `admin_manual` = panel de pagos sin comprobante.
- **Motivos:** `shadow_voucher_decisions.auto_apply_reason` y `diagnosis->>'code'`.
- **Historial de cada comprobante:** `receipt_diagnostic_events` (decisión, reintentos, revisión humana).

## 7. Lo que se hizo después (14 dic, decisión del usuario)

- **H2 y H3: no se reprocesa nada.** Los pagos están al día. Las 2 capturas abiertas se descartaron a mano (`dismissed_by = 'admin'`, «Limpieza 14/12/2026»). El N.º del pago de $525 no se completó.
- **H1 y la asignación por grupo:** PR #142, en producción desde el 15 dic. Detalle en `docs/comprobantes-varios-grupos.md`. Hace cuatro cosas:
  - una regla elige el único grupo abierto donde el monto calza exacto;
  - «Reintentar» de Caja vuelve a elegir el grupo;
  - cada 15 min se revisan los comprobantes que quedaron en revisión porque el monto no calzaba;
  - un reenvío que calza le gana a la copia pendiente.
- **Siguen abiertos:** H4 (el tope por comprobante), H5, H6 y el recordatorio a las 24 h.
