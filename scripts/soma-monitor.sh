#!/usr/bin/env bash
# Monitor del servidor de SOMA. Se instala en /usr/local/sbin/soma-monitor y lo corre el
# cron de root cada 10 minutos. Ver docs/respaldo-y-restauracion.md → "Monitor".
#
# Complementa a OperationalMonitorService (backend), que vigila comprobantes y mensajes
# pero vive DENTRO del backend: si el backend, la base o el túnel se caen, ese monitor se
# cae con ellos. Este corre en el host, así que detecta justamente eso:
#   - backend sin estado `healthy`, frontend o soma-postgres detenidos;
#   - la web pública (https://bancasoma.online) sin responder: túnel, Cloudflare o red;
#   - WhatsApp (Evolution) desconectado;
#   - respaldo diario fallido o de más de 26 h; prueba de restauración fallida o de más
#     de 40 días;
#   - disco por encima del 85 %.
# También registra en el log los conteos de comprobantes y mensajes (el antiguo
# monitor-receipts-messages.sh); de alertar sobre ellos ya se encarga el backend.
#
# Avisa por WhatsApp al canal de administración (system_config.admin_channel) o, si no hay, a
# ADMIN_WHATSAPP_PHONE, llamando a Evolution directamente (no depende
# del backend). Repite el aviso cada 6 h mientras el problema siga y manda otro cuando se
# resuelve. Si el problema es el propio WhatsApp, no hay por dónde avisar: para eso está
# HEALTHCHECK_URL (opcional, en /etc/soma-monitor.env), un "dead man's switch" externo
# (p. ej. healthchecks.io) al que se le hace ping solo cuando todo está bien; si deja de
# recibir pings, ese servicio avisa por correo aunque el servidor entero esté apagado.

set -uo pipefail
umask 077

CONF=/etc/soma-monitor.env
STATE=/var/lib/soma-monitor
LOG=/var/log/soma-monitor.log
PUBLIC_URL=https://bancasoma.online/login
REPEAT_SECONDS=$((6 * 3600))
[ -f "$CONF" ] && { set -a; . "$CONF"; set +a; }
mkdir -p "$STATE"

