set -e
cd /app
export ENSAYO_PASS=$(node -e "console.log(require('crypto').randomBytes(12).toString('hex'))")
export ADMIN_USERNAME=ensayo
export ADMIN_PASSWORD_HASH=$(node -e "console.log(require('bcrypt').hashSync(process.env.ENSAYO_PASS,10))")
export JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
export PORT=3000
node -r /ensayo/fakedate.cjs dist/main > /tmp/app.log 2>&1 &
for i in $(seq 1 90); do node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && break; sleep 1; done
node /ensayo/run.cjs
echo '--- errores del backend durante el ensayo ---'
grep -iE "error|exception" /tmp/app.log | grep -viE "evolution|ECONNREFUSED|fetch failed|ENOTFOUND|whatsapp|notification|delivery|recover" | tail -25 || true
