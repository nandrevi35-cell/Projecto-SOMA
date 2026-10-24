#!/usr/bin/env bash
# Respaldo diario COMPLETO de SOMA. Se instala en /usr/local/sbin/soma-backup y lo corre
# cron a las 03:00 (America/Guayaquil). Ver docs/respaldo-y-restauracion.md.
#
# Qué guarda (todo cifrado con restic antes de salir de la máquina):
#   - Las 4 bases Postgres: SOMAdb, evolution_db, n8n y la de Dokploy.
#   - Las imágenes de comprobantes (/var/lib/soma/receipts).
#   - La configuración de Dokploy (/etc/dokploy), el compose de la infraestructura y el
#     token del túnel (/opt/soma), los datos de n8n y de Evolution.
#   - Las variables de entorno REALES de cada contenedor y la definición de cada servicio
#     de Swarm (healthcheck, start-first...): Dokploy guarda las suyas cifradas, así que
#     esta es la copia legible e independiente.
#   - Los dos Docker secrets de Dokploy, que NO se pueden leer con `docker secret` y sin
#     los cuales su base de datos no sirve para restaurar.
#   - Archivos propios del servidor: red, systemd, cron, scripts.
#
# Retención: las últimas KEEP_DAILY copias diarias (14) y una por mes de los últimos
# KEEP_MONTHLY meses (6). Antes era UNA sola copia: si un error borraba o corrompía datos y
# nadie lo notaba antes de las 03:00, el respaldo de esa noche sustituía a la única copia
# buena. Gracias a la deduplicación de restic el historial apenas ocupa espacio (solo se
# guarda lo que cambia). Las copias viejas solo se podan DESPUÉS de que la nueva se creó y
# se verificó, así que un respaldo fallido nunca deja sin copia.
#
# Destinos: SIEMPRE el repositorio local; además el remoto si existe
# /etc/soma-backup/offsite.env (ver la documentación).

set -Eeuo pipefail
umask 077

CONF=/etc/soma-backup
STAGE=/var/backups/soma-stage
LOCAL_REPO=/var/backups/soma-restic
LATEST=/root/backups/latest
STATE=/var/lib/soma-backup
LOG=/var/log/soma-backup.log
KEEP_DAILY="${KEEP_DAILY:-14}"
KEEP_MONTHLY="${KEEP_MONTHLY:-6}"

export RESTIC_PASSWORD_FILE="$CONF/restic.pass"
export RESTIC_CACHE_DIR=/var/cache/restic

ts()  { date '+%F %T'; }
log() { printf '[%s] %s\n' "$(ts)" "$*" | tee -a "$LOG"; }
fail() { log "ERROR: $*"; printf '{"time":"%s","ok":false,"error":"%s"}\n' "$(date -Is)" "$*" > "$STATE/last_status.json"; exit 1; }
trap 'fail "fallo inesperado en la linea $LINENO"' ERR

