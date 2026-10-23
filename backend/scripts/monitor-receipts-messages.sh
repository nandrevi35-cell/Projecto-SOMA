#!/usr/bin/env bash
# Pensado para el cron de root del servidor (p. ej. /usr/local/sbin/soma-monitor, */30); corre aunque Nest esté caído.
set -euo pipefail
SOMA_MONITOR_LOG=${SOMA_MONITOR_LOG:-/root/backups/monitor.log}
SOMA_MONITOR_DB_USER=${SOMA_MONITOR_DB_USER:-nixjosue}
SOMA_MONITOR_DB_NAME=${SOMA_MONITOR_DB_NAME:-SOMAdb}
SOMA_MONITOR_CONTAINER=$(docker ps --filter name=^soma-postgres$ --format '{{.Names}}' | head -n 1)
if [ -z "$SOMA_MONITOR_CONTAINER" ]; then
  printf '%s ERROR: PostgreSQL de SOMA no encontrado\n' "$(date --iso-8601=seconds)" >> "$SOMA_MONITOR_LOG"
  exit 1
fi
SOMA_MONITOR_SQL="SELECT json_build_object(
  'comprobantes_sin_procesar', (SELECT count(*) FROM whatsapp_receipt_intakes WHERE processed_at IS NULL AND voucher_id IS NULL AND dismissed_at IS NULL AND received_at < now()-interval '10 minutes'),
  'confirmaciones_sin_generar', (SELECT count(*) FROM receipt_notification_outbox WHERE completed_at IS NULL AND created_at < now()-interval '10 minutes'),
  'mensajes_atascados', (SELECT count(*) FROM notification_deliveries WHERE state IN ('queued','processing','retry') AND next_attempt_at < now()-interval '1 hour'),
  'mensajes_requieren_revision', (SELECT count(*) FROM notification_deliveries WHERE state='review'),
  'programacion_fallida', (SELECT count(*) FROM notification_automation_runs WHERE run_day=(now() AT TIME ZONE 'America/Guayaquil')::date AND state IN ('failed','simulated'))
)"
if ! SOMA_MONITOR_COUNTS=$(docker exec "$SOMA_MONITOR_CONTAINER" psql -U "$SOMA_MONITOR_DB_USER" -d "$SOMA_MONITOR_DB_NAME" -X -qAt -v ON_ERROR_STOP=1 -c "$SOMA_MONITOR_SQL" 2>&1); then
  printf '%s ERROR: no se pudo consultar comprobantes y mensajes\n' "$(date --iso-8601=seconds)" >> "$SOMA_MONITOR_LOG"
  exit 1
fi
printf '%s SUPERVISION: %s\n' "$(date --iso-8601=seconds)" "$SOMA_MONITOR_COUNTS" >> "$SOMA_MONITOR_LOG"
