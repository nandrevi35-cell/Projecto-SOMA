#!/usr/bin/env bash
# Inventario del VPS de SOMA — insumo para la migración (docs/migracion-servidor-local.md §3.1)
#
# Captura el estado REAL de la infraestructura: servicios Swarm, contenedores, volúmenes,
# redes, variables de entorno completas, versiones, crontab, dominios y estado de las
# bases. Hace falta porque SECRETS_VAULT.md y GUIA_DE_TRABAJO.md quedaron atrasados
# (el vault dice "28 migraciones"; hoy hay 50 archivos en backend/migrations/).
#
# Es de SOLO LECTURA: no reinicia, no modifica y no borra nada.
#
# Uso, como root en el VPS:
#   bash /root/vps-inventory.sh
#
# ############################################################################
# #  LA SALIDA CONTIENE TODOS LOS SECRETOS EN TEXTO PLANO (JWT_SECRET,       #
# #  passwords de DB, API keys, N8N_ENCRYPTION_KEY).                         #
# #  NUNCA la commitees. Tráela por scp, usala para completar el vault, y    #
# #  borrá /root/soma-migration/ del VPS cuando termines.                    #
# ############################################################################

set -uo pipefail

OUT="${1:-/root/soma-migration}"
umask 077
mkdir -p "$OUT"

log() { printf '\n==> %s\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

if [ "$(id -u)" -ne 0 ]; then
  echo "AVISO: no corre como root. El env de los contenedores y el crontab pueden salir incompletos." >&2
fi

log "Escribiendo en $OUT"

# ---------------------------------------------------------------- host
log "Host y sistema"
{
  echo "# Generado: $(date -Is)"
  echo "# Hostname: $(hostname)"
  echo
  echo "## OS"; cat /etc/os-release 2>/dev/null
  echo; echo "## Kernel"; uname -a
  echo; echo "## Zona horaria"; timedatectl 2>/dev/null || cat /etc/timezone 2>/dev/null
  echo; echo "## CPU / RAM"; nproc; free -h
  echo; echo "## Disco"; df -h
  echo; echo "## IPs"; ip -brief address 2>/dev/null || ifconfig 2>/dev/null
  echo; echo "## Puertos escuchando"; ss -tulpn 2>/dev/null || netstat -tulpn 2>/dev/null
} > "$OUT/01-host.txt" 2>&1

# ---------------------------------------------------------------- docker
log "Docker: servicios, contenedores, volúmenes, redes"
{
  echo "## docker version"; docker version 2>&1
  echo; echo "## docker info"; docker info 2>&1
  echo; echo "## Swarm: servicios"
  docker service ls 2>&1
  echo; echo "## Swarm: detalle por servicio (réplicas, imagen, puertos, mounts)"
  docker service ls --format '{{.Name}}' 2>/dev/null | while read -r s; do
    [ -z "$s" ] && continue
    echo "### $s"
    docker service inspect "$s" 2>&1
    echo
  done
  echo; echo "## Contenedores en ejecución"
  docker ps -a --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}' 2>&1
  echo; echo "## Volúmenes"
  docker volume ls 2>&1
  echo; echo "## Detalle de volúmenes (punto de montaje en el host)"
  docker volume ls --format '{{.Name}}' 2>/dev/null | while read -r v; do
    [ -z "$v" ] && continue
    echo "### $v"
    docker volume inspect "$v" 2>&1
  done
  echo; echo "## Redes"
  docker network ls 2>&1
  echo; echo "## Imágenes"
  docker image ls 2>&1
  echo; echo "## Uso de disco de Docker"
  docker system df -v 2>&1
} > "$OUT/02-docker.txt" 2>&1

