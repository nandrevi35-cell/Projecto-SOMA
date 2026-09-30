# 🚀 Guía de Trabajo - Proyecto SOMA

Guía operativa del proyecto. Las credenciales reales (passwords, tokens, claves) **no están aquí** — viven en `SECRETS_VAULT.md` (local, gitignored, nunca se sube al repo).

---

## 🔐 1. Infraestructura (VPS + Dokploy)

El proyecto corre en un VPS administrado con **Dokploy** (PaaS self-hosted sobre Docker Swarm). No hay PM2 ni scripts de deploy manual — Dokploy reconstruye y reinicia los servicios automáticamente al hacer push a `dev`.

- **Panel Dokploy:** https://dokploy.bancasoma.site
- **App SOMA (frontend):** https://bancasoma.site
- **n8n (automatización WhatsApp):** https://n8n.bancasoma.site
- **Evolution Manager (vincular WhatsApp):** https://evolution.bancasoma.site/manager/

Acceso a cada uno: ver `SECRETS_VAULT.md`.

### Acceso Admin de la App
- Ir a `/login`, hacer **5 clics** sobre el logo de SOMA para revelar el formulario de admin.
- Usuario: `AdministracionSOMA` | Password: ver `SECRETS_VAULT.md`.

### Servicios desplegados en Dokploy
| Servicio | Tipo | Notas |
| --- | --- | --- |
| soma-backend | Application (GitHub, rama `dev`, `/backend`) | NestJS, auto-deploy en push |
| soma-frontend | Application (GitHub, rama `dev`, `/frontend`) | Next.js, auto-deploy en push |
| soma-postgres | Database nativa | DB `SOMAdb` |
| evolution-postgres | Database nativa | DB de Evolution API (WhatsApp) |
| n8n-postgres | Database nativa | DB interna de n8n |
| evolution-redis | Database nativa | Caché de Evolution API |
| evolution-api | Application (imagen Docker) | API de WhatsApp |
| n8n | Application (imagen Docker) | Automatización (verificación WhatsApp) |

---

## 🛠️ 2. Despliegue

No hay webhook custom ni `deploy.sh` — Dokploy tiene su propia integración con GitHub (vía GitHub App) que dispara el build automáticamente.

```bash
git add .
git commit -m "..."
git push origin dev
```

Eso es todo. Para ver el progreso del build o los logs en vivo, usar el panel de Dokploy (sección del servicio → Deployments / Logs).

**Versión de Node:** ambos servicios corren en **Node 20**, fijado por `nixpacks.toml` en cada carpeta (`backend/nixpacks.toml` y `frontend/nixpacks.toml`, ambos con `nixPkgs = ["nodejs_20"]`). Sin ese archivo, Nixpacks pone Node 18 por defecto — y `sharp` (backend, OCR de recibos) requiere Node ≥20.9, así que en Node 18 el backend no arranca (crash-loop con *"Could not load the sharp module"*). Al subir una dependencia que pida más Node, revisa que el `nixpacks.toml` lo cubra, y verifica las deps nativas (`sharp`/`bcrypt`/`pg`) en un contenedor Node-20 linux real **antes** de desplegar (los tests locales usan los binarios de tu máquina y no atrapan un desajuste de plataforma).

**CI:** `.github/workflows/ci.yml` corre build+test de backend y de frontend en cada push/PR a `dev`/`main`. Como Dokploy despliega directo de `dev`, mantener el check en verde es el gate de código antes de producción.

**Healthcheck de deploy (backend):** el servicio `soma-backend` tiene configurado en Dokploy (Swarm Settings, guardado vía API) un **health check** que corre `node -e "...GET http://127.0.0.1:3001/health..."` (el contenedor no trae `curl`/`wget`, solo `node`) — Interval 30s, Timeout 10s, StartPeriod 45s, Retries 3 — y un **update config `Order: start-first` + `FailureAction: rollback`**. Efecto: en cada deploy, Swarm levanta el task nuevo y **no quita el viejo hasta que el nuevo pase `/health`**; si el build queda roto, el backend sano sigue corriendo y Dokploy hace rollback — un deploy malo ya **no** puede dejar sin servicio a los socios. El endpoint `GET /health` (backend, `@Public`) hace un `SELECT 1` real contra Postgres, así distingue "proceso vivo" de "realmente listo". Si algún día se cambia el puerto del backend (hoy `PORT=3001`) hay que actualizar el comando del health check. Verificar el estado: `docker inspect --format '{{.State.Health.Status}}' <contenedor-backend>` debe decir `healthy`.

---

## 🗄️ 3. Base de Datos

Las migraciones de esquema viven en `backend/migrations/` (usando `node-pg-migrate`, no se recrean tablas en cada arranque del backend).

```bash
cd backend
npm run migrate:create -- nombre-de-la-migracion   # crear una migración nueva
npm run migrate:up      # aplicar pendientes en LOCAL (necesita ts-node)
npm run migrate:down    # revertir la última
```

