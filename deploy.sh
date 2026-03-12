#!/bin/bash
# Script de despliegue automático - SOMA
set -euo pipefail

export GIT_SSH_COMMAND='ssh -i /root/.ssh/soma_deploy_key -o StrictHostKeyChecking=no'
cd /opt/soma

log() { echo "== [SOMA] $1 =="; }

install_and_build() {
  local dir="$1"
  log "Installing deps ($dir)"
  cd "/opt/soma/$dir"

  # IMPORTANTE: para compilar necesitamos devDependencies (typescript, @nestjs/cli, etc).
  # En algunos VPS npm puede estar en modo production y omitirlas: forzamos include dev.
  if [ -f package-lock.json ]; then
    npm ci --include=dev
  else
    npm install --include=dev
  fi

  log "Building ($dir)"
  npm run build
  cd /opt/soma
}

log "Syncing from dev"
git fetch origin dev
git reset --hard origin/dev

install_and_build "frontend"

install_and_build "backend"

log "Restarting PM2"
pm2 restart soma-frontend || pm2 start ecosystem.config.js --only soma-frontend
pm2 restart soma-backend || pm2 start ecosystem.config.js --only soma-backend

pm2 save
log "Deployment Finished"
