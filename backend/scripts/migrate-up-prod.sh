#!/bin/sh
# Aplica las migraciones pendientes EN PRODUCCIÓN sin ts-node.
#
# El contenedor de prod no tiene ts-node, así que node-pg-migrate no puede cargar las
# migraciones .ts (ERR_UNKNOWN_FILE_EXTENSION) -- antes cada migración se aplicaba a mano
# por psql + un INSERT manual en pgmigrations. Este script las compila a JS
# (dist/migrations) con tsc y las corre con node-pg-migrate, que registra solo.
#
# DATABASE_URL se arma desde las vars DB_* que ya usa la app (la app NO usa DATABASE_URL).
# Nota: asume que DB_PASSWORD es seguro para una URL (sin @ : / etc.). Verificado
# end-to-end contra prod (no-op cuando no hay nada pendiente).
#
# Uso: dentro del contenedor del backend -> `npm run migrate:up:prod`
set -e
tsc -p tsconfig.migrations.json
export DATABASE_URL="postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT:-5432}/${DB_NAME}"
node-pg-migrate up -m dist/migrations