now=$(date +%s)
log() { printf '%s %s\n' "$(date --iso-8601=seconds)" "$*" >> "$LOG"; }
cid() { docker ps -q -f "name=$1" | head -1; }
envof() { docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$1" 2>/dev/null | sed -n "s/^$2=//p" | head -1; }
age_hours() { echo $(( (now - $(date -d "$1" +%s 2>/dev/null || echo 0)) / 3600 )); }

PROBLEMS=()
problem() { PROBLEMS+=("$1"); }

# ---------------------------------------------------------------- servicios
# Durante un deploy (start-first) conviven el contenedor viejo `healthy` y el nuevo
# `starting`: basta con que uno esté sano, si no cada deploy dispararía un aviso.
BACKEND=$(docker ps -q -f 'name=^soma-backend' -f health=healthy | head -1)
if [ -z "$BACKEND" ]; then
  any=$(cid '^soma-backend')
  if [ -z "$any" ]; then problem "Backend detenido"
  else
    BACKEND=$any
    problem "Backend sin contenedor sano (estado '$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}sin-healthcheck{{end}}' "$any")')"
  fi
fi
[ -n "$(cid '^soma-frontend')" ] || problem "Frontend detenido"
PG=$(cid '^soma-postgres$')
if [ -z "$PG" ] || ! docker exec "$PG" pg_isready -q -U nixjosue -d SOMAdb; then problem "PostgreSQL de SOMA no responde"; fi

# curl ya escribe 000 cuando no conecta; con `|| echo 000` quedaba "000000".
# Un solo intento fallido no basta para avisar: el 2026-12-11 00:10 un curl falló en menos
# de 3 s (HTTP 000) y la web respondía bien antes y después. Se reintenta hasta 3 veces con
# 20 s de pausa, y cada fallo queda en el log con el código de salida de curl (6 = DNS,
# 7 = no conecta, 28 = tiempo agotado, 35 = TLS) y la IP usada, para saber qué pasó.
web_check() {
  local out rc
  out=$(curl -s -o /dev/null -m 20 -w '%{http_code} %{remote_ip}' "$PUBLIC_URL"); rc=$?
  code=${out%% *}; code=${code:-000}
  [ "$code" = 200 ] && return 0
  log "WEB intento $1: HTTP $code, curl $rc, IP ${out#* }"
  return 1
}
web_ok=0
for attempt in 1 2 3; do
  if web_check "$attempt"; then web_ok=1; break; fi
  [ "$attempt" -lt 3 ] && sleep 20
done
[ "$web_ok" = 1 ] || problem "La web pública no responde (HTTP $code en 3 intentos): túnel, Cloudflare o red"

# ---------------------------------------------------------------- WhatsApp
EVO=$(cid '^evolution-api$')
EVO_KEY=""; EVO_INSTANCE=SOMA; WA_OK=0
if [ -z "$EVO" ]; then problem "Evolution (WhatsApp) detenido"
else
  EVO_KEY=$(envof "$EVO" AUTHENTICATION_API_KEY)
  [ -n "$BACKEND" ] && EVO_INSTANCE=$(envof "$BACKEND" EVOLUTION_INSTANCE_NAME); EVO_INSTANCE=${EVO_INSTANCE:-SOMA}
  state=$(curl -s -m 15 -H "apikey: $EVO_KEY" "http://localhost:8080/instance/connectionState/$EVO_INSTANCE" | grep -o '"state":"[^"]*"' | cut -d'"' -f4)
  if [ "$state" = open ]; then WA_OK=1; else problem "WhatsApp desconectado (estado '${state:-sin respuesta}'): volver a escanear el QR"; fi
fi

# ---------------------------------------------------------------- respaldos
B=/var/lib/soma-backup/last_status.json
if [ ! -f "$B" ]; then problem "No hay registro del respaldo diario"
else
  t=$(grep -o '"time":"[^"]*"' "$B" | cut -d'"' -f4)
  grep -q '"ok":true' "$B" || problem "El último respaldo falló: $(grep -o '"error":"[^"]*"' "$B" | cut -d'"' -f4)"
  [ "$(age_hours "$t")" -le 26 ] || problem "El último respaldo tiene $(age_hours "$t") h"
  grep -q '"offsite":"ok"' "$B" || problem "El respaldo no llegó a Backblaze B2"
fi
R=/var/lib/soma-backup/last_restore_test.json
if [ -f "$R" ]; then
  t=$(grep -o '"time":"[^"]*"' "$R" | cut -d'"' -f4)
  grep -q '"ok":true' "$R" || problem "La prueba de restauración falló: $(grep -o '"error":"[^"]*"' "$R" | cut -d'"' -f4)"
  [ "$(age_hours "$t")" -le $((40 * 24)) ] || problem "La prueba de restauración no corre desde hace $(( $(age_hours "$t") / 24 )) días"
fi

# ---------------------------------------------------------------- disco
disk=$(df --output=pcent / | tail -1 | tr -dc 0-9)
[ "${disk:-0}" -le 85 ] || problem "Disco al ${disk} %"

# ---------------------------------------------------------------- conteos (solo registro)
if [ -n "$PG" ]; then
  counts=$(docker exec "$PG" psql -U nixjosue -d SOMAdb -XqAt -c "SELECT json_build_object(
    'comprobantes_sin_procesar', (SELECT count(*) FROM whatsapp_receipt_intakes WHERE processed_at IS NULL AND voucher_id IS NULL AND dismissed_at IS NULL AND received_at < now()-interval '10 minutes'),
    'confirmaciones_sin_generar', (SELECT count(*) FROM receipt_notification_outbox WHERE completed_at IS NULL AND created_at < now()-interval '10 minutes'),
    'mensajes_atascados', (SELECT count(*) FROM notification_deliveries WHERE state IN ('queued','processing','retry') AND next_attempt_at < now()-interval '1 hour'),
    'mensajes_requieren_revision', (SELECT count(*) FROM notification_deliveries WHERE state='review'),
    'programacion_fallida', (SELECT count(*) FROM notification_automation_runs WHERE run_day=(now() AT TIME ZONE 'America/Guayaquil')::date AND state IN ('failed','simulated')))" 2>&1) \
    && log "CONTEOS $counts" || log "ERROR al consultar conteos: $counts"
fi

# ---------------------------------------------------------------- mensajes que no llegaron
# WhatsApp a veces muestra un mensaje en el celular de SOMA pero no se lo entrega al
# dispositivo vinculado (Evolution): n8n nunca lo ve y nadie responde (2026-12-14: dos
# «Mi cédula es…»). La única huella es que, al abrir ese chat en el celular, Evolution recibe
# el «leído» de un mensaje que no tiene y escribe «Original message not found for update».
# Se avisa una vez por mensaje (docs/verificacion-de-whatsapp.md).
lost_message_keys() { # stdin: log de Evolution → líneas "id chat" de mensajes entrantes perdidos
  sed 's/\x1b\[[0-9;]*m//g' | grep -o 'Original message not found for update\. Skipping\. Key: {[^}]*}' \
    | grep '"fromMe":false' | grep -v -e '@g\.us' -e '@broadcast' -e '@newsletter' \
    | while IFS= read -r line; do
        id=$(printf '%s' "$line" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p')
        jid=$(printf '%s' "$line" | sed -n 's/.*"remoteJid":"\([^"]*\)".*/\1/p')
        [ -n "$id" ] && printf '%s %s\n' "$id" "${jid:-desconocido}"
      done | sort -u
}
LOST_SEEN="$STATE/lost_messages_seen"
LOST=()
if [ -n "$EVO" ]; then
  while IFS= read -r entry; do
    [ -n "$entry" ] || continue
    grep -qxF "${entry%% *}" "$LOST_SEEN" 2>/dev/null || LOST+=("$entry")
  done < <(docker logs --since 11m "$EVO" 2>&1 | lost_message_keys)
fi
[ ${#LOST[@]} -gt 0 ] && log "MENSAJES QUE NO LLEGARON: $(printf '%s; ' "${LOST[@]}")"

# ---------------------------------------------------------------- avisar
# DRY_RUN=1 soma-monitor: muestra lo que detectó, sin enviar nada ni tocar el estado.
if [ -n "${DRY_RUN:-}" ]; then
  echo "WhatsApp listo para avisar: $([ "$WA_OK" = 1 ] && echo sí || echo no)"
  if [ ${#PROBLEMS[@]} -eq 0 ]; then echo "OK, sin problemas"; else printf 'PROBLEMA: %s\n' "${PROBLEMS[@]}"; fi
  [ ${#LOST[@]} -gt 0 ] && printf 'MENSAJE QUE NO LLEGÓ: %s\n' "${LOST[@]}"
  exit 0
fi

admin_channel() { # chat del canal de administración (docs/canal-de-administracion.md), o vacío
  [ -n "$PG" ] || return 0
  docker exec "$PG" psql -U nixjosue -d SOMAdb -XqAt -c \
    "SELECT value->>'jid' FROM system_config WHERE key='admin_channel'" 2>/dev/null | grep -E '^[0-9]+(-[0-9]+)?@g\.us$' | head -1
}

send() { # texto
  # Al canal de administración si está vinculado; si no (o con ADMIN_WHATSAPP_PHONE forzado
  # en el entorno del cron), al privado del administrador.
  local phone=""
  [ -z "${ADMIN_WHATSAPP_PHONE:-}" ] && phone=$(admin_channel)
  if [ -z "$phone" ]; then
    phone=$( [ -n "$BACKEND" ] && envof "$BACKEND" ADMIN_WHATSAPP_PHONE )
    phone=${ADMIN_WHATSAPP_PHONE:-$phone}; phone=$(printf '%s' "$phone" | tr -dc 0-9)
    # Celular de Ecuador: 09 + 8 dígitos (10 en total). El patrón pedía 11 y nunca ponía el 593,
    # así que Evolution rechazaba todos los avisos (HTTP 400) desde el 2026-11-09.
    case "$phone" in 09????????) phone="593${phone#0}" ;; esac
  fi
  if [ "$WA_OK" != 1 ] || [ -z "$phone" ] || [ -z "$EVO_KEY" ]; then log "SIN CANAL para avisar: $1"; return 1; fi
  local body; body=$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | awk 'BEGIN{ORS="\\n"} {print}')
  curl -s -o /dev/null -m 25 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -H "apikey: $EVO_KEY" \
    -d "{\"number\":\"$phone\",\"text\":\"$body\"}" "http://localhost:8080/message/sendText/$EVO_INSTANCE" | grep -q '^20'
}

# TEST_ALERT=1 soma-monitor: manda un WhatsApp de prueba y sale, sin tocar el estado.
if [ -n "${TEST_ALERT:-}" ]; then
  send "*SOMA · Servidor*
Prueba: los avisos del monitor llegan." && log "AVISO enviado: prueba" && exit 0
  log "AVISO no enviado: prueba"; exit 1
fi

if [ ${#LOST[@]} -gt 0 ]; then
  n=${#LOST[@]}; chats=$(printf '%s\n' "${LOST[@]}" | cut -d' ' -f2- | sort -u | paste -sd, - | sed 's/,/, /g')
  if send "*SOMA · Mensaje que no llegó al servidor*
WhatsApp mostró en el celular de SOMA $n mensaje$([ "$n" -gt 1 ] && echo s) que el servidor nunca recibió, así que SOMA no $([ "$n" -gt 1 ] && echo los || echo lo) respondió (chat: $chats).
Revisa los chats que abriste hace poco en el celular de SOMA:
- si es «Mi cédula es…», verifica a la persona en *Usuarios* → «Verificar WhatsApp»;
- si es un comprobante, regístralo en *Revisar Pagos*."; then
    printf '%s\n' "${LOST[@]}" | cut -d' ' -f1 >> "$LOST_SEEN"
    tail -n 500 "$LOST_SEEN" > "$LOST_SEEN.tmp" && mv "$LOST_SEEN.tmp" "$LOST_SEEN"
    log "AVISO enviado: $n mensaje(s) que no llegaron"
  else log "AVISO no enviado: mensajes que no llegaron"; fi
fi

KEYFILE="$STATE/last_problems"; SENTFILE="$STATE/last_sent"
current=$(printf '%s\n' "${PROBLEMS[@]+"${PROBLEMS[@]}"}" | sort)
previous=$(cat "$KEYFILE" 2>/dev/null || true)
last_sent=$(cat "$SENTFILE" 2>/dev/null || echo 0)

if [ ${#PROBLEMS[@]} -eq 0 ]; then
  log "OK"
  [ -n "${HEALTHCHECK_URL:-}" ] && curl -fsS -m 10 -o /dev/null "$HEALTHCHECK_URL" || true
  if [ -n "$previous" ]; then
    send "*SOMA · Servidor*
Todo volvió a la normalidad." && log "AVISO enviado: normalizado"
    : > "$KEYFILE"
  fi
  exit 0
fi

log "PROBLEMAS: $(printf '%s; ' "${PROBLEMS[@]}")"
if [ "$current" != "$previous" ] || [ $((now - last_sent)) -ge "$REPEAT_SECONDS" ]; then
  text="*SOMA · Servidor*
$(printf -- '- %s\n' "${PROBLEMS[@]}")"
  # Solo se recuerda el conjunto de problemas si el aviso salió: si falló, se reintenta
  # en la próxima pasada en vez de esperar 6 h.
  if send "$text"; then echo "$now" > "$SENTFILE"; printf '%s' "$current" > "$KEYFILE"; log "AVISO enviado"
  else log "AVISO no enviado"; fi
fi
exit 1
