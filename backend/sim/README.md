# Simulación de un año completo

`sim/simulate.ts` simula un grupo con bolsas de capital de enero a diciembre de 2027 con el **código
real** de SOMA (los servicios de Nest, sin cron) sobre un Postgres vacío y migrado. No se conecta a
WhatsApp: la cola de mensajes se reemplaza por una que solo anota cada mensaje.

## Cómo avanza el tiempo

`sim/clock.ts` mueve a la vez:

- la hora de la app (`Date`), con un desfase ajustable;
- la hora de Postgres: la base queda con `search_path = sim, pg_catalog, public` y `sim.now()` lee
  `sim.clock`, así cada `NOW()` de las consultas devuelve el día simulado. Las columnas con
  `DEFAULT now()` quedaron ligadas a la hora real al migrar (solo afectan fechas de auditoría).

Cada día: avisos del lunes a suspendidos (08:00), avisos diarios (09:00), préstamos, pagos de los
socios (manuales o por comprobante de WhatsApp con el camino real de auto-aplicación), depósitos y
retiros de ahorro extra, actividades y ventas externas, salidas de liquidez, suspensiones, las
confirmaciones de comprobantes (22:00) y la verificación del libro (`LedgerIntegrityService.check`).
Diciembre: vista previa del cierre, agasajo, premios, cobertura del Fondo SOMA, aprobación,
entregas (efectivo y transferencia con comprobante, una revertida), pago tardío de un préstamo y lo
que se recupera después del cierre.

## Escenarios (`sim/scenarios.ts`)

- `base`: el comportamiento del grupo 2026 (medido en agregados) más ahorro extra.
- `estres`: más atrasos y morosos, préstamos que no se pagan, una actividad que pierde y caja corta.
- `bordes`: un año normal con casos límite inyectados (cada uno con el resultado esperado).

## Cómo correrla

En CI: workflow **Simulación del año** (`.github/workflows/simulacion.yml`), a mano o al subir una rama
`claude/simulacion-*`. Deja `sim-output/<escenario>.json` como artefacto.

En local (Postgres real y vacío, ya migrado):

```bash
DB_HOST=... DB_PORT=... DB_USER=... DB_PASSWORD=... DB_NAME=... npx ts-node -T -P tsconfig.json sim/simulate.ts base sim-output
```

Con PGlite (`SIM_SKIP_FREEZE=1`) solo sirve para probar el simulador: PGlite no admite consultas en
paralelo dentro de una transacción ni las tareas de fondo de la app, así que aparecen errores que en
Postgres real no existen, y no se puede aprobar el cierre.

## Qué revisa

El JSON trae, mes a mes, caja, Fondo SOMA, dinero libre y prestado de las bolsas, lo cobrado por
concepto, multas, atrasos, préstamos y avisos; el resultado de los pagos (manual, WhatsApp
automático, a revisión); las fallas inesperadas; los días con el libro descuadrado; los avisos por tipo,
los días con más mensajes a una misma persona y los textos raros (`undefined`, `NaN`, montos
negativos); el resumen del cierre con el cuadre `Σ entregas + Fondo SOMA después = caja`, y los casos
de borde.
