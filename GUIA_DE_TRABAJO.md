# 🚀 Guía de Trabajo - Proyecto SOMA

Guía operativa del proyecto. Las credenciales reales (passwords, tokens, claves) **no están aquí** — viven en `Vital/SECRETS_VAULT.md`. La carpeta `Vital/` (raíz del repo, ignorada por git) reúne todo lo que no se puede perder: el vault, la clave de firma de Android (`Vital/android-firma/`) y una copia de la llave SSH del servidor (`Vital/ssh/`). **El usuario la respalda a mano**; nunca se sube al repo. **El repositorio de GitHub es público**: ningún secreto, dato real de socios ni cuenta bancaria puede llegar a un commit.

¿PC nueva o reinstalada? Sigue [docs/nueva-computadora.md](docs/nueva-computadora.md): qué copiar de `Vital/`, qué instalar y cómo levantar SOMA en local.

---

## 🔐 1. Infraestructura (VPS Contabo + Dokploy)

Desde el **2026-11-09** SOMA corre en un **VPS de Contabo** (Cloud VPS 4, instancia `vmi3741457`, región EU): Ubuntu 24.04.5 LTS, 4 vCPU, 7,9 GiB RAM + 4 GiB de swap, 96 GB de disco, hostname `soma-server`, zona horaria `America/Guayaquil`. **IP pública fija `45.81.4.48`.** Se migró desde el servidor de casa (portátil en la red local, producción del 2026-10-13 al 2026-11-09) con una copia binaria de todos los volúmenes: mismas credenciales, mismas imágenes (mismo ID) y mismas versiones de Docker 29.9.0, Dokploy v0.30.8, Traefik v3.6.25, n8n 2.43.4 y Evolution 2.3.7 (Evolution pasó a 2.3.8 el 2026-12-07, ver sección 1 → Servicios). El servidor de casa quedó **detenido pero intacto** (ver "Servidor de casa" abajo). La historia de la mudanza anterior está en [docs/migracion-servidor-local.md](docs/migracion-servidor-local.md).

Dokploy (PaaS self-hosted sobre Docker Swarm) compila y ejecuta backend y frontend; **el resto de la infraestructura no está en Dokploy**: va en un `docker-compose` aparte (ver tabla).

### Cómo llegar al servidor

- **SSH:** `ssh nixjo@45.81.4.48` (o `root@45.81.4.48`). **Solo por llave**: la contraseña está desactivada en SSH (`/etc/ssh/sshd_config.d/10-soma.conf`, root solo con llave) y fail2ban está activo. La llave autorizada es `~/.ssh/id_ed25519` de la PC de desarrollo (copia en `Vital/ssh/`, también cargada como *Secret* en el panel de Contabo). Para autorizar otra máquina, hacerlo desde una que ya tenga acceso, o por la consola VNC del panel de Contabo. `nixjo` tiene **sudo sin contraseña** y no está en el grupo `docker`, así que los comandos de Docker van con `sudo`.
- **Panel del proveedor:** https://my.contabo.com → VPS → `vmi3741457` (reinicio, consola VNC, reinstalación, *Secrets*).

### Direcciones

| Qué | Dirección | Alcance |
| --- | --- | --- |
| **App SOMA (pública)** | https://bancasoma.online | Internet, por Cloudflare Tunnel |
| Panel Dokploy | `http://localhost:3000` | Solo por túnel SSH |
| n8n | `http://localhost:5678` | Solo por túnel SSH |
| Evolution Manager (vincular WhatsApp) | `http://localhost:8080/manager/` | Solo por túnel SSH |

Túnel SSH para abrir los tres paneles desde la PC de desarrollo:

```bash
ssh -L 3000:localhost:3000 -L 5678:localhost:5678 -L 8080:localhost:8080 nixjo@45.81.4.48
```

Credenciales de cada uno: `Vital/SECRETS_VAULT.md`. **No publicar** Dokploy, n8n ni Evolution en el túnel de Cloudflare ni abrir sus puertos.

- **Firewall:** desde internet solo responde el puerto 22. `ufw` filtra lo que escucha el host, pero Docker publica puertos saltándose `ufw`; por eso el servicio `soma-docker-firewall` (`/usr/local/sbin/soma-docker-firewall`, se aplica cada vez que arranca Docker) pone en la cadena `DOCKER-USER`, **para IPv4 e IPv6**, una regla que descarta todo lo que entra por `eth0` salvo respuestas. Si se añade un servicio que deba ser público, no basta con `ufw allow`: hay que pasar por esa regla (lo recomendado es publicarlo por el túnel de Cloudflare).
- **Cloudflare Tunnel:** contenedor `cloudflared` (en `/opt/soma/docker-compose.yml`, token en `/opt/soma/cloudflared.env`, permisos 600). Es una conexión saliente: no depende de la IP del servidor. Ruta publicada: `bancasoma.online` → `http://soma-frontend-ddjwy1:3000` (nombre interno del servicio, no pasa por Traefik). «Always Use HTTPS» está activo. **Nunca debe haber dos `cloudflared` con este token a la vez** (Cloudflare repartiría el tráfico entre ambos servidores).
- **Traefik** sigue corriendo porque Dokploy lo gestiona, pero no recibe tráfico de internet. Su ruta `soma-server.local` es un resto del servidor de casa.

### Acceso Admin de la App
- Ir a `/login`, hacer **5 clics** sobre el logo de SOMA para revelar el formulario de admin.
- Usuario: `AdministracionSOMA` | Password: ver `Vital/SECRETS_VAULT.md`.

### Servicios

**En Dokploy** (Applications, se compilan desde GitHub con Nixpacks, rama `dev`):

| Servicio | Nombre interno (Swarm / DNS) | Puerto | Build path |
| --- | --- | --- | --- |
| soma-backend | `soma-backend-bzwric` | 3001 | `/backend` |
| soma-frontend | `soma-frontend-ddjwy1` | 3000 | `/frontend` |

Dokploy clona por SSH (`git@github.com:nandrevi35-cell/Projecto-SOMA.git`) con una *deploy key* de solo lectura (`dokploy-servidor-local`), no con la GitHub App.

**Fuera de Dokploy**, en `/opt/soma/docker-compose.yml` (proyecto compose `soma`, imágenes estándar, todos en la red `dokploy-network` para que el backend los alcance por nombre):

| Contenedor | Qué es | Notas |
| --- | --- | --- |
| `soma-postgres` | Postgres 15, base `SOMAdb` | volumen `soma_soma-pgdata` |
| `evolution-api` | WhatsApp (Evolution API) | puerto 8080 publicado en el host (bloqueado desde internet). Tiene `profiles: ["whatsapp"]`: un `docker compose up -d` simple **no** lo levanta, hay que usar `docker compose --profile whatsapp up -d` |
| `evolution-postgres` | base `evolution_db` | contiene la sesión de WhatsApp |
| `evolution-redis` | caché de Evolution | sin contraseña |
| `n8n` | automatización (verificación de cédula, recibos) | puerto 5678 publicado en el host (bloqueado desde internet) |
| `n8n-postgres` | base interna de n8n | |
| `cloudflared` | túnel público | ver arriba |

Las imágenes del compose usan etiquetas como `latest`; en el VPS se descargaron **por digest** con el mismo ID que en el servidor de casa. Un `docker compose pull` las actualizaría: no hacerlo sin querer cambiar de versión.

