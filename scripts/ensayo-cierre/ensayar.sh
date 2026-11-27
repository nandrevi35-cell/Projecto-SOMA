#!/usr/bin/env bash
# Ensayo del cierre anual contra una copia ANONIMIZADA de producción, en el servidor y aislada.
# Uso (en el servidor, desde la raíz del repo o copiando esta carpeta y staging-refresh.sh):
#   sudo ENSAYO_FECHA=2026-12-15T15:00:00Z ENSAYO_ANIO=2026 bash scripts/ensayo-cierre/ensayar.sh
#
# - Producción solo se lee (pg_dump dentro de staging-refresh.sh).
# - La copia vive en un Postgres desechable en una red de Docker INTERNA (sin salida a internet):
#   ni el backend del ensayo puede llegar a Evolution, así que no sale ningún WhatsApp.
# - Usa la misma imagen del backend que está en producción, con el reloj fijado en ENSAYO_FECHA.
# - Hace las llamadas de la pantalla del cierre: reparto, borrador, agasajo, vista previa del
#   mensaje, aprobar, comprobante, entregas, revertir y volver a entregar; al final, el libro.
# - Al terminar (bien o mal) borra el contenedor, la red y los archivos.
set -Eeuo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REFRESH="$HERE/../staging-refresh.sh"
WORK=$(mktemp -d /tmp/soma-ensayo.XXXXXX)
cleanup() { docker rm -fv soma-ensayo-postgres >/dev/null 2>&1 || true; docker network rm soma-ensayo >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
cp "$HERE"/fakedate.cjs "$HERE"/run.cjs "$HERE"/entry.sh "$WORK"/
sed -i "s/2026-12-15T15:00:00Z/${ENSAYO_FECHA:-2026-12-15T15:00:00Z}/" "$WORK/fakedate.cjs"
sed -i "s/=== 2026)/=== ${ENSAYO_ANIO:-2026})/; s/const year = 2026,/const year = ${ENSAYO_ANIO:-2026},/" "$WORK/run.cjs"
chmod 755 "$WORK"; chmod 644 "$WORK"/*
PW=$(openssl rand -hex 16)
docker network create --internal soma-ensayo >/dev/null
docker run -d --name soma-ensayo-postgres --network soma-ensayo -e POSTGRES_USER=nixjosue -e POSTGRES_PASSWORD="$PW" -e POSTGRES_DB=postgres postgres:15 >/dev/null
for _ in $(seq 1 30); do docker exec soma-ensayo-postgres pg_isready -U nixjosue -q && break; sleep 1; done
STAGING_DB_CONTAINER=soma-ensayo-postgres bash "$REFRESH"
IMAGE=$(docker inspect --format '{{.Config.Image}}' "$(docker ps -qf name=soma-backend | head -1)")
docker run --rm --name soma-ensayo-backend --network soma-ensayo -v "$WORK":/ensayo:ro \
  -e DB_HOST=soma-ensayo-postgres -e DB_PORT=5432 -e DB_USER=nixjosue -e DB_PASSWORD="$PW" -e DB_NAME=SOMAdb \
  -e EVOLUTION_API_URL=http://127.0.0.1:9 -e EVOLUTION_API_KEY=ensayo -e ADMIN_WHATSAPP_PHONE= -e NODE_ENV=production \
  --entrypoint /bin/bash "$IMAGE" -lc "bash /ensayo/entry.sh"
