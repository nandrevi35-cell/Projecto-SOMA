#!/usr/bin/env bash
# Copia local de SOMA para trabajar la app en el emulador sin tocar producción (docs/copia-local.md).
# Postgres 15 portátil en ~/.local/opt/soma-local (puerto 5433, solo 127.0.0.1), base `soma_local`.
#   scripts/copia-local.sh db       arranca Postgres
#   scripts/copia-local.sh reset    borra la base, aplica todas las migraciones y carga los datos de prueba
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
  reset)
    start_db
    sql "DROP DATABASE IF EXISTS soma_local WITH (FORCE)" "CREATE DATABASE soma_local"
    (cd "$ROOT/backend" && npm run --silent migrate:up:prod >/dev/null && echo "Migraciones aplicadas")
    HASH=$(cd "$ROOT/backend" && node -e "console.log(require('bcrypt').hashSync('prueba2026',10))")
    (cd "$ROOT/backend" && DEMO_PASSWORD_HASH="$HASH" npx ts-node -T scripts/seed-local-app.ts)
    ;;
  *) sed -n 2,7p "$0"; exit 1 ;;
esac
