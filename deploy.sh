#!/bin/bash
# Script de despliegue automático - SOMA
export GIT_SSH_COMMAND='ssh -i /root/.ssh/soma_deploy_key -o StrictHostKeyChecking=no'
cd /opt/soma

echo "== [SOMA] Syncing from dev =="
git fetch origin dev
git reset --hard origin/dev

echo "== [SOMA] Updating Frontend =="
cd frontend
npm install
npm run build
cd ..

echo "== [SOMA] Updating Backend =="
cd backend
npm install
npm run build
cd ..

echo "== [SOMA] Restarting PM2 =="
pm2 restart soma-frontend || pm2 start ecosystem.config.js --only soma-frontend
pm2 restart soma-backend || pm2 start ecosystem.config.js --only soma-backend

pm2 save
echo "== [SOMA] Deployment Finished =="
