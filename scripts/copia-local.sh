#!/usr/bin/env bash
# Copia local de SOMA para trabajar la app en el emulador sin tocar producción (docs/copia-local.md).
# Postgres 15 portátil en ~/.local/opt/soma-local (puerto 5433, solo 127.0.0.1), base `soma_local`.
#   scripts/copia-local.sh db       arranca Postgres
#   scripts/copia-local.sh reset    borra la base, aplica todas las migraciones y carga los datos de prueba
#   scripts/copia-local.sh real     borra la base y carga una copia de PRODUCCIÓN tal cual (solo lectura allá;
#                                   idéntica: mismas cuentas y contraseñas; nada se envía)
#   scripts/copia-local.sh codigo   muestra el último código de WhatsApp (vincular, recuperar): en la copia no se envía
#   scripts/copia-local.sh stop     detiene Postgres
# El backend, la web y Metro se arrancan aparte (ver el documento).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOME_DIR="$HOME/.local/opt/soma-local"
BIN="$HOME_DIR/node_modules/@embedded-postgres/linux-x64/native/bin"
DATA="$HOME_DIR/data"
export DB_HOST=127.0.0.1 DB_PORT=5433 DB_USER=soma DB_PASSWORD=local DB_NAME=soma_local

[ -x "$BIN/postgres" ] || { echo "Falta Postgres portátil en $HOME_DIR (ver docs/copia-local.md)"; exit 1; }

sql() { (cd "$ROOT/backend" && node -e "
const {Client}=require('pg');(async()=>{const c=new Client({host:'127.0.0.1',port:5433,user:'soma',database:'postgres'});await c.connect();for(const q of process.argv.slice(1))await c.query(q);await c.end()})().catch(e=>{console.error(e.message);process.exit(1)})" "$@"); }

start_db() {
  [ -d "$DATA" ] || "$BIN/initdb" -D "$DATA" -U soma --auth=trust -E UTF8 --locale=C >/dev/null
  "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1 || "$BIN/pg_ctl" -D "$DATA" -l "$HOME_DIR/postgres.log" -w \
    -o "-p 5433 -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c TimeZone=UTC" start >/dev/null
  echo "Postgres local en 127.0.0.1:5433"
}

case "${1:-}" in
  db) start_db ;;
  stop) "$BIN/pg_ctl" -D "$DATA" stop -m fast ;;
  codigo)
    (cd "$ROOT/backend" && node -e "
const {Client}=require('pg');(async()=>{const c=new Client({host:'127.0.0.1',port:5433,user:'soma',database:'soma_local'});await c.connect();
const r=await c.query(\"SELECT substring(message from '[0-9]{6}') AS codigo, to_char(created_at AT TIME ZONE 'America/Guayaquil','HH24:MI') AS hora FROM notification_deliveries WHERE message ~ '[0-9]{6}' ORDER BY created_at DESC LIMIT 1\");
console.log(r.rows[0] ? 'Código: '+r.rows[0].codigo+'  (pedido a las '+r.rows[0].hora+')' : 'Todavía no se pidió ningún código');await c.end()})()")
    ;;
  reset)
    start_db
    sql "DROP DATABASE IF EXISTS soma_local WITH (FORCE)" "CREATE DATABASE soma_local"
    (cd "$ROOT/backend" && npm run --silent migrate:up:prod >/dev/null && echo "Migraciones aplicadas")
    HASH=$(cd "$ROOT/backend" && node -e "console.log(require('bcrypt').hashSync('prueba2026',10))")
    (cd "$ROOT/backend" && DEMO_PASSWORD_HASH="$HASH" npx ts-node -T scripts/seed-local-app.ts)
    ;;
  real)
    start_db
    DUMP="$HOME_DIR/prod.sql"; trap 'rm -f "$DUMP"' EXIT
    (umask 077; ssh -o BatchMode=yes root@45.81.4.48 \
      "docker exec soma-postgres pg_dump -U nixjosue -d SOMAdb --no-owner --no-acl --inserts --rows-per-insert=500" > "$DUMP")
    (cd "$ROOT/backend" && node scripts/load-prod-copy.cjs "$DUMP")
    ;;
  *) sed -n 2,10p "$0"; exit 1 ;;
esac
if [ "${1:-}" = reset ] || [ "${1:-}" = real ]; then
  echo "La base se recreó: reinicia copia-backend (se cae al perder su conexión) y vuelve a entrar en la app."
fi
