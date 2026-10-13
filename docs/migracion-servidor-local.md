# Migración de SOMA a un servidor local

Plan operativo para mover la producción de SOMA desde el VPS `147.93.179.98` (Dokploy)
a un PC físico Linux en casa/oficina.

**Credenciales:** ninguna aparece en este archivo. Todas viven en `SECRETS_VAULT.md`
(local, gitignored). Este documento sí se commitea, así que nunca pegues valores acá.

**Estado:** plan preparado, no ejecutado. Fecha de análisis: 2026-10-13.

---

## 0. Bloqueo que hay que resolver antes de empezar

El objetivo declarado fue **reemplazo total de producción** sobre un **PC local sin
dominio público**. Esas dos cosas son incompatibles tal como está hoy el sistema:

1. **Los socios acceden desde internet.** SOMA no es una herramienta interna: los
   miembros entran a `https://bancasoma.site` desde sus casas. Un servidor accesible
   solo en la LAN deja de ser producción.

2. **La app Android instalada apunta a un dominio fijo.** `mobile/src/api.ts:81` resuelve
   `apiOrigin` como `process.env.EXPO_PUBLIC_API_URL || "https://bancasoma.site"`, y ese
   valor se **compila dentro del APK**. Peor: `mobile/src/updates.ts:30` tiene el dominio
   **hardcodeado sin variable**:

   ```ts
   return `https://bancasoma.site/api/mobile-release/${parseRelease(release).sha256}`;
   ```

   Consecuencia: si `bancasoma.site` deja de responder, **todas las instalaciones 0.3.1
   en los teléfonos de los socios dejan de funcionar y no pueden auto-actualizarse**,
   porque el actualizador también apunta ahí. Recuperarlas exige compilar un APK nuevo,
   firmarlo con la clave de `~/.local/share/soma/mobile-signing/`, y que **cada socio lo
   instale a mano**. No hay forma remota de reapuntarlas.

3. **El instalador de producción exige HTTPS** (documentado en `GUIA_DE_TRABAJO.md`).
   Una IP local sin TLS no sirve ni con un APK nuevo.

Lo que **sí** funciona en una red local, contra la intuición: **WhatsApp**. Evolution API
habla el protocolo de WhatsApp Web (Baileys) por conexión **saliente**, y n8n recibe sus
webhooks desde Evolution por la red interna de Docker. Ningún servicio de Meta necesita
alcanzar el PC desde afuera. Las notificaciones y el pipeline de recibos sobreviven detrás
de NAT sin puertos abiertos.

### Recomendación: variante «PC local + Cloudflare Tunnel»

Mantener el PC local como host de producción **conservando `bancasoma.site`**, publicado
por **Cloudflare Tunnel** (`cloudflared`):

- No requiere IP pública fija, ni DDNS, ni abrir 80/443 en el router (muchos ISP
  residenciales los bloquean de todos modos).
- Da TLS real en el dominio actual → **los APK ya instalados siguen funcionando** y no hay
  que redistribuir nada.
- El túnel es una conexión saliente desde el PC, igual que Evolution.
- Los paneles internos (Dokploy, n8n, Evolution Manager) se pueden dejar **solo en LAN**,
  sin exponerlos — lo cual además cierra el hallazgo de seguridad #7 del vault.

El resto de este runbook asume esa variante. Si de verdad quieres un entorno aislado sin
dominio, entonces **no es un reemplazo de producción**: es un *standby* / laboratorio, el
VPS sigue siendo producción, y hay que saltarse las secciones 4.7 (WhatsApp) y 4.8 (corte
de dominio) y **no** vincular el número.

### Riesgos propios de alojar en casa (decidir con los ojos abiertos)

Esto pasa de un datacenter a una casa, para un sistema que maneja el dinero de una caja de
ahorro comunitaria:

| Riesgo | Mitigación mínima |
| --- | --- |
| Corte de luz | UPS que aguante el apagado ordenado; `restart: unless-stopped` en todo |
| Caída del ISP | Aceptada, o 4G de respaldo. Sin internet no hay app ni WhatsApp |
| Falla de disco | El backup diario **debe** salir de la máquina (ver 5.4) |
| Robo / incendio | Disco cifrado (LUKS) + copia externa cifrada |
| Nadie de guardia | El monitor de notificaciones ya existe; configurar alerta real |

---

## 1. Inventario: qué hay que mover

### 1.1 Servicios en Dokploy (8)

| Servicio | Tipo | Qué contiene | ¿Migrar? |
| --- | --- | --- | --- |
| `soma-backend` | App (GitHub `dev`, `/backend`) | NestJS, sin estado | Recrear desde Git |
| `soma-frontend` | App (GitHub `dev`, `/frontend`) | Next.js, sin estado | Recrear desde Git |
| `soma-postgres` | DB nativa | **`SOMAdb` — datos financieros reales** | `pg_dump` obligatorio |
| `evolution-postgres` | DB nativa | `evolution_db` — sesión/instancia WhatsApp | `pg_dump` |
| `n8n-postgres` | DB nativa | DB de n8n — workflows y credenciales | `pg_dump` + clave (ver 1.3) |
| `evolution-redis` | DB nativa | Caché de Evolution | **Descartable**, se recrea vacío |
| `evolution-api` | App (imagen Docker) | Gateway WhatsApp | Recrear + restaurar DB |
| `n8n` | App (imagen Docker) | Automatización | Recrear + importar workflows |

Los nombres internos reales de los contenedores (`postgres-copy-online-program-arl6f2`,
etc.) están en el vault, pero **verifícalos con el script de la sección 3.1** antes de
confiar en ellos: el vault está fechado 2026-06-25 y ya tiene datos atrasados.

### 1.2 Estado persistente fuera de Postgres

- **Volumen de comprobantes:** host `/var/lib/soma/receipts` → contenedor
  `/app/storage/receipts` (`RECEIPTS_STORAGE_PATH`). Contiene las imágenes de los
  comprobantes recibidos por WhatsApp **y** `mobile-releases/` con los APK publicados +
  `android.json`. Si esto se pierde, `/descargar` deja de servir la app y los comprobantes
  históricos quedan sin imagen.
- **Crons del host** en `/root/backups/`:
  - `0 3 * * *` → `soma_backup.sh` (pg_dump diario de `SOMAdb`, retención 14 días,
    log en `backup.log`)
  - `*/30 * * * *` → `soma_monitor.sh` — **ya obsoleto**: la migración
    `1788000000000_receipt-messaging-reliability` lo reemplaza por
    `backend/scripts/monitor-receipts-messages.sh`. Instalar el nuevo, no copiar el viejo.
- **Certificados Traefik/Let's Encrypt:** no se copian, se re-emiten solos.
- **Workflows de n8n:** exportar a JSON aparte del dump, como respaldo legible (ver 3.3).

### 1.3 El detalle que rompe la migración de n8n

`N8N_ENCRYPTION_KEY` **no está en el vault**. n8n cifra las credenciales guardadas (la API
key de Evolution, el acceso a `SOMAdb`, el secreto del webhook de recibos) con esa clave.
Si restauras la DB de n8n en una instalación con otra clave, los workflows aparecen pero
**sus credenciales son ilegibles** y todo el flujo de WhatsApp queda muerto con errores de
descifrado confusos.

Hay que leerla del contenedor viejo **antes** de apagar nada y setearla idéntica en el
nuevo. El script de la sección 3.1 la captura.

### 1.4 Variables de entorno — matriz completa

Inventario extraído del código (`grep process.env`), no de la documentación:

**`soma-backend`** (17 variables):

| Variable | Notas para el destino |
| --- | --- |
| `PORT` | **`3001`** en prod. El default del código es `5000` y `.env.example` dice `5000` — no te guíes por ahí. `frontend/src/lib/backendFetch.ts:4` y el healthcheck asumen `3001` |
| `DB_HOST` `DB_PORT` `DB_USER` `DB_PASSWORD` `DB_NAME` | `DB_HOST` **cambia**: es el nombre interno del servicio Postgres en el nuevo Dokploy |
| `ADMIN_USERNAME` `ADMIN_PASSWORD_HASH` | Copiar el hash bcrypt tal cual, no re-generar |
| `JWT_SECRET` | Copiar idéntico, o **todas las sesiones activas se invalidan** (web y móvil) |
| `EVOLUTION_API_URL` `EVOLUTION_API_KEY` `EVOLUTION_INSTANCE_NAME` | La URL **cambia** (nombre interno del nuevo servicio Evolution) |
| `WHATSAPP_RECEIPT_WEBHOOK_SECRET` | **Falta en el vault.** Capturarla del contenedor; debe coincidir con el header que manda el nodo de n8n |
| `ADMIN_WHATSAPP_PHONE` | **Falta en el vault.** Destino de las alertas operativas al admin |
| `CORS_ORIGIN` | **Falta en el vault.** Si no está seteada, el backend queda permisivo |
| `RECEIPTS_STORAGE_PATH` | `/app/storage/receipts`, con el volumen montado igual |
| `MOBILE_RELEASES_PATH` | Opcional; si se omite usa `RECEIPTS_STORAGE_PATH/mobile-releases` |

**`soma-frontend`**: `BACKEND_URL` (apunta al servicio interno del backend), `NODE_ENV`.

**`evolution-api`** / **`n8n`**: capturar las suyas enteras con el script 3.1 — incluyen
`DATABASE_CONNECTION_URI`, `CACHE_REDIS_URI`, `AUTHENTICATION_API_KEY`,
`N8N_ENCRYPTION_KEY`, `WEBHOOK_URL`, y las URL cambian todas en el destino.

**`mobile/`**: `EXPO_PUBLIC_API_URL` — se compila en el APK, **no** es configuración de
servidor. Solo importa si hay que compilar una versión nueva.

### 1.5 Cosas que NO son de SOMA y hay que decidir aparte

- **`/root/resourcepacks`** — proyecto personal de Minecraft del usuario, corriendo en el
  mismo VPS (anotado en el vault como «no tocar»). Si se da de baja el VPS, **ese proyecto
  muere con él**. Hay que migrarlo también o aceptar perderlo. Decisión pendiente.
- **Keystore Android** en `~/.local/share/soma/mobile-signing/` (máquina de desarrollo, no
  el servidor). No se migra, pero sin él no se puede volver a publicar una actualización
  firmada compatible. Respaldar cifrado y fuera de Git.
- **GitHub App de Dokploy**: la integración actual está atada a la instalación de Dokploy
  del VPS viejo. En el nuevo hay que **instalar y autorizar la GitHub App de nuevo** para
  recuperar el auto-deploy en push a `dev`.

---

## 2. Requisitos de la máquina destino

Dokploy necesita **Linux con Docker Swarm** — no corre en Windows ni en macOS. Si el PC
tiene Windows, hay que instalar Linux nativo (recomendado) o aceptar WSL2, que no es apto
para un servicio permanente.

| Recurso | Mínimo | Recomendado | Por qué |
| --- | --- | --- | --- |
| OS | Ubuntu 22.04/24.04 LTS | Ubuntu 24.04 LTS | Lo que Dokploy soporta |
| RAM | 4 GB | 8 GB | 3 Postgres + Redis + n8n + 2 builds Nixpacks |
| Disco | 40 GB SSD | 100 GB+ SSD | Imágenes Docker, 14 días de dumps, comprobantes |
| CPU | 2 núcleos | 4 núcleos | Los builds de Next.js son el pico |
| Red | Ethernet por cable | + UPS | WiFi añade un modo de falla innecesario |

Preparación del host:

```bash
sudo timedatectl set-timezone America/Guayaquil
sudo apt update && sudo apt upgrade -y
curl -sSL https://dokploy.com/install.sh | sudo sh
```

La zona horaria del host no cambia la lógica financiera — el código usa
`Intl.DateTimeFormat` con `timeZone: 'America/Guayaquil'` explícito — pero sí alinea los
crons del host (el backup de las 3am) y evita confusión al leer logs.

---

## 3. Pre-flight: antes del día del corte

Nada de esto interrumpe el servicio. Hazlo con días de anticipación.

### 3.1 Capturar el estado real del VPS

La documentación está desincronizada (el vault dice «28 migraciones»; hoy hay **50**
archivos en `backend/migrations/`). No migres contra los papeles: captura la realidad.

Hay un script preparado para esto: **`scripts/vps-inventory.sh`**. Súbelo al VPS y
córrelo como root:

```bash
scp scripts/vps-inventory.sh root@147.93.179.98:/root/
ssh root@147.93.179.98 'bash /root/vps-inventory.sh'
```

Escribe todo en `/root/soma-migration/` (servicios, contenedores, volúmenes, redes, los
env completos de los 8 servicios, versiones, crontab, dominios, tamaños de DB y el estado
de `pgmigrations`).

> **La salida contiene todos los secretos en texto plano.** Nunca la commitees. Tráela por
> `scp` a tu máquina, úsala para llenar los huecos de `SECRETS_VAULT.md`, y bórrala del
> VPS cuando termines.

### 3.2 Actualizar `SECRETS_VAULT.md`

Con la salida del script, agregar lo que falta: `N8N_ENCRYPTION_KEY`,
`WHATSAPP_RECEIPT_WEBHOOK_SECRET`, `ADMIN_WHATSAPP_PHONE`, `CORS_ORIGIN`, el env completo
de `evolution-api` y `n8n`, el registrador DNS de `bancasoma.site` y la cuenta de
Cloudflare. Corregir el conteo de migraciones. Es el insumo de todo el runbook.

### 3.3 Exportar los workflows de n8n

```bash
docker exec <contenedor-n8n> n8n export:workflow --all --output=/tmp/n8n-workflows.json
docker cp <contenedor-n8n>:/tmp/n8n-workflows.json ./n8n-workflows-backup.json
```

Respaldo legible, independiente del dump y de la clave de cifrado. **Contiene secretos**:
guardar fuera de Git con permisos privados.

### 3.4 Ensayo en seco (el paso que evita sorpresas)

Monta el stack completo en el PC nuevo y restaura un dump **reciente pero no final**.
Levántalo **sin vincular WhatsApp** y sin tocar el DNS. Objetivo: que el día del corte no
descubras un problema de plataforma.

Qué verificar en el ensayo, específicamente:

- **Deps nativas en Node 20 linux real.** `sharp`, `bcrypt` y `pg` tienen que cargar
  dentro del contenedor. Los tests locales usan los binarios de tu máquina Windows y **no**
  atrapan un desajuste de plataforma — esto ya rompió producción una vez (`sharp` ≥0.35
  exige Node ≥20.9; en Node 18 el backend entra en crash-loop).
- Que `backend/nixpacks.toml` y `frontend/nixpacks.toml` tomen efecto (`node -v` → 20.x).
- `npm run migrate:up:prod` dentro del contenedor del backend → debe decir
  *"No migrations to run!"* si el dump ya estaba al día.
- Login de admin (5 clics en el logo) y login de un socio.
- Que los montos cuadren contra el VPS viejo en una pantalla de dinero real (Caja de un
  grupo, matriz anual), no solo que la app abra.

### 3.5 Preparar el túnel y bajar el TTL del DNS

Crear el túnel de Cloudflare y los 4 hostnames, **sin activarlos todavía**:

| Hostname | Destino interno | ¿Público? |
| --- | --- | --- |
| `bancasoma.site` | frontend `:3000` | Sí |
| `dokploy.bancasoma.site` | `:3000` de Dokploy | **No — dejar solo en LAN** |
| `n8n.bancasoma.site` | n8n `:5678` | **No — dejar solo en LAN** |
| `evolution.bancasoma.site` | evolution `:8080` | **No — dejar solo en LAN** |

Bajar el TTL de los registros a **300s** al menos 24h antes del corte, para que la
propagación sea rápida y el rollback también.

---

## 4. Runbook del corte

Elegir una ventana de baja actividad. Avisar a los socios antes. El cron de avisos corre a
las **09:00 Ecuador**: evita esa franja.

### 4.1 Congelar escrituras

Avisar por WhatsApp/grupo que el sistema queda en mantenimiento. Desde el panel Dokploy
viejo, **detener `soma-backend` y `soma-frontend`**.

Detenerlos (no matarlos) importa: `main.ts:45` llama `enableShutdownHooks()` y
`NotificationQueueService` usa `OnApplicationShutdown` para terminar el envío de WhatsApp
en curso antes de morir. Un `kill -9` deja un mensaje entregado por Evolution con su
`notification_logs` sin pasar a `sent`.

Dejar Postgres, Evolution y n8n **corriendo** por ahora.

### 4.2 Dump final de las tres bases

```bash
mkdir -p /root/soma-migration/dumps && cd /root/soma-migration/dumps
docker exec <soma-postgres>      pg_dump -U nixjosue -Fc SOMAdb       > SOMAdb.dump
docker exec <evolution-postgres> pg_dump -U evolution -Fc evolution_db > evolution_db.dump
docker exec <n8n-postgres>       pg_dump -U n8n      -Fc n8n           > n8n.dump
sha256sum *.dump > SHA256SUMS
ls -lh
```

Formato `-Fc` (custom) para restaurar con `pg_restore`. **Verificar que los tres archivos
tengan tamaño razonable** — un dump de 0 bytes por usuario equivocado es un fallo
silencioso clásico.

`evolution-redis` no se respalda: es caché y se regenera.

### 4.3 Copiar el volumen de comprobantes

```bash
rsync -avz --progress root@147.93.179.98:/var/lib/soma/receipts/ \
  /var/lib/soma/receipts/
