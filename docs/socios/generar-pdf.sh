#!/bin/sh
# Genera los PDF para socios (ficha, reglamento y los dos juntos) con Chrome sin interfaz.
# La cuenta del grupo NO se guarda en Git (el repositorio es público): se pasa al generar.
#   SOMA_TITULAR="Nombre del titular" SOMA_CUENTA="0000000000" sh docs/socios/generar-pdf.sh
# Los PDF quedan en docs/socios/ y están en .gitignore.
set -eu
: "${SOMA_TITULAR:?Falta SOMA_TITULAR}"
: "${SOMA_CUENTA:?Falta SOMA_CUENTA}"
cd "$(dirname "$0")"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
sed "s|{{TITULAR}}|$SOMA_TITULAR|; s|{{CUENTA}}|$SOMA_CUENTA|" ficha-ciclo-2027.html > ficha-ciclo-2027.local.html
for f in ficha-ciclo-2027.local reglamento-ciclo-2027; do
  out=$(echo "$f" | sed 's/\.local$//')
  google-chrome-stable --headless=new --disable-gpu --no-pdf-header-footer --virtual-time-budget=8000 \
    --run-all-compositor-stages-before-draw --user-data-dir="$TMP/chrome" \
    --print-to-pdf="$PWD/$out.pdf" "file://$PWD/$f.html" 2>/dev/null
done
rm -f ficha-ciclo-2027.local.html
pdfunite ficha-ciclo-2027.pdf reglamento-ciclo-2027.pdf "SOMA - Ficha y reglamento del ciclo 2027.pdf"
echo "Listo: $(pwd)/SOMA - Ficha y reglamento del ciclo 2027.pdf"
