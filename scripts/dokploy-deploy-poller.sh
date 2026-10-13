#!/usr/bin/env bash
# Reemplaza el auto-deploy de Dokploy en un servidor sin URL pública.
#
# POR QUÉ HACE FALTA
# La integración GitHub App de Dokploy funciona porque GitHub hace un POST *entrante* al
# panel cuando hay un push. En un servidor de red local ese webhook no puede llegar: no hay
# dominio ni puerto expuesto. Resultado: los push a `dev` dejan de desplegarse solos.
#
# Este script invierte la dirección: consulta GitHub (saliente, siempre funciona) y, cuando
# detecta un commit nuevo en la rama vigilada, dispara el deploy llamando a los webhooks
# *locales* de Dokploy. Pensado para cron.
#
# CONFIGURACIÓN
# Crear /root/soma-deploy/poller.conf (chmod 600) con:
#
#   REPO_URL="https://github.com/nandrevi35-cell/Projecto-SOMA.git"
#   BRANCH="dev"
#   # URL de webhook de cada aplicación: Dokploy -> servicio -> Deployments -> Webhook URL.
#   # Son locales (http://localhost:3000/api/deploy/...), no hace falta exponer nada.
#   WEBHOOK_BACKEND="http://localhost:3000/api/deploy/..."
#   WEBHOOK_FRONTEND="http://localhost:3000/api/deploy/..."
#
# Si el repo es privado, usar un token de solo lectura en REPO_URL:
#   REPO_URL="https://<token>@github.com/nandrevi35-cell/Projecto-SOMA.git"
# El archivo tiene los secretos: chmod 600 y nunca commitearlo.
#
# INSTALACIÓN (cron cada 2 minutos)
#   */2 * * * * /root/soma-deploy/dokploy-deploy-poller.sh >> /root/soma-deploy/poller.log 2>&1
#
# Uso manual:
#   dokploy-deploy-poller.sh            despliega solo si hay un commit nuevo
#   dokploy-deploy-poller.sh --force    despliega ahora, haya o no commit nuevo
#   dokploy-deploy-poller.sh --status   muestra el SHA desplegado y el remoto, sin desplegar

set -uo pipefail

CONF="${POLLER_CONF:-/root/soma-deploy/poller.conf}"
STATE_DIR="$(dirname "$CONF")"
STATE="$STATE_DIR/last-deployed-sha"

log() { printf '[%s] %s\n' "$(date -Is)" "$*"; }
die() { log "ERROR: $*"; exit 1; }

[ -f "$CONF" ] || die "falta el archivo de configuración: $CONF (ver el encabezado de este script)"
# shellcheck source=/dev/null
. "$CONF"

: "${REPO_URL:?REPO_URL no está definido en $CONF}"
: "${BRANCH:=dev}"

command -v git  >/dev/null 2>&1 || die "git no está instalado"
command -v curl >/dev/null 2>&1 || die "curl no está instalado"

mkdir -p "$STATE_DIR"

# SHA actual de la rama en GitHub, sin clonar nada.
remote_sha() {
  git ls-remote "$REPO_URL" "refs/heads/$BRANCH" 2>/dev/null | awk '{print $1}'
}

REMOTE="$(remote_sha)"
[ -n "$REMOTE" ] || die "no se pudo leer $BRANCH de $REPO_URL (¿sin internet, o token inválido si el repo es privado?)"

LAST="$(cat "$STATE" 2>/dev/null || echo '')"

case "${1:-}" in
  --status)
    echo "rama:       $BRANCH"
    echo "remoto:     $REMOTE"
    echo "desplegado: ${LAST:-<ninguno>}"
    [ "$REMOTE" = "$LAST" ] && echo "estado:     al día" || echo "estado:     PENDIENTE de desplegar"
    exit 0
    ;;
  --force) log "forzado: se despliega $REMOTE sin comparar"; LAST="" ;;
esac

if [ "$REMOTE" = "$LAST" ]; then
  # Silencioso a propósito: corre cada 2 minutos y no debe inundar el log.
  exit 0
fi

log "commit nuevo en $BRANCH: ${LAST:-<ninguno>} -> $REMOTE"

# Dispara un webhook de Dokploy. No falla el script entero si uno de los dos no responde:
# queremos saber cuál falló y reintentar en el próximo tick.
trigger() {
  local name="$1" url="$2"
  if [ -z "$url" ]; then
    log "  $name: sin webhook configurado, se omite"
    return 0
  fi
  # Dokploy valida la rama con extractBranchName(headers, body). Sin la cabecera de
  # proveedor no sabe interpretar el cuerpo y responde 301 "Branch Not Match" sin
  # desplegar -- y como 301 no es error para curl, el fallo pasaría desapercibido.
  # Por eso se exige explícitamente un 200.
  local code body
  code="$(curl -sS -o /tmp/dokploy-resp.$$ -w '%{http_code}' --max-time 60 \
    -X POST "$url" \
    -H 'Content-Type: application/json' \
    -H 'x-github-event: push' \
    -d "{\"ref\":\"refs/heads/$BRANCH\"}" 2>/dev/null)" || code=""
  body="$(cat /tmp/dokploy-resp.$$ 2>/dev/null)"; rm -f /tmp/dokploy-resp.$$
  if [ "$code" != "200" ]; then
    log "  $name: FALLÓ el disparo (http=${code:-sin-respuesta}) $body"
    return 1
  fi
  log "  $name: deploy disparado (http=$code)"
}

rc=0
trigger backend  "${WEBHOOK_BACKEND:-}"  || rc=1
trigger frontend "${WEBHOOK_FRONTEND:-}" || rc=1

if [ "$rc" -ne 0 ]; then
  # No se guarda el SHA: así el próximo tick vuelve a intentarlo en vez de dar por
  # desplegado un commit que nunca se construyó.
  log "algún deploy falló; no se registra $REMOTE, se reintenta en el próximo ciclo"
  exit 1
fi

printf '%s\n' "$REMOTE" > "$STATE"
log "registrado $REMOTE como desplegado"

cat <<'EOF'
  NOTA: el disparo del build no acredita que el deploy haya terminado bien.
  Verificar en el panel de Dokploy (Deployments / Logs) y, si la migración lo exige,
  correr `npm run migrate:up:prod` dentro del contenedor del backend.
EOF