**Aplicar migraciones en PRODUCCIÓN:** las migraciones NO se corren solas en el deploy. Tras desplegar el código nuevo, entra al contenedor del backend (panel Dokploy → soma-backend → Terminal, o `docker exec`) y corre:
```bash
npm run migrate:up:prod
```
Compila las migraciones `.ts` a JS al vuelo (el contenedor no tiene ts-node) y las aplica con node-pg-migrate, que registra en `pgmigrations` solo. Arma `DATABASE_URL` desde las vars `DB_*`. Es idempotente: si no hay nada pendiente dice *"No migrations to run!"*. Ya **no** hace falta el viejo workaround de aplicar el SQL a mano por `psql` + `INSERT` manual en `pgmigrations` (la tabla quedó reconciliada: las 28 migraciones están registradas).

**Ciclo anual (commit `83a6274`):** la migración `1787400000000_group-cycle-year.ts` añade `savings_groups.cycle_year`; cada grupo va de enero a diciembre de ese mismo año. No modifica cargos, comprobantes ni pagos. Antes de aplicarla en producción, comprueba que exista un respaldo reciente y revisa los grupos históricos: toma el año del nombre, o el único año de sus aportes, o el año de creación si no hay aportes. Si un grupo sin año en el nombre tiene aportes de varios años, la migración se detiene para evitar asignarle un ciclo incorrecto. Tras `npm run migrate:up:prod`, verifica `cycle_year` en los grupos y la nueva entrada en `pgmigrations`; no des por completado el despliegue solo porque el push haya terminado.

Para conectarte directamente a `SOMAdb` en producción, usa la terminal del contenedor desde el panel de Dokploy (sección de la base de datos → Terminal), o por SSH:

```bash
docker exec -it <nombre-contenedor-soma-postgres> psql -U nixjosue -d SOMAdb
```

### Respaldo de base de datos (automatizado)
Hay un **backup diario automático** en el VPS: cron `0 3 * * *` → `/root/backups/soma_backup.sh`, que hace `pg_dump` de `SOMAdb` comprimido a `/root/backups/SOMAdb_<fecha>.sql.gz` y conserva los últimos **14 días** (log en `/root/backups/backup.log`). Para un respaldo manual puntual:
```bash
docker exec <contenedor-soma-postgres> pg_dump -U nixjosue SOMAdb > SOMA_$(date +%F).sql
```

### Monitor de notificaciones
Cron `*/30 * * * *` → `/root/backups/soma_monitor.sh`: detecta notificaciones atascadas (`notification_logs` en `queued` >1h, o `failed` en 24h — el modo de falla de la cola en memoria tras un redeploy) y las registra en `/root/backups/monitor.log`. Es solo-log; se puede ampliar a alerta por WhatsApp si se quiere.

---

## 🤖 4. WhatsApp (Evolution API + n8n)

La verificación de cédula por WhatsApp funciona así:
1. El usuario escribe `"Mi cédula es: XXXXXXXXXX"` al número vinculado en Evolution API.
2. Evolution reenvía el mensaje al webhook de n8n (`/webhook/SOMA`).
3. El workflow **"Verificación Humanizada SOMA (Fixed)"** en n8n extrae la cédula, consulta `SOMAdb`, genera una respuesta humanizada (vía el backend), espera un delay aleatorio, y responde por WhatsApp.

Si el número de WhatsApp se desvincula (cambio de servidor, expiración de sesión, etc.):
1. Entrar a https://evolution.bancasoma.site/manager/ con la API key (ver vault).
2. Seleccionar la instancia **SOMA** → Conectar → escanear el QR con el número correspondiente.
3. Verificar que el webhook de la instancia siga apuntando al workflow de n8n (`/webhook/SOMA`) y que el workflow esté **activo**.

El workflow completo se puede exportar/respaldar desde la UI de n8n (menú de tres puntos del workflow → Download) o por CLI:
```bash
docker exec <contenedor-n8n> n8n export:workflow --id=<id> --output=/tmp/backup.json
```

---
**Última actualización:** 2026-09-27 — documentado el ciclo enero–diciembre por grupo y la migración `cycle_year`. Antes (2026-08-03): healthcheck de deploy con gating `start-first`+`rollback` sobre `/health`, endurecimiento del pipeline de recibos y `npm run migrate:up:prod`.


## Aplicación móvil (2026-09-30)

`mobile/` contiene la aplicación React Native/Expo para Android. Consulta grupos, aportes, préstamos y obligaciones con los mismos cálculos de la web. El acceso usa `/api/mobile`, token cifrado en el dispositivo y la sesión única del backend. Administración puede consultar grupos y socios; no se incorporaron operaciones de cobro en esta primera entrega.

La descarga oficial se publica en `/descargar`. Los APK y `android.json` se guardan en el volumen persistente `RECEIPTS_STORAGE_PATH/mobile-releases`; la clave de firma nunca va al servidor ni a Git. Esta implementación no requiere migraciones ni cambios en registros financieros. Instrucciones de desarrollo, firma y publicación: [mobile/README.md](mobile/README.md).
