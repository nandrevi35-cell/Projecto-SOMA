#!/usr/bin/env bash
# Prueba de restauración de SOMAdb. Se instala en /usr/local/sbin/soma-restore-test y lo
# corre cron el día 1 de cada mes a las 04:00 (después del respaldo de las 03:00). Ver
# docs/respaldo-y-restauracion.md.
#
# Un respaldo que nunca se restauró no está probado. Esto saca SOMAdb.dump del ÚLTIMO
# snapshot del repositorio restic local, lo restaura en un Postgres 15 desechable SIN RED
# (`--network none`: no puede hablar con nada) y compara el número de filas de las tablas de
# dinero con la base real. Solo SOMAdb: nunca restaura evolution_db (levantarla en otro lado
# roba la sesión de WhatsApp) ni toca ningún contenedor de producción, que solo se lee.
#
# Resultado en /var/lib/soma-backup/last_restore_test.json; el monitor
# (soma-monitor) avisa si falla o si lleva más de 40 días sin correr bien.

set -Eeuo pipefail
umask 077

CONF=/etc/soma-backup
LOCAL_REPO=/var/backups/soma-restic
STATE=/var/lib/soma-backup
LOG=/var/log/soma-backup.log
WORK=$(mktemp -d /var/backups/soma-restore-test.XXXXXX)
NAME="soma-restore-test-$$"
TABLES="users savings_groups group_members charges vouchers voucher_allocations loans internal_transfers pgmigrations"

export RESTIC_PASSWORD_FILE="$CONF/restic.pass"
export RESTIC_CACHE_DIR=/var/cache/restic

log() { printf '[%s] restore-test: %s\n' "$(date '+%F %T')" "$*" | tee -a "$LOG"; }
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "${WORK:?}"; }
fail() {
  log "ERROR: $*"
  printf '{"time":"%s","ok":false,"error":"%s"}\n' "$(date -Is)" "$*" > "$STATE/last_restore_test.json"
  cleanup; exit 1
}
trap 'fail "fallo inesperado en la linea $LINENO"' ERR
trap cleanup EXIT

mkdir -p "$STATE"
log "inicio"

# 1) Extraer solo el dump del último snapshot. `latest` es EL más reciente del host. No usar
#    `--latest 1`: da el último de cada grupo de rutas, y el repositorio tiene dos (el del
#    servidor de casa, 17 rutas, hasta 2026-11-09, y el del VPS, 12 rutas). Con `head -1`
#    se restauraba el del 9 de noviembre y la prueba del 2026-12-01 falló al comparar.
SNAP=$(restic -r "$LOCAL_REPO" snapshots --host soma-servidor --json latest | grep -o '"short_id":"[^"]*"' | head -1 | cut -d'"' -f4)
[ -n "$SNAP" ] || fail "no hay snapshots en el repositorio local"
restic -r "$LOCAL_REPO" restore "$SNAP" --target "$WORK" --include /var/backups/soma-stage/db/SOMAdb.dump >/dev/null
DUMP="$WORK/var/backups/soma-stage/db/SOMAdb.dump"
[ -s "$DUMP" ] || fail "el snapshot $SNAP no trae SOMAdb.dump"

# 2) Postgres desechable, sin red, con el dump montado de solo lectura.
docker run -d --rm --name "$NAME" --network none \
  -e POSTGRES_PASSWORD="$(head -c 24 /dev/urandom | base64 | tr -dc A-Za-z0-9)" \
  -v "$DUMP:/dump/SOMAdb.dump:ro" postgres:15 >/dev/null
for _ in $(seq 1 60); do docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 2; done
docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1 || fail "el Postgres de prueba no arrancó"
# --no-owner/--no-acl: el rol nixjosue no existe en el contenedor de prueba.
docker exec "$NAME" createdb -U postgres SOMAdb
docker exec "$NAME" pg_restore -U postgres -d SOMAdb --no-owner --no-acl --exit-on-error /dump/SOMAdb.dump \
  || fail "pg_restore falló con el snapshot $SNAP"

# 3) Comparar filas con la base real. La real puede tener algo más (pasaron horas desde el
#    respaldo), pero nunca menos, y una tabla vacía en la copia es un fallo.
LIVE=$(docker ps -q -f 'name=^soma-postgres$' | head -1)
[ -n "$LIVE" ] || fail "no se encontró soma-postgres"
count() { docker exec "$1" psql -U "$2" -d SOMAdb -XqAt -c "SELECT count(*) FROM $3"; }
DETAIL=""
for t in $TABLES; do
  r=$(count "$NAME" postgres "$t") || fail "la copia restaurada no tiene la tabla $t"
  l=$(count "$LIVE" nixjosue "$t")
  DETAIL="$DETAIL\"$t\":[$r,$l],"
  [ "$r" -gt 0 ] || [ "$l" -eq 0 ] || fail "la tabla $t quedó vacía en la copia restaurada"
  [ "$r" -le "$l" ] || fail "la copia tiene más filas que la real en $t ($r > $l)"
  [ "$t" != pgmigrations ] || [ "$r" -eq "$l" ] || fail "la copia tiene $r migraciones y la real $l"
done

printf '{"time":"%s","ok":true,"snapshot":"%s","rows_restored_vs_live":{%s}}\n' \
  "$(date -Is)" "$SNAP" "${DETAIL%,}" > "$STATE/last_restore_test.json"
log "OK: snapshot $SNAP restaurado y comparado"
