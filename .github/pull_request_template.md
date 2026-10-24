## Qué cambia y por qué

<!-- Comportamiento visible, no solo archivos. -->

## Dinero, datos y despliegue

- [ ] ¿Toca pagos, multas, préstamos, traspasos o el cierre anual? Si es así: caso nuevo en `backend/test/ledger-db.e2e-spec.ts` y sin hallazgos de `LEDGER_INTEGRITY_SQL`.
- [ ] ¿Trae migración? Es aditiva y se aplica después del deploy con `npm run migrate:up:prod` (nunca DDL a mano en producción).
- [ ] ¿Cambia variables de entorno, crons o scripts del servidor (`scripts/`)? Quedó documentado cómo instalarlos.
- [ ] ¿Cambia el dominio o algo que use la app Android? Revisar la sección de la app móvil en `CLAUDE.md`.

## Documentación

- [ ] `CLAUDE.md` / `GUIA_DE_TRABAJO.md` / `docs/` siguen describiendo el código tal como queda (si algo dejó de ser cierto, se corrigió en este PR).

## Verificación

<!-- Qué se probó y cómo; capturas si cambia la interfaz. -->