# ------------------------------------------------- env de cada contenedor
log "Variables de entorno de cada contenedor  [SECRETOS]"
{
  echo "# ATENCION: secretos en texto plano. No commitear."
  echo
  docker ps -a --format '{{.Names}}' 2>/dev/null | while read -r c; do
    [ -z "$c" ] && continue
    echo "########## $c"
    echo "# imagen: $(docker inspect --format '{{.Config.Image}}' "$c" 2>/dev/null)"
    echo "# cmd:    $(docker inspect --format '{{json .Config.Cmd}}' "$c" 2>/dev/null)"
    echo "# mounts:"
    docker inspect --format '{{range .Mounts}}#   {{.Type}} {{.Source}} -> {{.Destination}} (rw={{.RW}}){{println}}{{end}}' "$c" 2>/dev/null
    echo "# env:"
    docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$c" 2>/dev/null
    echo
  done
} > "$OUT/03-env-SECRETOS.txt" 2>&1

# -------------------------------------------- versiones dentro del runtime
log "Versiones de runtime dentro de los contenedores"
{
  docker ps --format '{{.Names}}' 2>/dev/null | while read -r c; do
    [ -z "$c" ] && continue
    v="$(docker exec "$c" node -v 2>/dev/null)"
    [ -n "$v" ] && echo "$c : node $v"
  done
  echo
  echo "## Healthcheck de cada contenedor (el del backend se guardó por API, es fácil de perder)"
  docker ps -a --format '{{.Names}}' 2>/dev/null | while read -r c; do
    [ -z "$c" ] && continue
    hc="$(docker inspect --format '{{json .Config.Healthcheck}}' "$c" 2>/dev/null)"
    st="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}}' "$c" 2>/dev/null)"
    echo "$c : estado=$st config=$hc"
  done
} > "$OUT/04-runtime.txt" 2>&1

# ---------------------------------------------------------------- postgres
log "Bases de datos Postgres"
{
  docker ps --format '{{.Names}}\t{{.Image}}' 2>/dev/null | grep -i postgres | cut -f1 | while read -r c; do
    [ -z "$c" ] && continue
    # Usa las credenciales que el propio contenedor declara: sirve para los 3 Postgres
    PGU="$(docker exec "$c" sh -c 'echo "$POSTGRES_USER"' 2>/dev/null | tr -d '\r')"
    PGD="$(docker exec "$c" sh -c 'echo "$POSTGRES_DB"' 2>/dev/null | tr -d '\r')"
    [ -z "$PGU" ] && PGU=postgres
    [ -z "$PGD" ] && PGD="$PGU"
    echo "########## $c  (user=$PGU db=$PGD)"
    echo "## version"
    docker exec "$c" psql -U "$PGU" -d "$PGD" -tAc 'SELECT version()' 2>&1
    echo "## bases y tamaños"
    docker exec "$c" psql -U "$PGU" -d "$PGD" -c \
      "SELECT datname, pg_size_pretty(pg_database_size(datname)) AS size
         FROM pg_database WHERE datistemplate = false ORDER BY pg_database_size(datname) DESC;" 2>&1
    echo "## tablas y filas estimadas"
    docker exec "$c" psql -U "$PGU" -d "$PGD" -c \
      "SELECT relname, n_live_tup AS filas_aprox,
              pg_size_pretty(pg_total_relation_size(relid)) AS size
         FROM pg_stat_user_tables ORDER BY n_live_tup DESC;" 2>&1
    echo "## extensiones"
    docker exec "$c" psql -U "$PGU" -d "$PGD" -c '\dx' 2>&1
    echo
  done
} > "$OUT/05-postgres.txt" 2>&1

# ----------------------------------------------- SOMAdb: estado funcional
log "SOMAdb: migraciones y conteos de negocio"
SOMA_PG="$(docker ps --format '{{.Names}}' 2>/dev/null | grep -iE 'postgres' | while read -r c; do
  if docker exec "$c" psql -U "$(docker exec "$c" sh -c 'echo $POSTGRES_USER' 2>/dev/null | tr -d '\r')" \
       -lqt 2>/dev/null | grep -qi 'SOMAdb'; then echo "$c"; break; fi