mkdir -p "$STAGE" "$LATEST" "$STATE" "$RESTIC_CACHE_DIR"
chmod 700 "$STAGE" "$LATEST" "$STATE"
rm -rf "${STAGE:?}"/*
log "=== inicio del respaldo ==="

cid() { docker ps -q -f "name=$1" | head -1; }

# ---------------------------------------------------------------- 1) bases de datos
dump() { # contenedor usuario base archivo
  local c="$1" u="$2" d="$3" out="$STAGE/db/$4"
  mkdir -p "$STAGE/db"
  [ -n "$c" ] || fail "no se encontro el contenedor de $d"
  docker exec "$c" pg_dump -U "$u" -Fc "$d" > "$out"
  head -c 5 "$out" | grep -q PGDMP || fail "el dump de $d no es valido"
  local size; size=$(stat -c%s "$out")
  [ "$size" -gt 20000 ] || fail "el dump de $d es sospechosamente pequeno ($size bytes)"
  log "  dump $d: $(du -h "$out" | cut -f1)"
}
dump "$(cid '^soma-postgres$')"      nixjosue  SOMAdb       SOMAdb.dump
dump "$(cid '^evolution-postgres$')" evolution evolution_db evolution_db.dump
dump "$(cid '^n8n-postgres$')"       n8n       n8n          n8n.dump
dump "$(cid 'dokploy-postgres')"     dokploy   dokploy      dokploy.dump

# ---------------------------------------------------------------- 2) n8n: workflows legibles
mkdir -p "$STAGE/n8n"
if docker exec n8n n8n export:workflow --all --output=/tmp/wf-backup.json >/dev/null 2>&1; then
  docker cp n8n:/tmp/wf-backup.json "$STAGE/n8n/workflows.json" >/dev/null
  docker exec n8n rm -f /tmp/wf-backup.json >/dev/null 2>&1 || true
  log "  workflows de n8n exportados"
else log "  AVISO: no se pudo exportar los workflows de n8n (el dump de su base si esta)"; fi

# ---------------------------------------------------------------- 3) secretos de Dokploy y entorno real
mkdir -p "$STAGE/secretos"
DK=$(docker ps -q -f 'name=^dokploy\.[0-9]' | head -1)
[ -n "$DK" ] || fail "no se encontro el contenedor de Dokploy"
for s in $(docker exec "$DK" sh -c 'ls /run/secrets'); do
  docker exec "$DK" cat "/run/secrets/$s" > "$STAGE/secretos/docker-secret_$s"
done
[ "$(ls "$STAGE/secretos" | wc -l)" -ge 2 ] || fail "no se pudieron leer los secretos de Dokploy"
log "  secretos de Dokploy: $(ls "$STAGE/secretos" | wc -l)"

{ for c in $(docker ps --format '{{.Names}}'); do
    echo "########## $c"
    docker inspect --format '# imagen: {{.Config.Image}}' "$c"
    docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$c"
  done; } > "$STAGE/secretos/entorno-de-contenedores.txt"

mkdir -p "$STAGE/swarm"
for s in $(docker service ls --format '{{.Name}}'); do docker service inspect "$s" > "$STAGE/swarm/service_$s.json"; done
docker service ls > "$STAGE/swarm/servicios.txt"

# ---------------------------------------------------------------- 4) estado del sistema
mkdir -p "$STAGE/sistema"
crontab -l > "$STAGE/sistema/crontab-root.txt" 2>/dev/null || true
sudo -u nixjo crontab -l > "$STAGE/sistema/crontab-nixjo.txt" 2>/dev/null || true
{ echo "# $(ts)"; uname -a; . /etc/os-release; echo "$PRETTY_NAME"; docker --version; restic version
  echo "--- imagenes"; docker image ls --format '{{.Repository}}:{{.Tag}} {{.ID}}'
  echo "--- contenedores"; docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}'
  echo "--- red"; ip -br addr | grep -v veth; echo "--- espacio"; df -h /; } > "$STAGE/sistema/manifiesto.txt" 2>&1 || true

# Lista de rutas a respaldar (solo las que existen)
PATHS=("$STAGE" /var/lib/soma/receipts /etc/dokploy /opt/soma
  /etc/docker/daemon.json /etc/netplan /etc/systemd/logind.conf.d /etc/sysctl.d/99-soma-sysrq.conf
  /usr/local/sbin /home/nixjo/claude-saludo /home/nixjo/.ssh/authorized_keys
  /var/lib/docker/volumes/soma_n8n-data/_data /var/lib/docker/volumes/soma_evolution-instances/_data)
for f in /etc/systemd/system/soma-*.service /etc/systemd/system/wifi-sin-ahorro.service /etc/systemd/system/actions.runner.*.service; do
  [ -e "$f" ] && PATHS+=("$f")
done
EXISTING=(); for p in "${PATHS[@]}"; do [ -e "$p" ] && EXISTING+=("$p"); done

# ---------------------------------------------------------------- 5) copia rapida local (se sustituye cada dia)
rm -rf "${LATEST:?}"/*; cp -a "$STAGE/db" "$LATEST/"; log "  copia rapida en $LATEST"

# ---------------------------------------------------------------- 6) restic
run_repo() { # nombre repo
  local name="$1" repo="$2"
  log ">> repositorio $name"
  restic -r "$repo" snapshots >/dev/null 2>&1 || restic -r "$repo" init >/dev/null
  restic -r "$repo" backup --tag diario --host soma-servidor \
    --exclude '/etc/dokploy/logs' --exclude '/etc/soma-backup' --exclude '/var/lib/soma/receipts/.tmp' \
    "${EXISTING[@]}" 2>&1 | tail -n 6 | tee -a "$LOG"
  # Verificar ANTES de borrar la copia anterior: estructura + que el snapshot nuevo trae las bases.
  restic -r "$repo" check >/dev/null 2>&1 || fail "restic check fallo en $name: NO se borra la copia anterior"
  # grep -c (no -q): con pipefail, -q cierra la tuberia antes de tiempo y hace fallar a restic.
  [ "$(restic -r "$repo" ls latest 2>/dev/null | grep -c 'db/SOMAdb.dump')" -ge 1 ] || fail "el snapshot de $name no contiene SOMAdb.dump: NO se borra la copia anterior"
  restic -r "$repo" forget --host soma-servidor --keep-daily "$KEEP_DAILY" --keep-monthly "$KEEP_MONTHLY" --prune 2>&1 | tail -n 2 | tee -a "$LOG"
  log "   $name verificado: $(restic -r "$repo" stats --mode raw-data 2>/dev/null | grep -i 'total size' | sed 's/^ *//')"
}

run_repo local "$LOCAL_REPO"

OFFSITE_OK="no configurado"
if [ -f "$CONF/offsite.env" ]; then
  set -a; . "$CONF/offsite.env"; set +a
  [ -n "${OFFSITE_REPO:-}" ] || fail "offsite.env no define OFFSITE_REPO"
  run_repo remoto "$OFFSITE_REPO" && OFFSITE_OK="ok"
fi

rm -rf "${STAGE:?}"/*   # no dejar secretos en claro en disco
printf '{"time":"%s","ok":true,"keep_daily":%s,"keep_monthly":%s,"offsite":"%s"}\n' "$(date -Is)" "$KEEP_DAILY" "$KEEP_MONTHLY" "$OFFSITE_OK" > "$STATE/last_status.json"
log "=== respaldo terminado OK (remoto: $OFFSITE_OK) ==="