```

(Desde el PC nuevo.) Confirmar que llegó `mobile-releases/android.json` y los `.apk`
nombrados por su SHA-256. Validar al menos un APK:

```bash
sha256sum /var/lib/soma/receipts/mobile-releases/*.apk
```

El hash del 0.3.1 debe ser
`056cd197c7e3c63c699bf3ea3592514700e138da778adbf0568b8764c1e4a2b7`.

### 4.4 Traer dumps y restaurar

```bash
scp -r root@147.93.179.98:/root/soma-migration/dumps ./
sha256sum -c dumps/SHA256SUMS
```

En el PC nuevo, con los servicios Postgres de Dokploy ya creados (mismos usuarios y
passwords del vault), restaurar cada base:

```bash
cat dumps/SOMAdb.dump | docker exec -i <nuevo-soma-postgres> \
  pg_restore -U nixjosue -d SOMAdb --clean --if-exists --no-owner
```

Repetir para `evolution_db` y `n8n`. Revisar la salida: `pg_restore` reporta errores sin
abortar, así que leerlos de verdad.

### 4.5 Configurar los servicios en el nuevo Dokploy

Crear proyecto `SOMA`, environment `production`, y los 8 servicios. Para los dos de
aplicación: GitHub, rama `dev`, directorios `/backend` y `/frontend`.

Cargar los env de la sección 1.4 **ajustando los nombres de host internos** (`DB_HOST`,
`BACKEND_URL`, `EVOLUTION_API_URL`, `DATABASE_CONNECTION_URI`, `CACHE_REDIS_URI`) a los
nuevos nombres de servicio. Copiar idénticos `JWT_SECRET`, `ADMIN_PASSWORD_HASH`,
`N8N_ENCRYPTION_KEY` y `WHATSAPP_RECEIPT_WEBHOOK_SECRET`.

**No olvidar el healthcheck del backend.** En el VPS viejo se guardó **por la API de
Dokploy, no por la UI**, así que es lo más fácil de perder. En Swarm Settings de
`soma-backend`:

- Health check: `node -e "...GET http://127.0.0.1:3001/health..."` — el contenedor no trae
  `curl` ni `wget`, solo `node`
- Interval 30s · Timeout 10s · StartPeriod 45s · Retries 3
- Update config: **`Order: start-first`** + **`FailureAction: rollback`**

Eso es lo que hace que un deploy roto no deje a los socios sin servicio: Swarm no quita el
task viejo hasta que el nuevo pase `/health` (que hace un `SELECT 1` real contra Postgres).

Montar el volumen `/var/lib/soma/receipts` → `/app/storage/receipts` en `soma-backend`.

### 4.6 Levantar y migrar el esquema

Orden: Postgres y Redis → Evolution y n8n → backend → frontend.

```bash
npm run migrate:up:prod
```

Dentro del contenedor del backend. Compila las migraciones `.ts` a JS al vuelo (el
contenedor no tiene `ts-node`) y las aplica con `node-pg-migrate`. Con un dump al día debe
responder *"No migrations to run!"*.

```bash
docker inspect --format '{{.State.Health.Status}}' <contenedor-backend>   # → healthy
```

### 4.7 Vincular WhatsApp — **punto de no retorno**

Un número de WhatsApp solo admite **una sesión activa**. Al vincular el nuevo servidor, el
VPS viejo **se desconecta**. Después de este paso el rollback ya no es gratis: volver atrás
exige re-escanear el QR en el viejo.

Antes de vincular, confirma que Evolution arrancó con su DB restaurada y que la instancia
`SOMA` aparece.

1. Abrir el Evolution Manager del nuevo servidor (por LAN) con la API key del vault.
2. Instancia **SOMA** → Conectar → escanear el QR con el número de SOMA.
3. Verificar que el webhook de la instancia apunte al workflow de n8n (`/webhook/SOMA`) y
   que el workflow esté **activo** (los nombres de host internos cambiaron: revisar la URL
   del webhook, no asumir que el dump la dejó correcta).
4. Habilitar `MESSAGES_UPDATE` en Evolution, conservando la configuración existente — lo
   necesitan los acuses `delivered`/`read` del panel de notificaciones.

**Vincular WhatsApp antes de dejar el backend sirviendo tráfico.** Al arrancar,
`reconcileStuckMessages` (`onApplicationBootstrap`) revisa cada `notification_logs` en
`queued` contra el historial real de WhatsApp para decidir entre marcarlo `sent` o
re-encolarlo. Si Evolution todavía no está conectado, esa comprobación no puede resolverse
bien y arriesga reenvíos o fallos innecesarios.

### 4.8 Corte de dominio

Activar el túnel de Cloudflare y apuntar `bancasoma.site` al nuevo servidor. Mantener
Dokploy, n8n y Evolution Manager **solo en LAN**.

Confirmar propagación y certificado antes de seguir:

```bash
curl -sI https://bancasoma.site | head -5
```

### 4.9 Reinstalar los crons del host

En el PC nuevo, con los nombres de contenedor nuevos:

```cron
0 3 * * * /root/backups/soma_backup.sh >> /root/backups/backup.log 2>&1
*/30 * * * * /root/backups/monitor-receipts-messages.sh >> /root/backups/monitor.log 2>&1
```

El segundo es `backend/scripts/monitor-receipts-messages.sh` del repo — **reemplaza** al
viejo `soma_monitor.sh` después de la migración `1788000000000`. Supervisa comprobantes,
confirmaciones, entregas y programación desde el cron del servidor, incluso con el backend
detenido.

Editar `soma_backup.sh` para el nombre de contenedor nuevo y **probarlo a mano una vez**,
no esperar a las 3am.

---

## 5. Verificación

No declares la migración terminada porque la página cargue.

### 5.1 Integridad de datos (antes de tocar nada más)

Comparar conteos entre el dump viejo y la base nueva:

```sql
SELECT 'users', count(*) FROM users
UNION ALL SELECT 'savings_groups', count(*) FROM savings_groups
UNION ALL SELECT 'group_members', count(*) FROM group_members
UNION ALL SELECT 'charges', count(*) FROM charges
UNION ALL SELECT 'vouchers', count(*) FROM vouchers
UNION ALL SELECT 'voucher_allocations', count(*) FROM voucher_allocations
UNION ALL SELECT 'internal_transfers', count(*) FROM internal_transfers
UNION ALL SELECT 'loans', count(*) FROM loans
UNION ALL SELECT 'notification_logs', count(*) FROM notification_logs
UNION ALL SELECT 'member_action_log', count(*) FROM member_action_log
UNION ALL SELECT 'pgmigrations', count(*) FROM pgmigrations;
```

`pgmigrations` debe coincidir con la cantidad de archivos en `backend/migrations/`
(**50** al 2026-10-13). Si no coincide, **detente**: la tabla ya derivó una vez
históricamente y reconciliarla a mano es delicado.

Además, **cuadrar dinero contra el sistema viejo**: abre el mismo grupo en ambos y compara
recaudado del mes, liquidez y la matriz anual. Conteos iguales no prueban que los montos
estén bien.

### 5.2 Reloj simulado

El «Reloj Global» (`TimeService`) se persiste en `system_config` y **viaja con el dump**.
Confirmar que la instancia nueva **no** quedó en una fecha simulada de alguna prueba, o los
ciclos de facturación se calculan sobre una fecha falsa.

### 5.3 Funcional

- [ ] Login de socio y de admin (5 clics en el logo)
- [ ] Resumen de un socio: ahorro, aportes, préstamos y cumplimiento con cifras correctas
- [ ] Imagen de un comprobante histórico se abre (prueba el volumen montado)
- [ ] `https://bancasoma.site/descargar` habilita el botón y el APK baja completo con el
      SHA-256 del manifiesto
