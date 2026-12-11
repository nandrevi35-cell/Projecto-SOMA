# Ahorro voluntario de diciembre

Desde noviembre de 2026 los grupos tienen «Sin cuota en diciembre» (`fees.skipDecember`): el ahorro de diciembre se devuelve en el cierre pocos días después, así que no se cobra. Algunos socios igual mandan sus $20.

**Caso real:** Lorena Andrade mandó $20.50 el 9 de diciembre de 2026. Los $0.50 eran la gestión, que sí existe. Los $20 no tenían cargo al que ir y el comprobante quedó en Revisar Pagos.

**Decisión del usuario (11 dic 2026):** ese dinero se registra para cualquier socio que lo mande.
- Suma a su ahorro y se le devuelve en el cierre.
- No genera multa y **no genera reparto de interés**.
- Al socio no se le explica nada de eso: recibe la confirmación de pago de siempre.
- Queda registrado para el cierre.

## Cómo se guarda

Es una cuota de diciembre (`charges.type = 'fee'`, período `AAAA-12`) con **`charges.voluntary = true`** (migración `1789250000000`).
- Se crea y se paga en la misma transacción, con nota «Ahorro voluntario de diciembre».
- Un segundo envío suma al mismo cargo.
- Vence el 31 de diciembre. Como se paga al crearse, nunca está atrasada: ni multa ni «mes con atraso».
- **Cierre:** la devuelve como cualquier cuota, en `feeRefund`, y también cuenta en la columna «ahorro».
- **Reparto del interés:** `getInterestDistribution` la deja fuera de los aportes (`feeContributions`), que son el peso de cada socio en el reparto.
- **Grupos con bolsas (2027+):** el dinero entra a la bolsa de cuota. En diciembre no puede haber préstamos nuevos, así que no gana interés.
- **Pantallas:** las de Caja y el panel del socio la muestran como la cuota de diciembre pagada.

## Cuándo aplica

Código puro: `backend/src/charges/voluntary-savings.ts`. Registro: `VoluntarySavingsService` en `charges/voluntary-savings.service.ts`.

Tienen que cumplirse todas estas condiciones:
1. El grupo tiene las cuotas activas y «Sin cuota en diciembre».
2. El pago es de diciembre del año del grupo, en hora de Ecuador.
3. El socio está activo: no suspendido ni liquidado.
4. No tiene una cuota de diciembre normal. Si la tiene, el pago va a ella como siempre.
5. El comprobante cubre **todo** lo que debe en el grupo, cada cargo completo con su multa viva.
6. Lo que sobra es de al menos **$1**: unos centavos de más son un error de lectura o de redondeo.

Si algo de eso no se cumple, no se escribe nada y el comprobante queda en Revisar Pagos.

## Los dos caminos

- **Automático (WhatsApp):**
  - Si la propuesta del comprobante cubre lo que debe y le sobra al menos $1, `AutoApplyService.tryApply` pasa por las compuertas de siempre: N.º de transacción, duplicado, fecha, cuenta receptora, tope por comprobante y tope diario.
  - Después, dentro de la misma transacción y con los candados del socio y del grupo, `VoluntarySavingsService.registerWithClient` vuelve a calcular todo con los saldos vivos.
  - Solo de un socio: un comprobante familiar con sobrante va a revisión.
  - Si no se puede, va a revisión con el motivo `voluntary_savings_not_applicable`.
- **Manual (Revisar Pagos):**
  - En el panel de pago de un comprobante de diciembre aparece el botón **«Registrar con ahorro de diciembre»** (`member-payment/ToVoluntarySavingsButton.tsx`).
  - Llama a `POST /charges/group/:groupId/voluntary-savings` y aplica las mismas reglas.

Pruebas: `voluntary-savings.spec.ts` (reglas) y `test/voluntary-savings-db.e2e-spec.ts` (Postgres real: el caso de Lorena, segundo envío, deuda con multa, montos que no alcanzan, el reparto de interés y el camino por WhatsApp).
