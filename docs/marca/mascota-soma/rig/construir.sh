#!/bin/sh
# Regenera soma-poses.js desde la lámina: recorte y medidas → paleta → calco → ensamblado.
# Necesita Python con pillow y numpy (PY=..., por defecto python3) y Node con @neplex/vectorizer.
set -e
cd "$(dirname "$0")"
PY="${PY:-python3}"
"$PY" -I preparar_poses.py
"$PY" -I aplanar.py
node calcar.mjs
"$PY" -I ensamblar.py