- [ ] **App Android instalada** (0.3.1, sin reinstalar) entra y lee datos — valida que el
      túnel y el TLS sirven al cliente real
- [ ] WhatsApp de ida: enviar un mensaje de prueba desde el panel de notificaciones
- [ ] WhatsApp de vuelta: escribir «Mi cédula es: …» al número y recibir respuesta
      (valida Evolution → n8n → backend → Evolution completo)
- [ ] Pipeline de recibos: mandar una foto de comprobante y ver el intake en «Revisar Pagos»
- [ ] Deploy de prueba: un commit vacío a `dev` reconstruye solo y el healthcheck pasa

### 5.4 Backups fuera de la máquina

En un VPS el disco es de otro; en casa, es tuyo y es el mismo disco. Un backup diario que
vive junto a la base **no protege de la falla más probable**. Antes de dar por cerrada la
migración, configurar una copia **cifrada y externa** (otro disco + nube) de
`/root/backups/*.sql.gz`, y **probar una restauración** desde ahí.

---

## 6. Rollback

| Momento | Cómo volver |
| --- | --- |
| Antes de 4.7 (WhatsApp) | Gratis: reapuntar el DNS al VPS, re-levantar backend y frontend. Nada se perdió |
| Después de 4.7 | Re-escanear el QR en el VPS viejo + reapuntar DNS. Se pierden los datos escritos en el server nuevo mientras estuvo activo |
| Después de días | Ya no hay rollback: hay que migrar de vuelta con dump en sentido inverso |

