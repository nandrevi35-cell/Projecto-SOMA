#!/bin/bash

# ==========================================
# Sincronización EXACTA (Mirror)
# ==========================================

SERVER="nixjo@192.168.0.178"
REMOTE_DIR="/opt/soma/"
LOCAL_DIR="$HOME/Escritorio/Project SOMA/"

echo "🔄 Sincronizando (Espejo Local -> Servidor)..."

rsync -avz --delete \
  --exclude 'node_modules' \
  --exclude '.git' \
  --exclude '.next' \
  --exclude 'dist' \
  --exclude 'ServicioDB/n8n_data' \
  --exclude 'sync-to-server.sh' \
  "$LOCAL_DIR" "$SERVER:$REMOTE_DIR"

echo "✅ Listo. Servidor actualizado."