**Evolution está fijado en `v2.3.8`** (tag + digest en el compose, desde el 2026-12-07). La 2.3.7 traía un Baileys que no confirmaba los «estados» que WhatsApp empezó a mandar a fines de septiembre de 2026, y WhatsApp cortaba la conexión cada ~50 minutos (`stream errored out` con `ack class="status"` en `docker logs evolution-api`). La 2.3.8 es la misma versión con ese arreglo ([release](https://github.com/evolution-foundation/evolution-api/releases/tag/2.3.8)). Antes de actualizar se guardaron la base `evolution_db`, el volumen de instancias y el compose en `/var/backups/soma-evolution-upgrade/` (permisos 600), y la imagen anterior quedó etiquetada `evoapicloud/evolution-api:rollback-2.3.7`. Para volver atrás: poner esa imagen en el compose y correr `sudo docker compose --profile whatsapp up -d --no-deps evolution-api`. La sesión de WhatsApp no se pierde al recrear el contenedor.

**Primer mensaje de un contacto nuevo.** WhatsApp identifica a algunos contactos con un `@lid` en vez del número. Con un contacto así, el primer mensaje a veces llega al teléfono de SOMA pero no a Evolution (dispositivo vinculado). En el registro queda «Original message not found for update»: no se pudo descifrar y se rehízo la sesión cifrada. El segundo mensaje ya llega. Le pasó a una socia al verificar su número el 7 dic, y no es un error de SOMA. Si alguien dice que escribió y no le respondieron, pedirle que lo envíe de nuevo.

Para operar esa parte: `cd /opt/soma && sudo docker compose --profile whatsapp ps` (o `up -d`, `logs -f <servicio>`, `restart <servicio>`).

Otros datos persistentes en el host: comprobantes y APK en `/var/lib/soma/receipts` (montado en el backend como `/app/storage/receipts`), configuración de Dokploy en `/etc/dokploy`. El disco es de 96 GB: vigilar el espacio (el monitor avisa por encima del 85 %).

`SERVER_URL` de Evolution (en el compose) sigue con una IP antigua de la red de casa; solo afecta a las URLs que Evolution genera hacia sí mismo y no se usa.

### Servidor de casa (detenido)

El portátil `soma-server.local` (Ubuntu 26.04, red WiFi de la casa) quedó como respaldo para volver atrás: servicios de Swarm en 0 réplicas, contenedores del compose detenidos, las tareas de SOMA del crontab de root comentadas con `# MIGRADO-A-CONTABO` y su runner `soma-local` deshabilitado. **Nunca levantar ahí `evolution-api` ni `cloudflared` mientras el VPS esté en producción**: el primero le roba la sesión de WhatsApp y el segundo le quita tráfico.

### Claude Code en el VPS (personal, no es parte de SOMA)

Desde el 2026-11-25 el VPS tiene Claude Code instalado para el usuario `nixjo` (`~/.local/bin/claude`), con dos scripts cuya copia está en `Vital/claude-vps/`:

- `claude-sesion` abre o retoma la sesión de Claude dentro de `tmux` (sesión `claude`), así que sobrevive a cortes de SSH. Para salir sin cerrarla se usa `Ctrl-b d`.
- `~/claude-hola/claude-hola.sh` corre en el cron de `nixjo` a las 06:00, 11:00, 16:00 y 21:00. Le escribe «Hola» a Claude con el modelo más barato y avisa por WhatsApp (directo por Evolution, sin pasar por el backend ni por las tablas de SOMA) si la sesión necesita reconectarse. También avisa 14 días antes de que venza el token. El registro queda en `~/claude-hola/hola.log`.
- La configuración está en `~/.config/claude-hola/env` (permisos 600). Contiene el token de `claude setup-token`, que vence el **2027-11-25**. El token no se guarda en el vault; si vence o se pierde, se genera otro con `claude setup-token`.

### Remote Control: programar desde el teléfono (desde el 2026-12-11)

Desde la app de Claude en el teléfono (pestaña Code → entorno **SOMA-VPS**) se trabaja en el VPS como `nixjo`, con el mismo acceso que desde la PC: sudo, docker, migraciones, n8n, Evolution y `Vital/`. No hay que entrar por SSH.

**Por qué no se usa un usuario aparte:** el 10 dic se probó un usuario `dev` sin sudo ni docker. Se eliminó el 11 dic por decisión del usuario: desde la PC Claude ya tiene acceso completo, y una sesión recortada en el teléfono deja programando a medias sin proteger nada más. La protección es la misma en los dos lados: confirmar con cuidado los permisos que pide la sesión, sobre todo lo que toca producción.

**Cómo funciona:**
- `claude remote-control` corre siempre como servicio de usuario de `nixjo`: `~/.config/systemd/user/claude-rc.service` (copia en `Vital/claude-vps/`).
  - Va dentro de un `tmux` propio (`tmux -L rc`).
  - Arranca solo al reiniciar el VPS (`loginctl enable-linger nixjo`) y systemd lo reinicia si se cae.
- Opciones: `--name SOMA-VPS --spawn worktree --capacity 3`. Cada sesión nueva trabaja en su propio worktree de `~/SOMA` y hay como máximo 3 a la vez.
- **Tope de recursos**, solo para ese servicio y lo que lanza: `MemoryHigh=2700M`, `MemoryMax=3G`, sin swap, `CPUWeight=50`. Si un build se pasa, muere el build, no SOMA.
- Herramientas en `~nixjo/.local`: Node 24.22.3 (`.local/node`), `gh` 2.106.0 (con sesión de GitHub iniciada) y Claude Code.
- El repo está en `~/SOMA`. `~/SOMA/Vital` es un enlace a `~/Vital` (permisos 700), excluido de git en `.git/info/exclude`.
- `~/Vital` es una **copia** del `Vital/` de la PC, sin el bundle del repo. La de la PC sigue siendo la principal. Al cambiar el vault en la PC, se vuelve a copiar con:
  `rsync -a --chmod=Du=rwx,Dgo=,Fu=rw,Fgo= --exclude 'repo-antes-de-limpiar-*.bundle' Vital/ nixjo@45.81.4.48:Vital/`
  Si se edita en el VPS, hay que traer el cambio a la PC.

**Mantenimiento** (como `nixjo`):
- `systemctl --user status claude-rc` y `systemctl --user restart claude-rc`.
- `tmux -L rc attach -t rc` para ver el servidor; se sale sin cerrarlo con `Ctrl-b d`.
- El login de Claude está en `~/.claude/.credentials.json`. Si Remote Control dice «Unable to determine your organization», hay que correr `claude auth login` en `~/SOMA`.

---

## 🛠️ 2. Despliegue

No se usa la GitHub App de Dokploy: necesita un webhook entrante, y en el VPS el panel de Dokploy no está expuesto a internet (solo SSH). Lo reemplaza el job **`deploy`** de `.github/workflows/ci.yml`, que corre en un **runner self-hosted de GitHub Actions instalado en el propio servidor** (runner `soma-contabo` con la etiqueta `soma-local` que pide el job; servicio systemd `actions.runner.nandrevi35-cell-Projecto-SOMA.soma-contabo`, corre como `nixjo` en `~/actions-runner`, arranca con el equipo). El runner del servidor de casa (`soma-local`) sigue registrado pero sin conexión. El runner se conecta saliente a GitHub, recibe el job y llama a los webhooks de despliegue de Dokploy (secrets del repo `DOKPLOY_WEBHOOK_BACKEND` / `DOKPLOY_WEBHOOK_FRONTEND`).

Diferencia importante respecto al VPS: el job tiene `needs: [backend, frontend]`, así que **un CI rojo ya no despliega**. El job `mobile` no bloquea el despliegue.

**Flujo acordado con el usuario:** al terminar cada trabajo y sus verificaciones, crear commits enfocados y hacer push a `origin dev` sin volver a pedir confirmación. Añadir únicamente los archivos de ese trabajo, conservar cambios ajenos y comprobar CI y el autodespliegue. Informar cualquier bloqueo o fallo; un push exitoso por sí solo no acredita que el despliegue haya terminado.

Desde noviembre de 2026 casi todo el trabajo llega por **ramas `claude/<tema>` con su PR** (las sesiones de Claude trabajan en worktrees bajo `.claude/worktrees/`). Hacer merge del PR en `dev` despliega igual que un push. Antes de dar algo por desplegado, comprobar que el contenedor nuevo ya está corriendo: Dokploy compila primero el backend y luego el frontend, y el navegador puede mostrar la versión anterior hasta recargar con Ctrl+Shift+R.

```bash
git add <archivos-del-trabajo>
git commit -m "<tipo>(<alcance>): <descripción>"
git push origin dev
gh run watch          # CI + job "Deploy (VPS)"
```

Para ver el build o los logs en vivo: panel de Dokploy (`http://localhost:3000` con el túnel SSH de la sección 1; logs de compilación también en `/etc/dokploy/logs/<servicio>/`) → servicio → Deployments / Logs, o por SSH `sudo docker service logs -f soma-backend-bzwric`. Si el runner está caído (VPS apagado o sin red), el job `deploy` queda en cola hasta que vuelva; también se puede redesplegar a mano desde el panel de Dokploy.

**Versión de Node:** ambos servicios corren en **Node 24 LTS** (verificado: v24.21.0, desde el 2026-10-24; antes 20.18.1, ya sin soporte), fijado por `nixpacks.toml` en cada carpeta con `nixPkgs = ["nodejs_24"]` y `nixpkgsArchive` apuntando a un commit de la rama estable nixos-26.05 (el nixpkgs que trae el Nixpacks de Dokploy es de enero de 2025 y no tiene Node 24). Para actualizar Node, cambiar ese commit en los dos archivos. El backend arranca con `npm run start:prod` (`node dist/main`), sin recompilar en cada arranque. Sin ese archivo, Nixpacks pone Node 18 por defecto — y `sharp` (backend, OCR de recibos) requiere Node ≥20.9, así que en Node 18 el backend no arranca (crash-loop con *"Could not load the sharp module"*). Al subir una dependencia que pida más Node, revisa que el `nixpacks.toml` lo cubra, y verifica las deps nativas (`sharp`/`bcrypt`/`pg`) en una imagen construida con el mismo Nixpacks en el servidor **antes** de desplegar; el procedimiento está en `CLAUDE.md` → Deployment. Los tests locales usan los binarios de tu máquina y no atrapan un desajuste de plataforma.

**CI:** `.github/workflows/ci.yml` corre build+test de backend y frontend, pruebas del backend contra un Postgres real con todas las migraciones aplicadas desde cero, el trinquete de lint, y lint+tipos+tests+exportación web de `mobile/`, en cada push/PR a `dev`/`main`; en push a `dev` con backend, Postgres real y frontend en verde, despliega. El trabajo móvil usa Node 22; los servicios web y backend, Node 24. El APK se compila, firma y publica por separado; un push no genera un instalador nuevo.

**Healthcheck de deploy (backend):** el servicio `soma-backend-bzwric` tiene en Swarm un **health check** que corre `node -e "...GET http://127.0.0.1:3001/health..."` (el contenedor no trae `curl`/`wget`, solo `node`) — Interval 30s, Timeout 10s, StartPeriod 45s — y un **update config `Order: start-first` + `FailureAction: rollback`** (verificado en el servidor local el 2026-10-23). Efecto: en cada deploy, Swarm levanta el task nuevo y **no quita el viejo hasta que el nuevo pase `/health`**; si el build queda roto, el backend sano sigue corriendo y se hace rollback. El endpoint `GET /health` (backend, `@Public`) hace un `SELECT 1` real contra Postgres. Si algún día se cambia el puerto del backend (hoy `PORT=3001`) hay que actualizar el comando del health check. Verificar: `sudo docker ps --filter name=soma-backend` debe mostrar `(healthy)`.

**Healthcheck de deploy (frontend):** desde el 2026-10-27 `soma-frontend-ddjwy1` también tiene health check (`node -e` contra `http://127.0.0.1:3000/api/build-id`, Interval 10s, Timeout 5s, StartPeriod 60s, Retries 3) y update config `start-first` + `rollback` (Monitor 30s), guardados en la base de Dokploy (`application.healthCheckSwarm`/`updateConfigSwarm`, igual que el backend). Antes no tenía health check: Swarm daba por listo el task nuevo apenas arrancaba y apagaba el viejo mientras `next start` todavía levantaba, y el sitio respondía 502 unos segundos en cada deploy. `/api/build-id` no depende del backend, así que un backend caído no bloquea el deploy del frontend.

### Variables de entorno (nombres; valores en el vault)

Se editan en Dokploy → servicio → Environment. Dokploy las **guarda cifradas** (`enc:v1:...`): no se pueden leer ni editar por SQL.

- **Backend:** `PORT=3001`, `NODE_ENV`, `DB_HOST=soma-postgres`, `DB_PORT`, `DB_NAME=SOMAdb`, `DB_USER`, `DB_PASSWORD`, `JWT_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, `ADMIN_WHATSAPP_PHONE`, `EVOLUTION_API_URL=http://evolution-api:8080`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE_NAME=SOMA`, `WHATSAPP_RECEIPT_WEBHOOK_SECRET`, `RECEIPTS_STORAGE_PATH=/app/storage/receipts`, `CORS_ORIGIN=https://bancasoma.online`.
- **Frontend:** `BACKEND_URL=http://soma-backend-bzwric:3001`, `NODE_ENV=production`. (No tiene `SESSION_COOKIE_SECURE`: con HTTPS el default `Secure` es correcto.)

---

## 🗄️ 3. Base de Datos

Las migraciones de esquema viven en `backend/migrations/` (usando `node-pg-migrate`, no se recrean tablas en cada arranque del backend).

```bash
cd backend
npm run migrate:create -- nombre-de-la-migracion   # crear una migración nueva
npm run migrate:up      # aplicar pendientes en LOCAL (necesita ts-node)
npm run migrate:down    # revertir la última
```

**Pausa por intentos fallidos (dic. 2026):** cinco contraseñas fallidas seguidas pausan el ingreso de esa cuenta 15 minutos, también la del administrador (tabla `auth_login_failures`; para liberarla antes: `DELETE FROM auth_login_failures WHERE subject = 'admin';`). El ingreso del administrador es solo con contraseña: el código por WhatsApp que se probó el 2026-12-06 se quitó ese mismo día.

**Aplicar migraciones en PRODUCCIÓN:** las migraciones NO se corren solas en el deploy. Tras desplegar el código nuevo, entra al contenedor del backend y corre `npm run migrate:up:prod`:
```bash
ssh nixjo@45.81.4.48
sudo docker exec -it $(sudo docker ps -qf name=soma-backend) npm run migrate:up:prod
```
(o panel Dokploy → soma-backend → Terminal). Compila las migraciones `.ts` a JS al vuelo (el contenedor no tiene ts-node) y las aplica con node-pg-migrate, que registra en `pgmigrations` solo. Arma `DATABASE_URL` desde las vars `DB_*`. Es idempotente: si no hay nada pendiente dice *"No migrations to run!"*. Estado al 2026-12-06: **75 archivos y los 75 aplicados** (última `1789180000000_user-sexo`, aplicada por la sesión que la creó). La comprobación completa anterior fue de 53/53 el 2026-10-24.

**Número de una migración nueva:** tiene que ser mayor que el de todas las ya aplicadas en producción. Si no, `migrate:up:prod` se niega con *"Not run migration X is preceding already run migration Y"*. Crearla siempre con `npm run migrate:create` sobre un `dev` actualizado. Si dos ramas agregan migraciones al mismo tiempo, renumerar la segunda antes del merge (así se hizo en el PR #77). Hoy `1789150000000` está repetido en `group-link-code` y `group-welcome-document`; no causa problemas porque las dos ya están aplicadas, pero no hay que repetirlo.

**Ciclo anual (commit `83a6274`):** la migración `1787400000000_group-cycle-year.ts` añade `savings_groups.cycle_year`; cada grupo va de enero a diciembre de ese mismo año. No modifica cargos, comprobantes ni pagos. Ya está aplicada en producción.

Para conectarte directamente a `SOMAdb`:

```bash
ssh nixjo@45.81.4.48
sudo docker exec -it soma-postgres psql -U nixjosue -d SOMAdb
```

(`soma-postgres` tiene nombre fijo porque vive en el compose, fuera de Dokploy).

### Respaldo (automatizado)
**Desde el 2026-10-18** un respaldo **completo** corre solo todos los días a las 03:00 (cron de root): `/usr/local/sbin/soma-backup` (fuente: `scripts/soma-backup.sh`). Guarda, cifrado con restic, las 4 bases (SOMAdb, Evolution, n8n y Dokploy), los comprobantes, la configuración de Dokploy, el túnel, las variables de entorno reales y los secretos de Dokploy, en un repositorio local (`/var/backups/soma-restic`) **y** en Backblaze B2. Conserva **14 copias diarias y una mensual de los últimos 6 meses** (antes una sola), y una prueba automática restaura `SOMAdb` cada mes (`scripts/soma-restore-test.sh`). Detalle, destino remoto y cómo restaurar: [docs/respaldo-y-restauracion.md](docs/respaldo-y-restauracion.md). La clave de cifrado está en `Vital/SECRETS_VAULT.md` y **sin ella el respaldo no se puede abrir**.

Comprobar que corrió: `sudo cat /var/lib/soma-backup/last_status.json` → `{"ok":true,...,"offsite":"ok"}` con fecha de hoy (verificado en el VPS el 2026-11-09: el repositorio local `/var/backups/soma-restic` y el remoto en B2 se copiaron tal cual y siguen con la misma etiqueta de host `soma-servidor`).

Además queda una copia rápida de los dumps en `/root/backups/latest`. Los `SOMAdb_*.sql.gz` de `/root/backups` (13–18 de octubre) y `soma_backup.sh` son restos del esquema anterior y ya no se generan. Para un respaldo manual puntual de la base:
```bash
sudo docker exec soma-postgres pg_dump -U nixjosue SOMAdb > SOMA_$(date +%F).sql
```

### Monitor del servidor
**Monitor externo:** `.github/workflows/uptime.yml` corre cada ~10 min en servidores de GitHub (fuera del VPS) y comprueba por la URL pública el frontend (`/api/build-id`) y el backend + Postgres (`/api/auth/status` con una cédula inexistente). Si falla 3 veces seguidas, el workflow falla y GitHub manda un correo (Settings → Notifications → Actions: "Send notifications for failed workflows only"). Cubre lo que el monitor del servidor no puede: VPS apagado o sin red, o túnel caído. GitHub desactiva los workflows programados tras 60 días sin actividad en el repo.

`scripts/soma-monitor.sh` (cron cada 10 min, instalado en `/usr/local/sbin/soma-monitor`) avisa por WhatsApp si el backend, el frontend, Postgres, la web pública, WhatsApp, el respaldo, la prueba de restauración o el disco fallan, incluso con el backend caído. Reemplaza a `monitor-receipts-messages.sh` y al `soma_monitor.sh` del VPS. Instalación, prueba en seco (`sudo DRY_RUN=1 /usr/local/sbin/soma-monitor`) y el aviso externo opcional (`HEALTHCHECK_URL`): [docs/respaldo-y-restauracion.md](docs/respaldo-y-restauracion.md) → "Monitor del servidor". Para revisar los envíos a mano:
```bash
sudo docker exec soma-postgres psql -U nixjosue -d SOMAdb -c \
  "select status, count(*) from notification_logs where created_at > now() - interval '1 day' group by 1"
```

---

## 🤖 4. WhatsApp (Evolution API + n8n)

Estado al 2026-11-09 (tras la mudanza al VPS, reconectó sola sin QR): instancia **SOMA** en `open` (conectada, número `593979400335`), webhook de la instancia → `http://n8n:5678/webhook/SOMA` con eventos `MESSAGES_UPSERT` y `MESSAGES_UPDATE`.

La verificación de cédula por WhatsApp funciona así:
1. El usuario escribe `"Mi cédula es: XXXXXXXXXX"` al número vinculado en Evolution API.
2. Evolution reenvía el mensaje al webhook de n8n (`/webhook/SOMA`) por la red interna de Docker.
3. El workflow **"Verificación Humanizada SOMA (Fixed)"** en n8n extrae la cédula, consulta `SOMAdb`, genera una respuesta humanizada (vía el backend), espera un delay aleatorio, y responde por WhatsApp.

**Webhooks del backend que llama n8n** (todos `@Public`, protegidos con el secreto compartido `WHATSAPP_RECEIPT_WEBHOOK_SECRET` en el header `x-webhook-secret`):

| Endpoint | Para qué |
| --- | --- |
| `POST /webhooks/whatsapp-receipt` | foto de un comprobante de pago |
| `POST /webhooks/whatsapp-text` | texto suelto: pistas de a quién o qué paga un comprobante, y pedidos de préstamo («quiero un préstamo», por privado o en un grupo), que se responden por privado con el enlace al video ([docs/solicitudes-de-prestamo.md](docs/solicitudes-de-prestamo.md) → «Pedidos por WhatsApp») |
| `POST /webhooks/whatsapp-status` | acuses de Evolution (`delivered` / `read`) |
| `POST /webhooks/whatsapp-verification` | verificación del número al registrarse: el backend solo verifica si el mensaje llega desde el teléfono registrado |

**Canal de administración** ([docs/canal-de-administracion.md](docs/canal-de-administracion.md)). Los avisos de administración (comprobantes por revisar, solicitudes, «para suspender», multas del día, revisión de cuentas, monitor del servidor) van a un grupo de WhatsApp propio en vez de al privado del administrador. Se vincula desde el panel: **Sistema → Canal de administración** muestra un código `SOMA-XXXX` que se escribe en ese grupo. Sin canal vinculado, todo vuelve a `ADMIN_WHATSAPP_PHONE`. En el canal, «pendientes» responde ahí mismo.

**Parches del flujo de n8n.** El flujo vive en la base de n8n, no en el repo. Cada cambio se aplica con un script de `backend/scripts/` y siempre con el mismo procedimiento:

1. Exportar el flujo.
2. Guardar ese respaldo fuera de Git, con permisos privados, porque contiene secretos.
3. Correr `node backend/scripts/<script>.cjs respaldo.json parcheado.json`.
4. Importar el resultado, publicarlo y reiniciar n8n.

**Siempre se despliega antes el backend**: uno viejo rechaza los campos nuevos.

| Script | Qué agrega |
| --- | --- |
| `n8n-receipt-reliability.cjs` | reintentos HTTP, filtro de mensajes propios y rama de acuses (`MESSAGES_UPDATE`) |
| `n8n-whatsapp-verification.cjs` | la verificación de cédula pasa por el backend en vez de marcarse directo por SQL |
| `n8n-chat-jid.cjs` | el chat de origen (`chatJid`) para vincular un grupo de WhatsApp a su grupo de ahorro ([docs/comprobantes-varios-grupos.md](docs/comprobantes-varios-grupos.md)) y el canal de administración |

**Los tres están aplicados** (verificado el 2026-12-06 sobre el flujo exportado; `chatJid` desde el 5 dic). `n8n-chat-jid.cjs` y `n8n-whatsapp-verification.cjs` son idempotentes: corridos otra vez sobre el flujo actual no cambian nada. `n8n-receipt-reliability.cjs` **no** lo es: cada pasada vuelve a anteponer el filtro de mensajes propios. No volver a correrlo sobre un flujo que ya lo tiene; para comprobarlo, mirar que «Descifrar Imagen», «Enviar a Backend» y «Enviar Texto a Backend» tengan `retryOnFail` y que existan los nodos «Detectar Estado de Entrega» y «Guardar Estado de Entrega». Los respaldos del flujo están en `~/n8n-respaldos/` del VPS (permisos 600, contienen los secretos).

Para saber si un parche está aplicado, exportar el flujo y buscar la URL o el campo que agrega (`whatsapp-verification`, `chatJid`).

Si el número de WhatsApp se desvincula (expiración de sesión, cambio de teléfono, etc.):
1. Abrir el túnel SSH de la sección 1 y entrar a `http://localhost:8080/manager/` con la API key (ver vault).
2. Seleccionar la instancia **SOMA** → Conectar → escanear el QR con el número correspondiente.
3. Verificar que el webhook de la instancia siga apuntando a `http://n8n:5678/webhook/SOMA` y que el workflow esté **activo** en n8n (`http://localhost:5678`, por el mismo túnel).

Comprobar el estado por SSH:
```bash
KEY=$(sudo docker exec evolution-api printenv AUTHENTICATION_API_KEY)
curl -s -H "apikey: $KEY" http://localhost:8080/instance/fetchInstances
```

> Una sesión de WhatsApp solo puede estar activa en un servidor. Nunca levantar una copia de `evolution_db` en otra máquina (por ejemplo, al probar una restauración) con `evolution-api` encendido: se roba la sesión de producción. Por eso el compose lo deja detrás del perfil `whatsapp`.

Los workflows se respaldan solos cada noche (en el respaldo restic). Para exportar uno a mano:
```bash
sudo docker exec n8n n8n export:workflow --id=<id> --output=/tmp/backup.json
```

---

## 📅 5. Estado actual (2026-12-06)

- **Videos tutoriales en el servidor:** «Pide un préstamo» se ve en `https://bancasoma.online/ayuda/prestamo` y es el enlace que SOMA manda a quien pide un préstamo por WhatsApp. El archivo **no está en el repo**: vive en `/var/lib/soma/receipts/tutorials/prestamo.mp4` (y su portada `prestamo.jpg`), dentro del volumen del backend (`TUTORIALS_PATH`, por defecto `RECEIPTS_STORAGE_PATH/tutorials`). Para reemplazarlo: subir el archivo nuevo con el mismo nombre (pasos en [docs/tutorial-video/README.md](docs/tutorial-video/README.md)) y subir el `?v=` de `frontend/src/app/ayuda/prestamo/page.tsx`, porque Cloudflare guarda el mp4 en caché una hora.

- **Dos grupos en producción:** el del ciclo 2026, que cierra en diciembre (guía del cierre: [docs/cierre-anual-entregas-y-comunicacion.md](docs/cierre-anual-entregas-y-comunicacion.md)), y el **Grupo de Ahorro y Crédito 2027**. Revisado en producción el 6 dic por la noche ([docs/arranque-ciclo-2027.md](docs/arranque-ciclo-2027.md) → «Revisión en producción del 2026-12-06»):
  - 28 socios (27 personas y SOMA), con familias y avales; 21 siguen activos también en el 2026.
  - Valores del año creados el 5 dic (cuota ene–nov, gestión, agasajo), todo al día 12.
  - **Todo en real desde el 8 dic** (decisión del usuario: «todo aplicativo desde enero, nada en previa»):
    - avisos de los días 1 y 12 sin «Solo vista previa»;
    - mensajes al chat del grupo y propuestas de préstamo fuera de prueba.

    Nada de esto puede salir antes de enero: los recordatorios del 2027 solo ven cargos desde enero, y el chat y las propuestas solo corren dentro del año del ciclo.
  - Bienvenida por WhatsApp encendida, con el PDF; sale el 1 de enero desde las 8:30.
  - Cumpleaños encendidos y límite de meses con atraso en 3.
  - Comprobantes automáticos encendidos y chat de WhatsApp (uno nuevo) vinculado.
  - 20 de las 27 personas todavía no activaron su cuenta.
  - Comprobantes de los 21 socios que están en los dos grupos: desde el 7 dic van solos al grupo donde deben algo ahora (el 2026 en diciembre, porque los valores del 2027 vencen desde enero) o, si deben ahora en los dos, al único donde el monto es justo lo que deben. Solo se pregunta «¿Para qué grupo es este pago?» si nada de eso decide ([docs/comprobantes-varios-grupos.md](docs/comprobantes-varios-grupos.md)). Antes preguntaba por cada comprobante de diciembre.
- **Gestión a la administración** (nuevo, 7 dic): el día siguiente al vencimiento, la gestión del mes sale del grupo y entra como ingreso en la cuenta personal de quien administra; a quien no la pagó se le cubre con su ahorro (cuota, luego agasajo; si no alcanza, el grupo) y la sigue debiendo, sin multa. Se enciende en Configuración → «Gestión a la administración» o en Caja → Gestión. Detalle: [docs/pago-de-gestion.md](docs/pago-de-gestion.md).
- **Mensajes al grupo de WhatsApp** (nuevo, 6 dic): saludo del día 1, resumen de la caja el día siguiente al vencimiento (lo recaudado sin gestión, préstamos, disponible y quién no pagó a tiempo) y aviso de cada préstamo o actividad nueva, en el chat del grupo vinculado. Se enciende en Configuración → «Mensajes al grupo»; nace en prueba (te llega a ti). Detalle: [docs/mensajes-al-grupo.md](docs/mensajes-al-grupo.md).
- **Grupo 2026 al cerrar:** en cuanto se congele su cierre anual, o desde el 1 de enero, deja de mandar avisos automáticos (recordatorios, multas, atrasos, cumpleaños, chat del grupo). Las entregas del cierre y lo que registre la administración siguen avisando. Detalle: [docs/auditoria-mensajeria-2026-12.md](docs/auditoria-mensajeria-2026-12.md).
- **Cuenta para pagar:** el número y el titular registrados en Configuración → Comprobantes por WhatsApp salen en los recordatorios, el aviso del suspendido, la bienvenida y el chat del grupo. Revisa que la cuenta del grupo 2027 esté registrada antes del 1 de enero.
- **Mensajería automática** (revisada el 6 dic): los tres parches de n8n están aplicados (sección 4) y no hubo ejecuciones con error en 3 días. Los textos llegan con `chatJid` y los acuses de entrega (`whatsapp_delivery_events`) se registran. El último comprobante por WhatsApp llegó el 16 nov: la rama de comprobantes todavía no se probó con el parche `chatJid` y conviene mandar uno de prueba.
- **Rotación pendiente** de `WHATSAPP_RECEIPT_WEBHOOK_SECRET` y de la API key de Evolution: estuvieron en el historial público del repo. El plan exacto (lugares, orden y vuelta atrás) está en el vault → «Pendiente». Se ejecuta solo con el visto bueno del usuario, en un horario sin tráfico.
- **Socios con la app web instalable (PWA)**, no con el APK (ver "Aplicación móvil").
- **`bancasoma.site`** vence el 2026-12-07 y no tenemos acceso a su DNS. No hace falta renovarlo: las APK 0.3.3 y la web usan `bancasoma.online`.

---
**Última actualización:** 2026-12-06 (noche) — revisión de la mensajería automática por SSH: estado del grupo 2027, los tres parches de n8n aplicados y plan de rotación de secretos. Antes, 2026-12-06 (tarde) — auditoría de seguridad (#97–#99: Next 16.4.6, límites de acceso, CSP, pausa por intentos fallidos), solicitudes de préstamo con historial, pedidos por WhatsApp y video tutorial en el servidor (#100–#102); migraciones 79/79. Antes, el mismo día: revisión general: Claude en el VPS, webhooks y parches de n8n, migraciones (75/75) y su numeración, flujo por PR, PWA en lugar del APK, estado actual y guía para una PC nueva. Los datos de producción vienen de las sesiones que aplicaron cada cambio; esta revisión no entró al servidor. Anteriores: 2026-11-09 — mudanza al VPS de Contabo (`45.81.4.48`): sección 1 reescrita, accesos por SSH y túnel SSH, runner `soma-contabo`, firewall `DOCKER-USER`; verificado por SSH contra el VPS. Anteriores: 2026-10-23 — secciones 1–4 reescritas para el servidor local (`192.168.1.9`), despliegue por runner self-hosted, contenedores con nombre fijo en `/opt/soma`, túnel `bancasoma.online`; verificado por SSH contra el servidor. Anteriores: SOMA Android 0.3.1 (2026-10-01); ciclo enero–diciembre por grupo y migración `cycle_year` (2026-09-27); healthcheck `start-first`+`rollback`, pipeline de recibos y `npm run migrate:up:prod` (2026-08-03).


## Aplicación móvil (2026-10-01)

> **Desde el 2026-12-17 la app se trabaja en la PC y se publica en una versión grande** (decisión del usuario: nada de actualizaciones pequeñas a los socios). Lo nuevo se acumula en el PR #176 sin fusionar (fusionar a `dev` despliega la web sola).
>
> - **Emulador:** `SOMA_Pixel7` (Android 15, x86_64, KVM), en `~/.local/opt/android-sdk`. La APK publicada solo trae ARM y en el emulador se cierra (`libreactnative.so`); para probarla ahí se compila una copia x86_64 que no se publica.
> - **Copia local de SOMA:** Postgres 15 portátil, backend, web y la app «SOMA local» (otro paquete, convive con la de producción), con datos de prueba y sin WhatsApp. Cómo arrancarla, cuentas y puertos: [docs/copia-local.md](docs/copia-local.md); script `scripts/copia-local.sh`.


> **Retomada el 2026-12-13.** Del 2026-11-24 al 2026-12-13 la app quedó reemplazada por la web instalable (PWA). El usuario revisó esa decisión y ahora la app **convive con la PWA**: es una opción más, y la PWA sigue siendo la vía principal. La app **envuelve la web**: el socio ve dentro de ella el mismo panel que en el navegador. Es solo para Android y el APK se publica a mano, sin Play Store.
>
> Orden acordado:
> 1. Panel web del socio dentro de la app, con la activación de cuenta. Hecho en la **0.4.0**, publicada el 2026-12-14.
> 2. Entrar con huella.
> 3. Subir comprobantes desde la app.
> 4. Avisos push. Necesita un proyecto de Firebase del usuario.
>
> `/descargar` ofrece primero la PWA y, debajo, la app de Android, solo mientras haya una versión publicada. Toda publicación se confirma antes con el usuario.
>
> El SDK de Android y el JDK 21 se reinstalaron el 2026-12-13 en `~/.local/opt/` (`jdk21` = Temurin 21.0.13, `android-sdk`). `sdkmanager` ahora es un envoltorio del nuevo «Android CLI», que recolecta métricas de uso. Para instalar paquetes sin métricas: `android --no-metrics --sdk=$ANDROID_HOME sdk install "<paquete>"` (el binario está en `cmdline-tools/latest/bin`).

> **Cambio de dominio y de firma (2026-10-23).** Hasta la 0.3.2 la app apuntaba a `bancasoma.site` (el VPS), que dejó de responder con la mudanza, así que la app instalada no podía iniciar sesión ni actualizarse. La **0.3.3** apunta a `bancasoma.online`. Además, la clave de firma original se perdió al reinstalar la PC de desarrollo sin copia, y la 0.3.3 se firmó con una clave nueva: **no se instala encima de la anterior; cada socio debe desinstalar SOMA y luego instalarla desde `https://bancasoma.online/descargar`** (la página lo indica; no se pierden datos, solo hay que volver a iniciar sesión). Las versiones siguientes sí se actualizan desde la app, siempre que se firmen con la clave nueva (ubicación y contraseña en `Vital/SECRETS_VAULT.md`).

### Versión 0.6.1 (publicada el 2026-12-18)

APK de 58 262 714 bytes, SHA-256 `c788fc5353529150b1cfc7e056200106e3e068850f0e27c523fb7433b507cb2b`, mismo certificado (`6bfc639f…94acb4`). La descarga pública de `/descargar` se verificó con el mismo hash. El manifiesto anterior quedó en `/tmp/android.json.0.6.0.bak` del VPS.

- Datos al instante: cada pantalla dibuja la última copia mientras llega la respuesta (PR #176).
- Gestión con una sola WebView que no se recrea; Caja y comprobantes de WhatsApp nativos para la administración (`docs/app-nativa.md`).
- Sin migraciones. Antes de publicarla se desplegó la web (CI `50434607925`), porque la app usa el puente `__somaNavigate` y las rutas nuevas del gateway.

### Versión 0.6.0 (publicada el 2026-12-17)

APK de 58 217 886 bytes, SHA-256 `a9fe492f8f2c0becd63e36b28fcb7ca58b1fea8fa7fbfe909495f1bb669839e8`, mismo certificado (`6bfc639f…94acb4`). La descarga pública de `/descargar` se verificó con el mismo hash.

- Perfil del socio (`docs/perfil.md`, PR #173) y efectivo en «Mis finanzas» (`docs/efectivo.md`, PR #174).
- Antes de publicarla se desplegó la web y se aplicó la migración `1789340000000_personal-cash` (pgmigrations 91/91).
- El servidor solo sirve el APK que nombra `android.json`: se sube el APK, se comprueba su hash y al final se reemplaza el manifiesto (copia + `mv`).

### Versión 0.5.0 (publicada el 2026-12-16)

APK de 58 063 105 bytes, SHA-256 `165f262a07877efdec724341a73f0a772d0be939691c6c83e9539c47bf33924a`, mismo certificado (`6bfc639f…94acb4`). La descarga pública de `/descargar` se verificó con el mismo hash. La migración `1789320000000` ya está aplicada (pgmigrations 89/89).

Decisión del usuario del 2026-12-15: pantallas nativas para socio y administración, porque con la WebView la app «no parece una apk». El diseño está en `docs/app-nativa.md`.

- El teléfono solo dibuja. El dinero llega calculado del gateway, con las mismas funciones de la web.
- El socio ya es nativo: «Mis grupos», Inicio, Pagos, Préstamo y Grupo.
- La administración sigue en la WebView mientras se migra pantalla por pantalla.
- El ingreso sigue el acceso nuevo: la primera vez con la cédula, y «Crea tu contraseña» nativa. No hay códigos.
- Antes de publicarla hay que desplegar la web, porque usa las rutas nuevas del gateway.
- Se bloquea al cerrar o al salir más de un minuto, y se entra con la huella o el PIN. Sin internet se ve lo último guardado. Los gastos e ingresos anotados sin conexión se envían solos después ([docs/app-sin-internet.md](docs/app-sin-internet.md)). Necesita aplicar en producción la migración `1789320000000_personal-transaction-request` con `migrate:up:prod`; hasta entonces el backend solo no evita los duplicados.

### Versión 0.4.2 (compilada, nunca publicada: la reemplaza la 0.5.0)

Se probó la 0.4.1 con una cuenta de socio. En «Mis grupos», Atrás no hacía nada y no dejaba salir de la app. Ahora sale. SHA-256 `f9b02678…998934`, 57 602 490 bytes.

### Versión 0.4.1 (publicada el 2026-12-15)

Se probó la 0.4.0 en un Android físico (Redmi Note 13, Android 15) y la 0.4.1 corrige lo que apareció:

- Al salir con Atrás y volver a abrir la app, la pantalla quedaba en blanco. Ahora Atrás manda la app al fondo (`mobile/plugins/with-back-to-background.cjs`).
- Volver de «Activa o recupera tu cuenta» sin terminar mostraba un aviso de contraseña creada. Ya no aparece.

SHA-256 `e7d5027a…03e88b`, 57 602 550 bytes. Se publicó con aprobación del usuario y la descarga pública se verificó con el mismo hash. El manifiesto anterior quedó en `/tmp/android.json.0.4.0.bak` del VPS.

### Versión 0.4.0

- **Socio:** después del ingreso nativo, la app abre el panel web del socio (Inicio, Pagos, Préstamo, Grupo, solicitudes de préstamo, cierre del año, gestión personal) en una WebView autenticada.
  - La sesión se entrega por POST a `/api/mobile-session`, que ahora acepta las rutas del socio solo para tokens de socio.
  - La app deja `localStorage.soma_user` (id y primer nombre) antes de cada página.
  - El aviso «Instala SOMA» no aparece dentro de la app: se reconoce por `SomaApp/<versión>` en el user agent.
- **Activación y contraseña:** si la cuenta tiene la contraseña provisional (su cédula), o el socio toca «Activa o recupera tu cuenta», se abre `/activar` dentro de la app: cédula, contraseña actual y nueva, sin códigos (desde el 15 dic 2026). Al terminar, la app vuelve a su ingreso con la cédula escrita. Si olvidó la contraseña, la recupera con un código por WhatsApp: en la web en `/recuperar` y en la app con «¿Olvidaste tu contraseña?» (desde el 16 dic 2026); de respaldo, la administración la restablece en Usuarios (vuelve a ser la cédula).
- **Pantalla de ingreso:** nueva, con la marca (bosque, oro y Bricolage Grotesque).
- **Admin:** sin cambios.
- **Verificado:** pruebas, lint, tipos y exportación web de la app. La entrega de sesión al panel del socio se probó en el navegador contra el backend simulado del tutorial.
- **Publicada el 2026-12-14** sin una prueba previa en un teléfono físico, por decisión del usuario. Falta revisarla en un Android real: ingreso, panel, activación, teclado y tecla Atrás.

### Versión publicada

La última versión Android publicada es la 0.4.1. Se ofrece en `/descargar`, debajo de la PWA. Quien tiene la 0.3.3 la recibe con el aviso de actualización de la app, porque comparten firma. Quien tenga la 0.3.2 o una anterior debe desinstalarla e instalar la nueva a mano (ver el aviso de arriba).

| Dato | Valor |
| --- | --- |
| Versión / código Android | `0.4.1` / `11` (antes `0.4.0` / `10`) |
| Identificador | `site.bancasoma.app` |
| Compatibilidad | Android 7.0 o posterior; ARM de 32 y 64 bits |
| Tamaño | 57 602 550 bytes, aproximadamente 54,9 MiB |
| SHA-256 del APK | `e7d5027a3dbbf44a337e610cf0c29af507ffbc6b1b3cd88803e358daa803e88b` (0.4.0: `f44c5c72…c1258`) |
| SHA-256 del certificado | `6bfc639fed647242fb9f0098819dd16e3c3a390832d96cdc8e5df8664394acb4` (nuevo desde 0.3.3) |

### Actualizador Android y verificación del desarrollador

Publicado en 0.1.1: comprobación pública al iniciar/volver a la aplicación, intervalo de seis horas, novedades y aplazamiento de 24 horas por versión. La búsqueda manual está disponible en el acceso y en el menú de administración. Desde 0.2.2, Android descarga y verifica el APK dentro de SOMA antes de abrir el instalador del sistema. Compara el `versionCode` nativo y valida metadatos; las descargas se limitan al dominio oficial. Los errores automáticos no interrumpen la sesión.

El registro del desarrollador ante Google no está completado. Los datos públicos del paquete, certificado y pasos pendientes están en [mobile/GOOGLE_DISTRIBUTION.md](mobile/GOOGLE_DISTRIBUTION.md). El aviso de Play Protect puede continuar hasta completar el proceso externo y las comprobaciones de Google; no se ha prometido su eliminación. La versión 0.1.0 necesita una actualización manual para recibir los avisos posteriores.

### Alcance y funcionamiento

`mobile/` contiene la aplicación React Native con Expo SDK 57 y Expo Router, con presentación propia de SOMA. Esta entrega permite:

- Iniciar y cerrar sesión con la cuenta existente. Un nuevo acceso reemplaza la sesión anterior, tanto en la web como en la app. La app verifica la sesión periódicamente mientras está activa y al volver al primer plano.
- Consultar los grupos del socio, su resumen financiero, aportes, obligaciones y fechas de pago.
- Consultar préstamos, capital, intereses, saldos y cuotas; abrir el detalle de una obligación.
- Buscar grupos y seleccionar socios desde una cuenta administrativa en el directorio nativo, incluyendo su estado en el grupo.
- Acceder desde la administración a Usuarios, Grupos y Personal; dentro de un grupo, a Miembros, Caja, Reportes y Configuración mediante una sola barra contextual. Los formularios y operaciones administrativas se muestran en paneles web autenticados integrados en la app.
- Actualizar la información y mostrar errores de conexión sin sustituir datos fallidos por saldos en cero.

Las vistas nativas consultan `https://bancasoma.online/api/mobile`. Ese gateway de Next.js valida la sesión con NestJS, restringe las consultas según el usuario y reutiliza `frontend/src/lib/memberFinance.ts`; no se creó una segunda lógica de dinero para el teléfono. Los paneles administrativos integrados conservan las API de la web. Los cálculos usan el reloj del sistema, el ciclo del grupo y las reglas históricas de los cargos. Android guarda el token en SecureStore; la vista web de desarrollo lo mantiene solo en memoria. El instalador de producción exige HTTPS.

Las pantallas nativas de socio son de consulta. Los paneles administrativos integrados conservan las operaciones de la web y sus permisos; la actualización 0.3.1 fue de interfaz y no requirió migraciones, borrados de base de datos ni cambios en cargos, comprobantes o pagos existentes.

### Firma, publicación y mantenimiento

El APK está firmado con la clave de producción de SOMA y no es una compilación depurable. La firma se conserva en `Vital/android-firma/` (`soma-release.jks` + `signing.env`, ignorada por git); la contraseña está en `Vital/SECRETS_VAULT.md`. **`Vital/` debe tener una copia fuera de esta PC**: la clave anterior se perdió así. No incluir las claves en commits. Herramientas de compilación (sin sudo): JDK 21, Node 22 y Android SDK instalados en `~/.local/opt/` (`jdk21`, `node22`, `android-sdk`). Incrementar `expo.version` y `expo.android.versionCode` para cada nueva versión.

En producción, el instalador y su manifiesto `android.json` se almacenan en `/var/lib/soma/receipts/mobile-releases`, dentro del volumen persistente montado como `/app/storage/receipts`. El backend usa `RECEIPTS_STORAGE_PATH/mobile-releases` o la ubicación alternativa `MOBILE_RELEASES_PATH`. Los archivos sobreviven al autodeploy.

El endpoint público `/api/mobile-release` informa la versión disponible y `/api/mobile-release/:sha256` transmite el APK. La página `/descargar` habilita el botón solo cuando existe un archivo completo que coincide en tamaño con el manifiesto. La espera del proxy limita la respuesta inicial del servidor, sin cortar una transferencia lenta a los 30 segundos.

Para publicar una actualización: compilar y verificar la firma, subir primero el APK nombrado por su SHA-256, comprobar hash y tamaño en el servidor y reemplazar `android.json` de forma atómica al final. No borrar archivos existentes ni modificar registros financieros para publicar. El autodeploy de `dev` actualiza los servicios; **no compila ni publica automáticamente un APK**. Desarrollo, requisitos Android y comandos: [mobile/README.md](mobile/README.md).

### Verificaciones realizadas y límites

- CI de 0.3.0 aprobó backend, frontend y móvil en `36869665830` y `36870266391`.
- Frontend: 148 pruebas y compilación aprobadas. El lint conserva los 298 errores y 136 advertencias anteriores, sin diagnósticos nuevos.
- Móvil: 31 pruebas, lint, tipos y exportación web aprobados.
- Diseño revisado con datos ficticios y sin mutaciones en paneles reales a 360, 390 y 430 px; también se revisó la vista de miembros a 1440 px. El directorio nativo se examinó mediante la exportación web.
- APK compilado para producción, firma verificada con `apksigner`, paquete y arquitecturas comprobados; descarga pública completa con tamaño y SHA-256 idénticos al archivo firmado.
- Cambios enviados a `dev` y autodespliegues completados. La publicación de la APK se verificó por separado.

**Pendiente de validación:** instalación y actualización en un teléfono físico, acceso con una cuenta real, WebView administrativa, teclado, gestos y conciliación visual de datos entre app y web. No hubo un dispositivo conectado durante esta entrega; la revisión de pantallas usó datos de prueba y no acredita esa validación real.

### Funcionalidades todavía pendientes

Faltan flujos nativos específicos para cobros, comprobantes y gestión personal; hoy esas operaciones administrativas usan los paneles web integrados. También faltan notificaciones push y validar en un Android físico la carga y descarga de archivos en la WebView. No hay una aplicación firmada y distribuible para iPhone; la configuración iOS existente no equivale a una entrega para ese sistema. El alcance de la experiencia nativa está en [mobile/UX_PLAN.md](mobile/UX_PLAN.md).

### Validación de Android 0.1.1

CI `36786595817` (commit `791dbc9`) aprobó backend, frontend y móvil. Pasaron 16 pruebas móviles, lint, tipos, exportación web y Expo Doctor (21/21). En Chromium se comprobaron aviso, aplazamiento persistente, búsqueda manual, versión actual, fallo de red y reintento; también acceso, grupos, resumen, obligaciones y préstamos con datos de prueba. La APK se construyó y verificó con la misma firma de 0.1.0. Se verificaron los metadatos públicos, el enlace en `/descargar` y la descarga completa: tamaño y SHA-256 coinciden con el manifiesto. No solicita almacenamiento, micrófono, superposición ni biometría. Se conserva la comprobación pendiente de instalación y uso en teléfono físico y la verificación externa de Google. Sin cambios en base de datos ni migraciones.

### Administración integrada en Android 0.2.0

La APK incorpora navegación nativa persistente para Usuarios, Grupos, Personal y Más. En un grupo presenta Miembros, Caja, Reportes y Configuración. Los paneles de administración se integran mediante WebView, manteniendo los formularios, cálculos, permisos y confirmaciones existentes. Socios y consulta de socios conservan sus pantallas nativas.

`frontend/src/lib/mobileSession.ts` valida con `/auth/session` el token recibido por POST, comprueba rol y sesión, establece cookies HttpOnly y redirige únicamente a rutas permitidas. No emite otro token ni reemplaza la sesión. No acepta destinos externos, credenciales de cookies como alternativa ni formularios de otros orígenes. `MobileAdminShell` adapta los espacios de navegación solo dentro de la app; la web normal conserva su barra lateral.

La revisión de Chromium cubre navegación de grupo, Caja/Reportes/Configuración, gestión personal, revisión de comprobantes, menú y cancelación del cierre de sesión. La integración nativa y las operaciones financieras completas requieren una comprobación en teléfono; no se realizaron pagos, eliminaciones ni mensajes en producción para esta entrega. No se modificó la base de datos ni se añadieron migraciones.

0.2.0 publicada y verificada: misma firma que versiones anteriores; metadatos públicos, enlace en `/descargar`, tamaño y SHA-256 de la descarga completa comprobados. CI `36789793470` (`512b40b`) aprobó los tres paquetes. Pasaron 145 pruebas frontend, 19 móviles y Expo Doctor (21/21). La ruta desplegada `/api/mobile-session` rechaza credenciales falsificadas (401) y destinos sin credenciales (400). Pendiente la comprobación de instalación y gestión completa en un teléfono físico.

### Corrección de acceso móvil — 30/09/2026

- Se comprobó en producción que la sesión administrativa seguía activa y que el acceso mediante cookie válida respondía correctamente.
- El panel móvil cerraba las credenciales ante cualquier redirección al login o respuesta 403, incluso cuando la sesión nativa seguía activa. Ahora consulta `/api/mobile/auth/session` antes de invalidarlas; fallos de apertura/conexión permiten reintentar.
- La transferencia de sesión admite el origen opaco `null` de un WebView, siempre con un token explícito validado por Nest y su sesión activa. Continúan rechazados otros orígenes y destinos ajenos a administración.
- APK 0.2.1 (versionCode 4): corrección del acceso administrativo. No se modifican registros financieros ni se crean sesiones nuevas durante la apertura de paneles. La comprobación en un teléfono real sigue pendiente.

Validación 0.2.1: 25 pruebas móviles, lint y tipos aprobados; 146 pruebas frontend y compilación aprobadas. CI `36806685158` (`d60d3e8`) aprobó backend, frontend y móvil. Tras desplegar, la prueba de acceso con origen opaco pasó de 403 a 303; el panel administrativo y la sesión mediante cookie respondieron 200, conservando el mismo identificador de sesión. Firma Android idéntica a las versiones anteriores. No se inició otra sesión ni se modificaron tablas financieras.

La descarga pública completa de 0.2.1 se verificó: 57 985 081 bytes y SHA-256 coincidente con el manifiesto publicado.

### Descarga e instalación desde la APK (0.2.2)

Se implementó un módulo Android local de Expo (`mobile/modules/soma-updater`) para descargar actualizaciones en la caché privada de SOMA. La interfaz muestra porcentaje, permite cancelar y conserva la APK verificada para reintentar la instalación. No se abre el navegador en Android.

Antes de instalar se validan tamaño, SHA-256, identificador de paquete, código de versión superior y certificado idéntico al de la aplicación instalada. La transferencia usa HTTPS al dominio oficial, sin credenciales ni redirecciones externas. El instalador recibe un URI de FileProvider limitado a la carpeta de actualizaciones. No se solicitan permisos generales de almacenamiento.

Android 8 o posterior puede requerir autorizar a SOMA mediante el ajuste «Instalar aplicaciones desconocidas»; la app abre ese ajuste y ofrece continuar al volver. La instalación siempre requiere la confirmación de Android. No hay instalación silenciosa ni intento de evitar Play Protect. La versión instalada 0.2.1 necesita una última actualización manual para incorporar este módulo; después puede descargar las siguientes APK dentro de SOMA. La comprobación en un teléfono físico está pendiente.

Validación 0.2.2: 30 pruebas móviles, lint y tipos; 12 pruebas nativas Android (sin fallos); compilación release ARM de 32 y 64 bits y certificado idéntico a las versiones previas. El APK contiene el permiso `REQUEST_INSTALL_PACKAGES`, el FileProvider privado y el módulo de actualización registrado en Expo. CI `36813966720` (`a505134`) aprobó los tres paquetes. Publicada en el almacenamiento persistente sin retirar las APK previas. Queda pendiente la prueba del flujo de permisos e instalación en un teléfono físico.

La descarga pública completa de 0.2.2 coincide con el manifiesto: 57 990 378 bytes y SHA-256 `123e2662be1201806801b3cf2d8d33f6aea159dc1d584462d6e8e562ec49e0c8`.

### Rediseño móvil — 01/10/2026, APK 0.3.0

Plan y alcance en `mobile/UX_PLAN.md`. Se implementó un directorio nativo de grupos con búsqueda, recarga y estados de error/vacío. Dentro de un grupo, la barra inferior cambia a Miembros/Caja/Reportes/Configuración; ya no aparecen dos barras de destinos a la vez. Actualizaciones continúa disponible en el menú.

Los paneles integrados también cambian: acciones de miembros y usuarios desplegables, búsqueda de miembros, herramientas anuales y recaudación de Caja plegables, filtros completos, contacto del socio plegable, tarjetas compactas de configuración, selector móvil de módulos y vista previa de multas a petición. Gestión personal muestra sus cuatro secciones en dos columnas. Se conserva la lógica financiera y no se ejecutan migraciones ni modificaciones de datos.

Validación local: 31 pruebas móviles, lint y tipos; 148 pruebas frontend y compilación de producción. Se probaron mediante Playwright las pantallas reales de miembros, Caja y configuración a 360/390/430 px y miembros a 1440 px, usando datos ficticios y bloqueando mutaciones. El directorio nativo y la navegación se comprobaron con la exportación web de Expo; esto no valida el WebView ni los gestos de Android físico. La prueba de dispositivo sigue pendiente.

APK firmada 0.3.0, código 6, 57 995 838 bytes, SHA-256 `2401c49b0187fbdeda07438f9faa1aed4893a254cbb905fcdf2b0faafce868d9`, certificado conservado. Las operaciones administrativas siguen compartiendo los paneles y servicios web; no se afirma que toda la administración haya sido reescrita de forma nativa.

El autodespliegue de `89743cd` y CI `36869665830` terminaron correctamente. La corrección posterior `c3e5e7c` también pasó CI `36870266391` y se desplegó. Lint frontend comparado con la revisión anterior: los mismos 298 errores y 136 advertencias, sin diagnósticos nuevos. La ruta de transferencia admite el destino de administración del directorio y sigue rechazando un token inválido con 401.

Publicación 0.3.0 verificada: manifiesto público, página `/descargar` y descarga completa coinciden en versión, tamaño y SHA-256. Se conservaron los APK anteriores. Las pestañas del historial de socio también se ajustaron a tres columnas para que ninguna quede cortada. Se verificó el perfil y sus datos de contacto a los tres anchos móviles.

### Espacio y legibilidad móvil — 01/10/2026, APK 0.3.1

El inicio administrativo muestra búsqueda y grupos antes, elimina una bienvenida repetida y presenta cada grupo con nombre completo, ciclo y cantidad de miembros. El resumen del socio reduce espacios sin ocultar datos y muestra los próximos pagos en la primera pantalla de 360 px. Encabezados y barras inferiores ocupan menos alto; el detalle de obligaciones se puede desplazar en teléfonos bajos.

Validación: lint, tipos, 31 pruebas móviles y exportación web aprobadas. Las vistas nativas de administración y socio se revisaron a 360, 390 y 430 px con datos ficticios; no hubo desbordamiento horizontal. APK 0.3.1 código 7 firmada con el mismo certificado de 0.3.0; SHA-256 `056cd197c7e3c63c699bf3ea3592514700e138da778adbf0568b8764c1e4a2b7`, tamaño 57 995 678 bytes. La prueba en teléfono físico sigue pendiente.

### Gestión personal — retirar pagos pendientes

Los pagos pendientes de una sola vez o habituales se pueden retirar desde «Requiere atención» y «Recurrentes y compromisos». Una confirmación explícita identifica el concepto y el monto. El servidor comprueba usuario, estado activo y vencimiento seleccionado antes de desactivar la obligación; si cambió por un pago concurrente, solicita actualizar la vista. Los pagos confirmados y movimientos históricos se conservan, y el pendiente desactivado deja de aparecer en los totales pendientes y en futuras selecciones de recordatorios. No se requiere migración.


### Recuperación de comprobantes y mensajes (octubre de 2026)

- La migración `1788000000000_receipt-messaging-reliability` añade una cola de entregas en PostgreSQL, el registro de ejecuciones y la salida transaccional de confirmaciones de pago. Aplicarla con `npm run migrate:up:prod` después de respaldar la base. No modifica pagos históricos. Las nuevas referencias bancarias repetidas se rechazan; las referencias históricas repetidas requieren revisión documental.
- La cuenta receptora se configura explícitamente por grupo; sin ella o sin habilitar la automatización no se autoaplican comprobantes. El teléfono compartido no sustituye el vínculo familiar registrado. El reprocesamiento conserva la fecha bancaria y no infiere anticipos.
- Los comprobantes pendientes se recuperan al iniciar y cada 15 minutos, con leases y hasta cinco intentos. Los errores técnicos quedan visibles y tienen una acción de reintento en la bandeja. Las fechas incoherentes, montos ambiguos y destinos no verificados requieren revisión, sin alterar cargos ya pagados.
- Los mensajes sobreviven a reinicios. Se consulta el historial del proveedor antes de repetir una solicitud interrumpida. `accepted` acredita aceptación por Evolution; `delivered` y `read` requieren sus acuses. El panel de notificaciones permite consultar estos estados.
- Exportar y respaldar el flujo n8n antes de aplicar `node backend/scripts/n8n-receipt-reliability.cjs backup.json patched.json`. El script conserva su secreto de webhook, filtra mensajes propios, añade reintentos HTTP y una rama para estados. Importar/publicar el mismo flujo, reiniciar n8n para cargarlo y habilitar `MESSAGES_UPDATE` en Evolution conservando la configuración existente. Estos respaldos contienen secretos: guardarlos fuera de Git con permisos privados.
- Los avisos diarios se evalúan a las 09:00 de Ecuador y se recupera la ejecución del día cada cinco minutos entre 09:00 y 20:00. Una simulación queda registrada y no consume la ejecución real. Los avisos ya encolados/enviados no se duplican.
- `scripts/soma-monitor.sh` reemplaza a `/root/backups/soma_monitor.sh` (y al `monitor-receipts-messages.sh` previsto en su lugar): registra comprobantes, confirmaciones, entregas y programación, y además avisa por WhatsApp si cae algún servicio, aunque el backend esté detenido. Ver la sección 3.

- Para las cuentas enmascaradas de Pichincha, una segunda lectura recupera asteriscos claros que el filtro de marcas de agua había eliminado. Conserva el campo de cuenta destino impreso, enmascarado o abreviado; mantiene monto, referencia y fecha de la primera lectura. No inventa una máscara a partir de cuatro dígitos ni reemplaza una cuenta completa discrepante.
- La acción de reintentar vuelve a leer también comprobantes procesados pero sin pago ni descarte, bajo la misma lease. La fecha bancaria admite hasta siete días calendario posteriores a la recepción para cubrir la acreditación después de fines de semana y feriados, incluso locales. Se valida contra la recepción original, no contra el día del reintento, y el cruce de mes/año no invalida ese margen. Las fechas inexistentes, más lejanas o anteriores fuera de la ventana histórica siguen en revisión.
- Si quien envía el comprobante también es el titular receptor, se verifica la cuenta destino contra la configuración del grupo antes de clasificar la dirección del dinero; no hay una excepción por rol administrativo. La cuenta se revalida bajo lock antes de aplicar. Si no coincide, se conserva el socio/grupo identificado y se avisa al remitente y a la administración para revisar la dirección de la transferencia.
- La selección de cargos y el cálculo de multas no avanzan más allá de la recepción original cuando la fecha bancaria es posterior. El voucher conserva por separado la fecha bancaria impresa. El despliegue no reescribe pagos históricos ni reintenta masivamente comprobantes ya resueltos.


### Cuenta abreviada en comprobantes Pichincha

La configuración de comprobantes permite guardar el nombre completo del titular receptor. Una cuenta de cuatro dígitos sin asteriscos se acepta en Pichincha cuando coincide con el sufijo de la cuenta configurada y el nombre completo del titular coincide (sin distinguir tildes, mayúsculas u orden de palabras). Una cuenta completa discrepante no se convierte en coincidencia por compartir el sufijo. La lectura adicional conserva los cuatro dígitos impresos sin inventar asteriscos. No requiere migración ni altera pagos históricos; configurar el titular receptor por grupo antes de usar esta verificación.