done)"
{
  if [ -z "${SOMA_PG:-}" ]; then
    echo "NO SE ENCONTRÓ el contenedor con SOMAdb. Revisar a mano."
  else
    PGU="$(docker exec "$SOMA_PG" sh -c 'echo "$POSTGRES_USER"' 2>/dev/null | tr -d '\r')"
    echo "# contenedor: $SOMA_PG (user=$PGU)"
    echo
    echo "## pgmigrations aplicadas (comparar con: ls backend/migrations/*.ts | wc -l)"
    docker exec "$SOMA_PG" psql -U "$PGU" -d SOMAdb -tAc 'SELECT count(*) FROM pgmigrations' 2>&1
    echo "## últimas 15 migraciones"
    docker exec "$SOMA_PG" psql -U "$PGU" -d SOMAdb -c \
      'SELECT id, name, run_on FROM pgmigrations ORDER BY id DESC LIMIT 15;' 2>&1
    echo "## conteos de negocio (línea base para verificar el restore)"
    docker exec "$SOMA_PG" psql -U "$PGU" -d SOMAdb -c "
      SELECT 'users' t, count(*) n FROM users
      UNION ALL SELECT 'savings_groups', count(*) FROM savings_groups
      UNION ALL SELECT 'group_members', count(*) FROM group_members
      UNION ALL SELECT 'charges', count(*) FROM charges
      UNION ALL SELECT 'vouchers', count(*) FROM vouchers
      UNION ALL SELECT 'voucher_allocations', count(*) FROM voucher_allocations
      UNION ALL SELECT 'internal_transfers', count(*) FROM internal_transfers
      UNION ALL SELECT 'loans', count(*) FROM loans
      UNION ALL SELECT 'notification_logs', count(*) FROM notification_logs
      UNION ALL SELECT 'member_action_log', count(*) FROM member_action_log
      ORDER BY 1;" 2>&1
    echo "## reloj simulado (system_config) — debe estar en tiempo real, no simulado"
    docker exec "$SOMA_PG" psql -U "$PGU" -d SOMAdb -c 'SELECT * FROM system_config;' 2>&1
    echo "## notificaciones atascadas (queued) — drenar antes del corte"
    docker exec "$SOMA_PG" psql -U "$PGU" -d SOMAdb -c \
      "SELECT status, count(*) FROM notification_logs GROUP BY status ORDER BY 2 DESC;" 2>&1
  fi
} > "$OUT/06-somadb.txt" 2>&1

