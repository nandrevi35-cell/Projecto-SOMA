#!/usr/bin/env bash
# Banco de pruebas del OCR contra los comprobantes reales de producción
# (docs/ocr-banco-de-pruebas.md). Se corre en el VPS, desde una copia del repo con
# `npm ci` hecho en backend/:
#
#   scripts/ocr-benchmark.sh [--variant=nombre] [--limit=N] [--desde=AAAA-MM-DD]
#
# Solo lee: exporta de soma-postgres la lista de comprobantes (con lo que quedó
# registrado) y la cuenta receptora de cada grupo, copia las imágenes a una carpeta
# temporal privada, corre backend/scripts/ocr-benchmark.ts con prioridad baja y borra
# las copias al terminar. El resumen no trae nombres ni montos.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
RECEIPTS_DIR="${RECEIPTS_DIR:-/var/lib/soma/receipts}"
OUT_DIR="${OUT_DIR:-$HOME/ocr-benchmark/$(date +%Y%m%d-%H%M%S)}"
DESDE=""
PASS_ARGS=()
for arg in "$@"; do
    case "$arg" in
        --desde=*) DESDE="${arg#--desde=}" ;;
        *) PASS_ARGS+=("$arg") ;;
    esac
done
[[ -z "$DESDE" || "$DESDE" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || { echo "--desde debe ser AAAA-MM-DD" >&2; exit 2; }

WORK="$(mktemp -d)"
chmod 700 "$WORK"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/img" "$OUT_DIR"

PG_USER="$(sudo docker exec soma-postgres printenv POSTGRES_USER)"
psql_json() { sudo docker exec soma-postgres psql -U "$PG_USER" -d SOMAdb -At -c "$1"; }

WHERE="TRUE"
[[ -n "$DESDE" ]] && WHERE="i.received_at >= DATE '$DESDE'"

psql_json "SELECT COALESCE(json_agg(json_build_object(
    'id', i.id, 'img', replace(i.image_path, '/app/storage/receipts/', ''),
    'group', COALESCE(v.group_id, d.matched_group_id), 'reg', v.id IS NOT NULL,
    'dismissed', i.dismissed_reason, 'amount', v.amount, 'tx', v.transaction_id,
    'date', v.receipt_date, 'bank', v.bank_name) ORDER BY i.received_at), '[]')
  FROM whatsapp_receipt_intakes i
  LEFT JOIN shadow_voucher_decisions d ON d.intake_id = i.id
  LEFT JOIN vouchers v ON v.id = i.voucher_id
  WHERE $WHERE" > "$WORK/raw.json"
psql_json "SELECT COALESCE(json_object_agg(id, modules_config->'receipts'), '{}') FROM savings_groups" > "$WORK/groups.json"

python3 - "$WORK" "$RECEIPTS_DIR" <<'EOF'
import json, os, subprocess, sys
work, root = sys.argv[1], sys.argv[2]
rows = json.load(open(os.path.join(work, 'raw.json')))
kept = []
for row in rows:
    src = os.path.join(root, row['img'])
    dst = os.path.join(work, 'img', row['id'] + os.path.splitext(row['img'])[1])
    if subprocess.run(['sudo', 'cp', src, dst]).returncode == 0:
        row['file'] = dst
        kept.append(row)
json.dump(kept, open(os.path.join(work, 'manifest.json'), 'w'))
print(f'{len(kept)} de {len(rows)} imágenes copiadas', file=sys.stderr)
EOF
sudo chown -R "$(id -u):$(id -g)" "$WORK"

cd "$REPO/backend"
nice -n 19 npx ts-node -T scripts/ocr-benchmark.ts "$WORK/manifest.json" "$WORK/groups.json" "$OUT_DIR" "${PASS_ARGS[@]}"
# Los textos OCR sí traen nombres: se quedan solo en OUT_DIR (privado, fuera del repo).
chmod -R go-rwx "$OUT_DIR"
echo "Resultados en $OUT_DIR"