**No des de baja el VPS por al menos 2 semanas.** Déjalo con backend y frontend detenidos
pero con sus bases intactas — es la red de seguridad real. Y antes de cancelarlo, resolver
qué pasa con `/root/resourcepacks` (sección 1.5).

---

## 7. Resumen de riesgos

| # | Riesgo | Impacto | Mitigación |
| --- | --- | --- | --- |
| 1 | Perder `bancasoma.site` | **Todos los APK instalados mueren y no se auto-actualizan** (dominio hardcodeado) | Conservar el dominio vía Cloudflare Tunnel |
| 2 | `N8N_ENCRYPTION_KEY` perdida | Workflows sin credenciales legibles; WhatsApp muerto | Capturarla en 3.1 y setearla idéntica |
| 3 | Vault atrasado | Servicios mal configurados | Inventario real (3.1) antes de migrar |
| 4 | Deps nativas (`sharp`) | Backend en crash-loop | Ensayo en seco en Node 20 linux (3.4) |
| 5 | Healthcheck no recreado | Un deploy roto deja a los socios sin servicio | Configurarlo en 4.5 |
| 6 | `JWT_SECRET` distinto | Se cierran todas las sesiones | Copiar idéntico |
| 7 | Sesión WhatsApp única | Un solo intento limpio de corte | Vincular al final (4.7) |
| 8 | `pgmigrations` inconsistente | Migraciones futuras fallan o se re-aplican | Verificar en 5.1 |
| 9 | Luz / ISP / disco en casa | Caída de producción sin SLA | UPS, cable, backup externo (5.4) |
| 10 | Reloj simulado heredado | Cálculos sobre fecha falsa | Verificar en 5.2 |