# ---------------------------------------------------------------- crons
log "Crontab y scripts del host"
{
  echo "## crontab de root"; crontab -l 2>&1
  echo; echo "## /etc/cron.d"; ls -la /etc/cron.d 2>&1
  echo; echo "## /root/backups"; ls -la /root/backups 2>&1
  for f in /root/backups/*.sh; do
    [ -f "$f" ] || continue
    echo; echo "### $f"; cat "$f" 2>&1
  done
  echo; echo "## Últimas líneas de los logs de backup/monitor"
  tail -n 25 /root/backups/backup.log 2>/dev/null
  tail -n 25 /root/backups/monitor.log 2>/dev/null
  echo; echo "## Dumps existentes (retención)"
  ls -lh /root/backups/*.sql.gz 2>/dev/null | tail -20
} > "$OUT/07-crons.txt" 2>&1

# ------------------------------------------- volumen de comprobantes
log "Volumen de comprobantes y APKs"
RECEIPTS=/var/lib/soma/receipts
{
  echo "## $RECEIPTS"
  if [ -d "$RECEIPTS" ]; then
    du -sh "$RECEIPTS" 2>&1
    echo; echo "## estructura (2 niveles)"; find "$RECEIPTS" -maxdepth 2 -type d -exec du -sh {} \; 2>&1
    echo; echo "## cantidad de archivos"; find "$RECEIPTS" -type f | wc -l
    echo; echo "## mobile-releases"; ls -la "$RECEIPTS/mobile-releases" 2>&1
    echo; echo "## android.json"; cat "$RECEIPTS/mobile-releases/android.json" 2>&1
    echo; echo "## SHA-256 de los APK (verificar tras el rsync)"
    sha256sum "$RECEIPTS"/mobile-releases/*.apk 2>&1
  else
    echo "NO EXISTE. Buscar el punto de montaje real en 02-docker.txt (mounts del backend)."
  fi
} > "$OUT/08-receipts-volume.txt" 2>&1

# ---------------------------------------------------------------- dominios
log "Dominios, Traefik y Dokploy"
{
  echo "## Labels de Traefik por servicio (dominios y routers)"
  docker service ls --format '{{.Name}}' 2>/dev/null | while read -r s; do
    [ -z "$s" ] && continue
    lbl="$(docker service inspect "$s" \
      --format '{{range $k,$v := .Spec.Labels}}{{$k}}={{$v}}{{println}}{{end}}' 2>/dev/null | grep -i traefik)"
    [ -n "$lbl" ] && { echo "### $s"; echo "$lbl"; echo; }
  done
  echo "## Config de Traefik en el host"
  find /etc/dokploy -maxdepth 3 -type f \( -name '*.yml' -o -name '*.yaml' -o -name '*.toml' \) 2>/dev/null
  echo; echo "## Certificados (acme) — NO se migran, se re-emiten"
  ls -la /etc/dokploy/traefik/dynamic 2>/dev/null
  find /etc/dokploy -name 'acme.json' -exec ls -lh {} \; 2>/dev/null
  echo; echo "## Resolución DNS actual de los 4 hostnames"
  for h in bancasoma.site dokploy.bancasoma.site n8n.bancasoma.site evolution.bancasoma.site; do
    printf '%s -> %s\n' "$h" "$(getent hosts "$h" 2>/dev/null | awk '{print $1}' | tr '\n' ' ')"
  done
} > "$OUT/09-dominios.txt" 2>&1

# ------------------------------------------------- otros proyectos ajenos
log "Otros proyectos en el VPS (no SOMA)"
{
  echo "## /root (primer nivel) — buscar proyectos ajenos a SOMA"
  ls -la /root 2>&1
  echo; echo "## /root/resourcepacks (proyecto personal del usuario — decidir si se migra)"
  du -sh /root/resourcepacks 2>/dev/null
  ls -la /root/resourcepacks 2>/dev/null | head -30
  echo; echo "## servicios systemd habilitados que no sean de Docker/Dokploy"
  systemctl list-units --type=service --state=running --no-pager 2>/dev/null
} > "$OUT/10-otros-proyectos.txt" 2>&1

# ---------------------------------------------------------------- cierre
log "Listo"
chmod -R go-rwx "$OUT" 2>/dev/null
ls -la "$OUT"

cat <<EOF

========================================================================
Inventario completo en: $OUT

  01-host.txt             sistema, disco, puertos
  02-docker.txt           servicios Swarm, contenedores, volúmenes, redes
  03-env-SECRETOS.txt     env completo de cada contenedor  <-- SECRETOS
  04-runtime.txt          versiones de Node y healthchecks
  05-postgres.txt         las 3 bases: versión, tamaño, tablas
  06-somadb.txt           pgmigrations, conteos de negocio, reloj simulado
  07-crons.txt            crontab y scripts de /root/backups
  08-receipts-volume.txt  comprobantes y APKs + SHA-256
  09-dominios.txt         Traefik, dominios, DNS
  10-otros-proyectos.txt  qué más vive en este VPS

SIGUIENTE PASO
  1) Traerlo:   scp -r root@<vps>:$OUT ./
  2) Completar SECRETS_VAULT.md con lo que falta:
       N8N_ENCRYPTION_KEY, WHATSAPP_RECEIPT_WEBHOOK_SECRET,
       ADMIN_WHATSAPP_PHONE, CORS_ORIGIN
     (todas están en 03-env-SECRETOS.txt)
  3) Borrarlo del VPS:   rm -rf $OUT

NO COMMITEAR NADA DE ESTA CARPETA.
========================================================================
EOF
