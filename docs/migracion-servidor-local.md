# Migración de SOMA a un servidor en red local

> **Documento histórico.** Desde el 2026-11-09 producción ya no está en el servidor de casa
> sino en un VPS de Contabo (`45.81.4.48`); ver `GUIA_DE_TRABAJO.md` §1. Lo de abajo describe
> la mudanza de octubre de 2026 y sigue siendo útil como referencia (orden del corte, sesión de
> WhatsApp, nodos de n8n), pero sus direcciones y accesos ya no son los actuales.

Plan operativo para mover la producción de SOMA desde el VPS `147.93.179.98` (Dokploy) a
un PC físico Linux, **accesible solo dentro de la red local**, sin dominio público ni
túnel.

**Credenciales:** ninguna aparece en este archivo. Todas viven en `SECRETS_VAULT.md`
(local, gitignored). Este documento sí se commitea: nunca pegues valores acá.

**Estado:** **ejecutado.** El servidor local es producción y el VPS está apagado. Este documento queda como registro del plan y de lo aprendido; para operar el día a día usa [GUIA_DE_TRABAJO.md](../GUIA_DE_TRABAJO.md), que describe el estado real (verificado por SSH el 2026-10-23). Lo que acabó distinto del plan original:

- **Sí hay acceso público:** `https://bancasoma.online` por Cloudflare Tunnel (sección 9). La idea de «solo LAN, sin dominio ni túnel» se abandonó.
- **La infraestructura no se recreó en Dokploy:** Postgres, Evolution, Redis, n8n y `cloudflared` corren en `/opt/soma/docker-compose.yml` con nombres fijos. En Dokploy solo están backend y frontend.
- **Auto-deploy:** se implementó la opción A (runner self-hosted `soma-local`), con `needs` sobre el CI.
- **Respaldos:** restic diario a disco local + Backblaze B2 ([respaldo-y-restauracion.md](respaldo-y-restauracion.md)), no el `pg_dump` a 14 días.
- **IP:** no se puede reservar en el router (no lo controlamos). En su lugar el servidor se llama `soma-server` y se anuncia por mDNS como `soma-server.local` (Avahi), que sobrevive a los cambios de IP (sección 8).
- **Pendiente:** el monitor de notificaciones (sección 4.8) no se reinstaló.

- **Limpieza (2026-10-23):** se eliminaron del repo `scripts/vps-inventory.sh` (inventario del VPS, §3.1), `scripts/dokploy-deploy-poller.sh` (opción B de §2.4, nunca se usó) y `backend/n8n/registration_verification.json` (copia vieja del workflow, con nombres del VPS y secretos). Siguen en el historial de git. Las secciones que los citan quedan como registro.

Análisis original del 2026-10-13.

---

## 0. Alcance decidido

Decisión tomada: **todo corre en la LAN**. Sin dominio, sin túnel, sin TLS. La app Android
queda **fuera de alcance** — se da por perdida.

### «Red local» no significa «aislada»

El servidor **sigue necesitando internet saliente**, o la mitad del sistema no arranca:

| Para qué | Quién sale a internet |
| --- | --- |
| WhatsApp (notificaciones y recibos) | Evolution API, conexión saliente permanente |
| Builds y auto-deploy | Dokploy → GitHub, npm, Docker Hub |
| Fondos e íconos de la interfaz | El navegador del cliente → `transparenttextures.com`, `api.dicebear.com` |

Lo que desaparece es el acceso **entrante** desde internet, no el saliente.

### Qué sigue funcionando y qué se pierde

| | Estado en LAN |
| --- | --- |
| Web completa (admin y socios) | ✅ Funciona, desde cualquier dispositivo de la red |
| **WhatsApp: notificaciones** | ✅ Funciona. Evolution habla WhatsApp Web por conexión saliente |
| **WhatsApp: verificación de cédula** | ✅ Funciona. Evolution → n8n es red interna de Docker |
| **WhatsApp: pipeline de recibos** | ✅ Funciona. n8n → backend es red interna |
| Base de datos y datos históricos | ✅ Se migran completos |
| Comprobantes (imágenes) | ✅ Se migra el volumen |
| Crons de backup y monitor | ✅ Se reinstalan |
| **Acceso de socios desde sus casas** | ❌ **Se pierde.** Solo dentro de la LAN |
| **App Android instalada (0.3.1)** | ❌ **Se pierde.** Fuera de alcance por decisión |
| Auto-deploy por push a `dev` | ⚠️ Se rompe → reemplazado por un poller (§2.4) |
| HTTPS / certificados | ⚠️ No hay. HTTP plano en la LAN (§2.3) |
| `/descargar` y `/api/mobile-release` | ⚠️ Quedan inertes. No molestan, no se tocan |

### Cambios de código que exige el modo LAN

**1. Cookie de sesión sobre HTTP — ya resuelto.** Era un bloqueador silencioso: ambos
emisores de `soma_session` usaban `secure: process.env.NODE_ENV === 'production'`, y un
navegador **descarta** una cookie `Secure` que llega por HTTP (una IP `192.168.x.x` o
`soma.lan` no es "secure context"; solo `localhost` lo es). El síntoma habría sido
desconcertante: el login responde 200 con éxito, la cookie nunca se guarda, y el middleware
rebota al login en bucle **sin ningún error en pantalla ni en los logs**.

Resuelto con `frontend/src/lib/sessionCookie.ts`: un helper compartido por
`api/auth/login/route.ts` y `lib/mobileSession.ts`, con el flag gobernado por env.
**En el servidor LAN hay que setear `SESSION_COOKIE_SECURE=false`.** Sin la var, el
comportamiento es idéntico al anterior, así que no afecta a ningún despliegue con HTTPS.

**2. App Android, si algún día se quiere recuperar.** No basta con recompilar apuntando
`EXPO_PUBLIC_API_URL` al host local: `mobile/src/updates.ts:30` tiene el dominio
**hardcodeado sin variable**, así que ese archivo también habría que cambiarlo. Nada de
esto es necesario ahora; queda anotado para no redescubrirlo.

### El precio de no tener TLS

Sin HTTPS, la cookie de sesión y las credenciales del login **viajan en claro por la red
local**. Cualquiera con acceso a esa red (incluido el WiFi de invitados, si comparte
segmento) puede capturarlas. Es aceptable en una red de confianza y controlada; conviene
al menos:

- WiFi con WPA2/WPA3 y contraseña no compartida con visitantes.
- Los paneles de administración (Dokploy, n8n, Evolution Manager) **solo** en la LAN —
  que es gratis ahora, y cierra el hallazgo de seguridad #7 del vault.
- Si más adelante quieres TLS sin dominio público: `mkcert` genera una CA local, pero hay
  que instalar su certificado raíz **en cada dispositivo** que vaya a entrar.

### Riesgos de alojar en casa

Esto pasa de un datacenter a una casa, para el sistema que maneja el dinero de una caja de
ahorro comunitaria. Vale decidirlo con los ojos abiertos:

| Riesgo | Mitigación mínima |
| --- | --- |
| Corte de luz | UPS que alcance para un apagado ordenado; `restart: unless-stopped` |
| Caída del ISP | Sin internet no hay WhatsApp (la web en LAN sigue) |
| Falla de disco | El backup diario **tiene** que salir de la máquina (§5.4) |
| Robo / incendio | Disco cifrado (LUKS) + copia externa cifrada |
| Nadie de guardia | Instalar el monitor de notificaciones (§4.8) |

---

## 1. Inventario: qué hay que mover

### 1.1 Servicios en Dokploy (8)

| Servicio | Tipo | Qué contiene | ¿Migrar? |
| --- | --- | --- | --- |
| `soma-backend` | App (GitHub `dev`, `/backend`) | NestJS, sin estado | Recrear desde Git |
| `soma-frontend` | App (GitHub `dev`, `/frontend`) | Next.js, sin estado | Recrear desde Git |
| `soma-postgres` | DB nativa | **`SOMAdb` — datos financieros reales** | `pg_dump` obligatorio |
| `evolution-postgres` | DB nativa | `evolution_db` — sesión/instancia WhatsApp | `pg_dump` |
| `n8n-postgres` | DB nativa | DB de n8n — workflows y credenciales | `pg_dump` + clave (§1.3) |
| `evolution-redis` | DB nativa | Caché de Evolution | **Descartable**, se recrea vacío |
| `evolution-api` | App (imagen Docker) | Gateway WhatsApp | Recrear + restaurar DB |
| `n8n` | App (imagen Docker) | Automatización | Recrear + importar workflows |

El inventario ya se corrió (2026-10-13) y **`SECRETS_VAULT.md` tiene ahora el mapa completo
de nombres internos Swarm → servicio**, que es el insumo principal: los nombres que genera
Dokploy son aleatorios y no se parecen al servicio (el backend es
`app-index-digital-driver-zv1w89`, el frontend `app-connect-virtual-alarm-o13yau`).

⚠️ **Trampa confirmada con el Redis de Evolution.** Hay dos: Evolution usa de verdad
`evolution-redis-nopass` (`redis:7-alpine`, **sin password**), mientras que
`redis-calculate-bluetooth-bandwidth-9keccg` — el que el vault viejo señalaba como «el»
Redis de Evolution — quedó **huérfano**. Recrear el equivocado en el servidor nuevo deja a
Evolution sin caché apuntando a un host inexistente.

### 1.2 Estado persistente fuera de Postgres

- **Volumen de comprobantes:** host `/var/lib/soma/receipts` → contenedor
  `/app/storage/receipts` (`RECEIPTS_STORAGE_PATH`). Contiene las imágenes de los
  comprobantes recibidos por WhatsApp y `mobile-releases/` con los APK + `android.json`.
  **Las imágenes de comprobantes sí importan** (son el respaldo documental de pagos
  reales); los APK ya no, pero copiar todo es más simple que filtrar.
- **Crons del host** en `/root/backups/`:
  - `0 3 * * *` → `soma_backup.sh` (pg_dump diario de `SOMAdb`, retención 14 días)
  - `*/30 * * * *` → `soma_monitor.sh` — **obsoleto**: la migración
    `1788000000000_receipt-messaging-reliability` lo reemplaza por
    `scripts/soma-monitor.sh` (antes `backend/scripts/monitor-receipts-messages.sh`). Instalar el nuevo, no copiar el viejo.
- **Certificados Traefik:** no aplican, no habrá TLS.
- **Workflows de n8n:** exportar a JSON aparte del dump (§3.3).

### 1.3 El detalle que rompe la migración de n8n

`N8N_ENCRYPTION_KEY` **no está en el vault**. n8n cifra con esa clave las credenciales
guardadas (API key de Evolution, acceso a `SOMAdb`, secreto del webhook de recibos). Si
restauras su base en una instalación con otra clave, los workflows aparecen pero **sus
credenciales quedan ilegibles** y todo el flujo de WhatsApp muere con errores de
descifrado confusos.

Leerla del contenedor viejo **antes** de apagar nada y setearla idéntica en el nuevo. El
script de §3.1 la captura.

### 1.4 Variables de entorno — matriz completa

Inventario extraído del código (`grep process.env`), no de la documentación.

**`soma-backend`** (18 variables):

| Variable | Notas para el destino LAN |
| --- | --- |
| `PORT` | **`3001`** en prod. El default del código y `.env.example` dicen `5000` — no te guíes por ahí: `frontend/src/lib/backendFetch.ts:4` y el healthcheck asumen `3001` |
| `DB_HOST` `DB_PORT` `DB_USER` `DB_PASSWORD` `DB_NAME` | `DB_HOST` **cambia**: nombre interno del nuevo servicio Postgres |
| `ADMIN_USERNAME` `ADMIN_PASSWORD_HASH` | Copiar el hash bcrypt tal cual, no re-generar |
| `JWT_SECRET` | Copiar idéntico, o **se invalidan todas las sesiones activas** |
| `EVOLUTION_API_URL` `EVOLUTION_API_KEY` `EVOLUTION_INSTANCE_NAME` | La URL **cambia** al nombre interno del nuevo servicio Evolution |
| `WHATSAPP_RECEIPT_WEBHOOK_SECRET` | **Falta en el vault.** Debe coincidir con el header que manda el nodo de n8n |
| `ADMIN_WHATSAPP_PHONE` | **Falta en el vault.** Destino de las alertas operativas |
| `CORS_ORIGIN` | **Falta en el vault.** En LAN: `http://soma.lan` |
| `RECEIPTS_STORAGE_PATH` | `/app/storage/receipts`, con el volumen montado igual |
| `MOBILE_RELEASES_PATH` | Opcional; si se omite usa `RECEIPTS_STORAGE_PATH/mobile-releases` |

**`soma-frontend`**:

| Variable | Valor en LAN |
| --- | --- |
| `BACKEND_URL` | `http://<servicio-backend-interno>:3001` |
| `NODE_ENV` | `production` (lo pone Next.js) |
| **`SESSION_COOKIE_SECURE`** | **`false`** — nuevo, obligatorio sin TLS (§0) |

**`n8n`** — además de lo que capture el inventario:

| Variable | Valor en LAN |
| --- | --- |
| `N8N_ENCRYPTION_KEY` | Idéntica a la del VPS (§1.3) |
| **`N8N_SECURE_COOKIE`** | **`false`** — n8n también usa cookie `Secure` por defecto y su login queda inaccesible por HTTP sin esto |
| `WEBHOOK_URL` | `http://n8n.lan/` |

**`evolution-api`**: capturar su env completo con §3.1 — incluye
`DATABASE_CONNECTION_URI`, `CACHE_REDIS_URI` y `AUTHENTICATION_API_KEY`, y todas las URL
internas cambian.

### 1.5 Cosas que NO son de SOMA y hay que decidir aparte

- **Hay al menos dos aplicaciones ajenas más corriendo en ese VPS**, por docker-compose
  fuera de Dokploy — el vault viejo decía que lo único ajeno era un resource pack de
  Minecraft, y **era falso**:

  | Proyecto | Contenedores |
  | --- | --- |
  | `uti-rag-zw5smn` | `fastapi`, `frontend`, `celery_worker`, `redis` |
  | `expoflores-app-qecgin` | `frontend`, `backend`, `db` |
  | `baktest-pg` | contenedor suelto de Postgres |

  **Dar de baja el VPS no es solo apagar SOMA.** Hay que decidir qué pasa con esos dos
  proyectos antes de cancelarlo. Esta migración no los cubre.
- **Respaldos de env en texto plano en `/root`** del VPS (`backend-env.json`,
  `evolution-env.json`, `n8n-env.json`, `frontend-env.json`): contienen secretos. Borrarlos
  o moverlos fuera del servidor.
- **Keystore Android** en `~/.local/share/soma/mobile-signing/` (máquina de desarrollo, no
  el servidor). Aunque el APK quede fuera de alcance, **respáldalo cifrado**: es lo único
  que permitiría volver a publicar una actualización compatible si algún día se retoma.
- **GitHub App de Dokploy**: atada a la instalación del VPS viejo, y en LAN ya no sirve
  (§2.4). No hay que reinstalarla.

---

## 2. La máquina destino y la red

Dokploy necesita **Linux con Docker Swarm** — no corre en Windows ni macOS. Si el PC tiene
Windows, instalar Linux nativo; WSL2 no es apto para un servicio permanente.

### 2.1 Hardware

| Recurso | Mínimo | Recomendado | Por qué |
| --- | --- | --- | --- |
| OS | Ubuntu 22.04/24.04 LTS | Ubuntu 24.04 LTS | Lo que Dokploy soporta |
| RAM | 4 GB | 8 GB | 3 Postgres + Redis + n8n + 2 builds Nixpacks |
| Disco | 40 GB SSD | 100 GB+ SSD | Imágenes Docker, 14 días de dumps, comprobantes |
| CPU | 2 núcleos | 4 núcleos | Los builds de Next.js son el pico |
| Red | Ethernet por cable | + UPS | WiFi añade un modo de falla innecesario |

### 2.2 Preparación del host

```bash
sudo timedatectl set-timezone America/Guayaquil
sudo apt update && sudo apt upgrade -y
curl -sSL https://dokploy.com/install.sh | sudo sh
```

**Instalado y verificado el 2026-10-13 sobre Ubuntu 26.04 LTS (`resolute`)** — Dokploy
v0.30.8, Docker 29.9.0, Swarm activo. El instalador **no comprueba la versión de Ubuntu**
(solo que sea Linux, no macOS, no dentro de un contenedor, y que los puertos 80/443/3000
estén libres), así que no hace falta degradar a 24.04.

⚠️ **Pero su instalador falla en Ubuntu 26.04 por una razón distinta:** fija una versión
exacta de Docker (`28.5.0`) que no está publicada para `resolute` — el repo solo tiene
29.x. El script aborta con `ERROR: '28.5.0' not found amongst apt-cache madison results`,
deja Docker sin instalar y luego muere en `docker: not found / Failed to initialize Docker
Swarm`. Además deja los paquetes **retenidos** (`apt-mark hold`), lo que bloquea un intento
posterior. La salida es instalar Docker a mano y volver a correr el instalador, que al
detectar Docker presente se salta ese paso:

```bash
sudo apt-mark unhold docker-ce docker-ce-cli docker-ce-rootless-extras
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo sh /tmp/dokploy-install.sh   # ahora sí completa
```

**Disco:** si instalaste Ubuntu Server con particionado guiado LVM, revisa `df -h /` antes
de seguir. El instalador asigna solo ~100 GB al volumen raíz y deja el resto del disco sin
asignar (pasó acá: 100 GB de un disco de 1 TB). Se arregla en caliente, sin reiniciar y sin
riesgo para los datos:

```bash
sudo lvextend -l +100%FREE /dev/ubuntu-vg/ubuntu-lv
sudo resize2fs /dev/ubuntu-vg/ubuntu-lv
```

La zona horaria no cambia la lógica financiera — el código usa `Intl.DateTimeFormat` con
`timeZone: 'America/Guayaquil'` explícito — pero alinea los crons del host (el backup de
las 3am) y evita confusión al leer logs.

### 2.3 Direccionamiento y nombres en la LAN

**IP fija, no DHCP dinámico.** Reservar la IP del servidor por MAC en el router, o fijarla
con netplan. Si la IP baila, todos los clientes pierden el acceso.

Dokploy/Traefik enruta por cabecera `Host`, así que conviene usar nombres y no `IP:puerto`:

| Nombre | Servicio | Acceso |
| --- | --- | --- |
| `soma.lan` | frontend | Todos los dispositivos de la red |
| `dokploy.lan` | panel Dokploy | Solo el admin |
| `n8n.lan` | n8n | Solo el admin |
| `evolution.lan` | Evolution Manager | Solo el admin |

Usar `.lan` (o `home.arpa`, el sufijo que RFC 8375 reserva para redes domésticas).
**Evitar `.local`**: está reservado para mDNS y da problemas intermitentes.

Resolución de nombres, de mejor a peor:

1. **Entrada DNS en el router** — un solo lugar, todos los dispositivos. La mejor opción si
   tu router lo soporta (suele estar en DHCP/DNS estático).
2. **`dnsmasq` en el propio servidor**, anunciado como DNS de la red por DHCP.
3. **Archivo `hosts` por dispositivo** — funciona, pero hay que mantener N dispositivos y
   en teléfonos es incómodo. Sirve para arrancar.

En Dokploy, añadir el dominio a cada aplicación con **certificado / HTTPS en «none»**.

### 2.4 El auto-deploy se rompe — y cómo se reemplaza

La integración GitHub App de Dokploy funciona porque GitHub hace un POST **entrante** al
panel en cada push. En la LAN ese webhook no puede llegar: **los push a `dev` dejan de
desplegarse solos**.

La clave para resolverlo: cualquier mecanismo sirve mientras la conexión sea **saliente**
desde el servidor. Hay dos caminos, y conviene elegir uno solo (los dos juntos disparan el
deploy dos veces).

#### Opción A — Runner self-hosted de GitHub Actions ✅ recomendada

Un runner de GitHub Actions instalado en el PC se conecta **saliente** a GitHub y se queda
esperando trabajo. GitHub le entrega el job por esa misma conexión: no hace falta ningún
puerto abierto, ni dominio, ni túnel.

Es mejor que el poller por tres razones concretas:

1. **Es instantáneo y por evento**, no cada N minutos.
2. **Permite condicionar el deploy a que CI pase.** Hoy Dokploy despliega directo del push
   **sin ningún gate** — un commit que rompe el build llega a producción igual. Con el
   runner, el job de deploy lleva `needs: [backend, frontend]` y un CI rojo simplemente no
   despliega. Esto es una mejora real sobre la configuración actual, no solo un reemplazo.
3. **Los logs del deploy quedan en la UI de GitHub**, junto al resto del CI.

GitHub desaconseja runners self-hosted en repos **públicos** (un PR desde un fork podría
ejecutar código arbitrario en tu máquina). `Projecto-SOMA` es **privado**, así que ese
riesgo no aplica.

Instalación (en el PC servidor, con un usuario **sin** privilegios de root):

```bash
# GitHub -> repo -> Settings -> Actions -> Runners -> New self-hosted runner
# Copiar los comandos que muestra ahí (incluyen el token de registro, que caduca).
# Al configurarlo, asignarle la etiqueta: soma-local
sudo ./svc.sh install    # que arranque solo con el sistema
sudo ./svc.sh start
```

Job a añadir en `.github/workflows/ci.yml` **una vez que el runner esté registrado** (antes
no: un job apuntando a un runner inexistente queda encolado para siempre en cada push):

```yaml
  deploy:
    name: Deploy (servidor local)
    needs: [backend, frontend]
    if: github.event_name == 'push' && github.ref == 'refs/heads/dev'
    runs-on: [self-hosted, soma-local]
    steps:
      - name: Disparar el redeploy en Dokploy
        env:
          BACKEND: ${{ secrets.DOKPLOY_WEBHOOK_BACKEND }}
          FRONTEND: ${{ secrets.DOKPLOY_WEBHOOK_FRONTEND }}
        run: |
          curl -fsS --max-time 30 -X POST "$BACKEND"
          curl -fsS --max-time 30 -X POST "$FRONTEND"
```

`mobile` queda fuera de `needs` a propósito: el APK está fuera de alcance y su fallo no
debe bloquear el despliegue de la web. Los dos webhooks se copian de Dokploy → servicio →
Deployments → Webhook URL, y se guardan como **secrets del repo** (son URL locales, pero
quien las tenga puede disparar un deploy).

#### Opción B — Poller por cron (fallback)

Si no quieres un runner en la máquina, **`scripts/dokploy-deploy-poller.sh`** invierte la
dirección igual: consulta GitHub con `git ls-remote` y, al ver un commit nuevo en `dev`,
dispara los webhooks locales de Dokploy.

```bash
install -m 700 -d /root/soma-deploy
install -m 700 scripts/dokploy-deploy-poller.sh /root/soma-deploy/
# Crear /root/soma-deploy/poller.conf (chmod 600) con REPO_URL, BRANCH y los dos WEBHOOK_*
/root/soma-deploy/dokploy-deploy-poller.sh --status   # probar sin desplegar
```

```cron
*/2 * * * * /root/soma-deploy/dokploy-deploy-poller.sh >> /root/soma-deploy/poller.log 2>&1
```

Si un disparo falla, **no** registra el SHA: reintenta en el siguiente ciclo en vez de dar
por desplegado un commit que nunca se construyó. No tiene gate de CI: despliega lo que haya
en `dev`, igual que Dokploy hoy.

En ambos casos, disparar el build no acredita que terminó: verificar en el panel.

---

## 3. Pre-flight: antes del día del corte

Nada de esto interrumpe el servicio. Hazlo con días de anticipación.

### 3.1 Capturar el estado real del VPS

La documentación está desincronizada: el vault dice «28 migraciones» y hoy hay **50**
archivos en `backend/migrations/`. No migres contra los papeles.

```bash
scp scripts/vps-inventory.sh root@147.93.179.98:/root/
ssh root@147.93.179.98 'bash /root/vps-inventory.sh'
```

Escribe 10 archivos en `/root/soma-migration/`: servicios Swarm, contenedores, volúmenes,
redes, env completos de los 8 servicios, healthchecks, versiones de Node, las 3 bases con
tamaños, `pgmigrations`, conteos de negocio, crontab, SHA-256 de los APK y qué más vive en
ese VPS.

> **La salida contiene todos los secretos en texto plano.** Nunca la commitees. Tráela por
> `scp`, úsala para llenar los huecos del vault, y borra `/root/soma-migration/` del VPS.

### 3.2 Actualizar `SECRETS_VAULT.md`

Con esa salida, agregar lo que falta: `N8N_ENCRYPTION_KEY`,
`WHATSAPP_RECEIPT_WEBHOOK_SECRET`, `ADMIN_WHATSAPP_PHONE`, `CORS_ORIGIN`, y el env completo
de `evolution-api` y `n8n`. Corregir el conteo de migraciones. Es el insumo de todo el
runbook.

### 3.3 Exportar los workflows de n8n

```bash
docker exec <contenedor-n8n> n8n export:workflow --all --output=/tmp/n8n-workflows.json
docker cp <contenedor-n8n>:/tmp/n8n-workflows.json ./n8n-workflows-backup.json
```

Respaldo legible, independiente del dump y de la clave de cifrado. **Contiene secretos**:
fuera de Git, permisos privados.

### 3.4 Ensayo en seco (el paso que evita sorpresas)

Monta el stack completo en el PC nuevo con un dump **reciente pero no final**, **sin
vincular WhatsApp**. Objetivo: que el día del corte no descubras un problema de
plataforma.

Qué verificar, específicamente:

- **Deps nativas en Node 20 linux real.** `sharp`, `bcrypt` y `pg` tienen que cargar
  dentro del contenedor. Los tests locales usan los binarios de tu máquina Windows y **no**
  atrapan un desajuste de plataforma — esto ya rompió producción una vez (`sharp` ≥0.35
  exige Node ≥20.9; en Node 18 el backend entra en crash-loop).
- Que los `nixpacks.toml` tomen efecto (`node -v` → 20.x en ambos contenedores).
- `npm run migrate:up:prod` → *"No migrations to run!"* si el dump estaba al día.
- **Login por HTTP con `SESSION_COOKIE_SECURE=false`.** Es el cambio nuevo: verifica que
  la cookie `soma_session` se guarda y que no rebota al login. Probar desde **otro
  dispositivo** de la red, no solo desde el servidor (`localhost` es secure context y
  enmascara el problema).
- Login de n8n por HTTP (requiere `N8N_SECURE_COOKIE=false`).
- Resolución de `soma.lan` desde un teléfono y un PC de la red.
- Que los montos cuadren contra el VPS viejo en una pantalla de dinero real (Caja de un
  grupo, matriz anual), no solo que la app abra.

---

## 4. Runbook del corte

Elegir una ventana de baja actividad. Avisar a los socios — y recordarles que a partir de
ahí **solo se entra desde la red local**. El cron de avisos corre a las **09:00 Ecuador**:
evita esa franja.

### 4.1 Congelar escrituras

Avisar que el sistema entra en mantenimiento. En el Dokploy viejo, **detener
`soma-backend` y `soma-frontend`**.

Detenerlos (no matarlos) importa: `main.ts:45` llama `enableShutdownHooks()` y
`NotificationQueueService` usa `OnApplicationShutdown` para terminar el envío de WhatsApp
en curso antes de morir. Un `kill -9` deja un mensaje ya entregado por Evolution con su
`notification_logs` sin pasar a `sent`.

Dejar Postgres, Evolution y n8n **corriendo** por ahora.

### 4.2 Dump final de las tres bases

```bash
mkdir -p /root/soma-migration/dumps && cd /root/soma-migration/dumps
docker exec <soma-postgres>      pg_dump -U nixjosue  -Fc SOMAdb        > SOMAdb.dump
docker exec <evolution-postgres> pg_dump -U evolution -Fc evolution_db  > evolution_db.dump
docker exec <n8n-postgres>       pg_dump -U n8n       -Fc n8n           > n8n.dump
sha256sum *.dump > SHA256SUMS
ls -lh
```

Formato `-Fc` para restaurar con `pg_restore`. **Verificar que los tres tengan tamaño
razonable** — un dump de 0 bytes por usuario equivocado es un fallo silencioso clásico.

`evolution-redis` no se respalda: es caché y se regenera.

### 4.3 Copiar el volumen de comprobantes

Desde el PC nuevo:

```bash
rsync -avz --progress root@147.93.179.98:/var/lib/soma/receipts/ /var/lib/soma/receipts/
find /var/lib/soma/receipts -type f | wc -l    # comparar con el inventario (08-*.txt)
```

### 4.4 Traer dumps y restaurar

```bash
scp -r root@147.93.179.98:/root/soma-migration/dumps ./
sha256sum -c dumps/SHA256SUMS
```

Con los servicios Postgres del nuevo Dokploy ya creados (mismos usuarios y passwords del
vault):

```bash
cat dumps/SOMAdb.dump | docker exec -i <nuevo-soma-postgres> \
  pg_restore -U nixjosue -d SOMAdb --clean --if-exists --no-owner
```

Repetir con `evolution_db` y `n8n`. **Leer la salida de verdad**: `pg_restore` reporta
errores sin abortar.

### 4.5 Configurar los servicios en el nuevo Dokploy

Crear proyecto `SOMA`, environment `production`, los 8 servicios. Para los dos de
aplicación: GitHub, rama `dev`, directorios `/backend` y `/frontend`.

Cargar los env de §1.4 **ajustando los hosts internos** (`DB_HOST`, `BACKEND_URL`,
`EVOLUTION_API_URL`, `DATABASE_CONNECTION_URI`, `CACHE_REDIS_URI`) a los nombres nuevos.
Copiar idénticos `JWT_SECRET`, `ADMIN_PASSWORD_HASH`, `N8N_ENCRYPTION_KEY` y
`WHATSAPP_RECEIPT_WEBHOOK_SECRET`. **No olvidar los dos flags nuevos del modo LAN:**
`SESSION_COOKIE_SECURE=false` (frontend) y `N8N_SECURE_COOKIE=false` (n8n).

Añadir los dominios de §2.3 con HTTPS en «none».

**No olvidar el healthcheck del backend.** En el VPS viejo se guardó **por la API de
Dokploy, no por la UI**, así que es lo más fácil de perder. En Swarm Settings de
`soma-backend`:

- Health check: `node -e "...GET http://127.0.0.1:3001/health..."` — el contenedor no trae
  `curl` ni `wget`, solo `node`
- Interval 30s · Timeout 10s · StartPeriod 45s · Retries 3
- Update config: **`Order: start-first`** + **`FailureAction: rollback`**

Eso es lo que impide que un deploy roto deje sin servicio: Swarm no quita el task viejo
hasta que el nuevo pase `/health` (que hace un `SELECT 1` real contra Postgres).

Montar el volumen `/var/lib/soma/receipts` → `/app/storage/receipts` en `soma-backend`.

### 4.6 Levantar y migrar el esquema

Orden: Postgres y Redis → Evolution y n8n → backend → frontend.

```bash
npm run migrate:up:prod   # dentro del contenedor del backend
```

Compila las migraciones `.ts` a JS al vuelo (el contenedor no tiene `ts-node`). Con un dump
al día debe responder *"No migrations to run!"*.

```bash
docker inspect --format '{{.State.Health.Status}}' <contenedor-backend>   # → healthy
```

### 4.7 Vincular WhatsApp — **punto de no retorno**

> ## ⚠️ No hace falta escanear el QR para robarle la sesión a producción
>
> **Descubierto en el ensayo del 2026-10-13, por poco.** Evolution corre con
> `DATABASE_ENABLED=true` y `DATABASE_SAVE_DATA_INSTANCE=true`, así que **las credenciales
> de la sesión de WhatsApp viven dentro de `evolution_db`**, no solo en el volumen de
> instancias. Consecuencia: en cuanto restauras ese dump y **arrancas `evolution-api`, se
> reconecta solo** — sin QR, sin que nadie haga nada — y le quita la sesión al VPS, que es
> el que está atendiendo a los socios.
>
> En el ensayo la instancia pasó a `state: "connecting"` a los segundos de levantar el
> contenedor. Se detuvo antes de que completara y producción siguió en `open`, pero por
> poco margen.
>
> **Por eso `evolution-api` está detrás de un `profile` de compose** y no arranca con un
> `docker compose up -d` normal ni al reiniciar el servidor:
>
> ```bash
> docker compose --profile whatsapp up -d   # el ÚNICO modo de levantarlo, a propósito
> ```
>
> Regla para el ensayo en seco: **restaurar `evolution_db` sí, arrancar `evolution-api`
> nunca** — hasta el día del corte.

Un número de WhatsApp admite **una sola sesión activa**. Al vincular el nuevo servidor, el
VPS viejo **se desconecta**. Después de este paso el rollback ya no es gratis.

Dado lo anterior, el orden del corte es: **primero apagar Evolution en el VPS**, y recién
entonces levantar el del servidor nuevo. Si los dos están vivos a la vez, se pelean la
sesión y el resultado es impredecible.

Antes de vincular, confirmar que Evolution arrancó con su DB restaurada y que la instancia
`SOMA` aparece.

1. **El QR probablemente no hace falta.** En el corte real (2026-10-13) Evolution levantó
   con la `evolution_db` restaurada y pasó a `open` **por sí solo en menos de 10 segundos**,
   sin escanear nada: la sesión viaja en el dump. Ten el teléfono a mano por si acaso, pero
   lo normal es que reconecte directo. Si hiciera falta: Manager en
   `http://192.168.0.196:8080/manager/` con la API key del vault → instancia **SOMA** →
   Conectar → escanear.
2. **Corregir el webhook de la instancia — esto SÍ hace falta siempre.** El dump lo trae
   apuntando al nombre interno del servidor viejo (`app-parse-neural-transmitter-lovj2v`),
   que en el destino no existe. Si no se corrige, los comprobantes entrantes y la
   verificación de cédula **se pierden en silencio**: Evolution recibe el mensaje y lo
   reenvía a un host inexistente, sin error visible en ninguna pantalla.

   ```bash
   curl -X POST "http://localhost:8080/webhook/set/SOMA" \
     -H "apikey: <EVOLUTION_API_KEY>" -H "Content-Type: application/json" \
     -d '{"webhook":{"enabled":true,"url":"http://n8n:5678/webhook/SOMA",
          "webhookByEvents":false,"webhookBase64":false,
          "events":["MESSAGES_UPSERT","MESSAGES_UPDATE"]}}'
   ```

   Verificar con `GET /webhook/find/SOMA` y comprobar que n8n responde desde Evolution:
   `docker exec evolution-api wget -qO- http://n8n:5678/healthz`.
3. Confirmar que el workflow de n8n siga **activo**.
4. **Corregir también las URL de los nodos DENTRO del flujo de n8n — esto se pasó por alto
   en el corte real y costó mensajes.** El dump trae los 8 nodos HTTP apuntando a los
   nombres internos del VPS (`app-index-digital-driver-zv1w89` para el backend y
   `app-bypass-cross-platform-firewall-2xp4ap` para Evolution), que en el destino no
   existen. Síntoma: n8n registra ejecuciones en error con `EAI_AGAIN` ("The DNS server
   returned an error") y **el flujo entero deja de funcionar sin ningún aviso**: comandos de
   texto como «Pendientes», verificación de cédula, recepción de comprobantes y acuses de
   entrega. En el corte del 2026-10-13 el comando «Pendientes» del día siguiente no
   respondió por esto.

   n8n ejecuta la versión activa guardada en `workflow_history`, así que hay que corregir
   **las dos tablas** (`workflow_entity` y `workflow_history`) y reiniciar n8n:

   ```sql
   UPDATE workflow_entity  SET nodes = replace(replace(nodes::text,
     'app-index-digital-driver-zv1w89','soma-backend-bzwric'),
     'app-bypass-cross-platform-firewall-2xp4ap','evolution-api')::json
     WHERE id = 'iRDPfCwytdD8sFgc';
   UPDATE workflow_history SET nodes = replace(replace(nodes::text,
     'app-index-digital-driver-zv1w89','soma-backend-bzwric'),
     'app-bypass-cross-platform-firewall-2xp4ap','evolution-api')::json
     WHERE "workflowId" = 'iRDPfCwytdD8sFgc';
   ```

   Verificar que no quede ninguna referencia (`nodes::text ~ 'zv1w89|2xp4ap'` debe dar 0) y
   que `docker exec n8n wget -qO- http://soma-backend-bzwric:3001/health` responda.

   ⚠️ **Tras el corte NO vuelvas a correr `resync.sh`**: restaura `n8n` desde el VPS y
   reintroduciría los nombres viejos.

4. Habilitar `MESSAGES_UPDATE` en Evolution, conservando la configuración existente — lo
   necesitan los acuses `delivered`/`read` del panel de notificaciones.

**Vincular WhatsApp antes de dejar el backend sirviendo tráfico.** Al arrancar (y cada
minuto), `recoverPending` de `NotificationQueueService` retoma las entregas pendientes de
`notification_deliveries` y, antes de repetir un envío interrumpido, consulta el historial
real de WhatsApp. Si Evolution no está conectado, esa comprobación no se resuelve bien y
los envíos acumulan intentos fallidos (a los 5 quedan en `review`).

### 4.8 Reinstalar crons y el poller

```cron
0 3 * * *    /root/backups/soma_backup.sh                >> /root/backups/backup.log 2>&1
*/10 * * * * /usr/local/sbin/soma-monitor  >/dev/null 2>&1
*/2 * * * *  /root/soma-deploy/dokploy-deploy-poller.sh  >> /root/soma-deploy/poller.log 2>&1
```

El del monitor es `scripts/soma-monitor.sh` del repo (antes
`backend/scripts/monitor-receipts-messages.sh`) — **reemplaza** al viejo `soma_monitor.sh`.
Ver `docs/respaldo-y-restauracion.md` → "Monitor del servidor".

Editar `soma_backup.sh` con el nombre de contenedor nuevo y **probarlo a mano una vez**, no
esperar a las 3am.

---

## 5. Verificación

No declares la migración terminada porque la página cargue.

### 5.1 Integridad de datos (antes de tocar nada más)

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

Comparar con los conteos que capturó el inventario (`06-somadb.txt`). `pgmigrations` debe
coincidir con la cantidad de archivos en `backend/migrations/` (**50** al 2026-10-13). Si
no coincide, **detente**: esa tabla ya derivó una vez y reconciliarla a mano es delicado.

Además, **cuadrar dinero** contra el sistema viejo: abre el mismo grupo en ambos y compara
recaudado del mes, liquidez y la matriz anual. Conteos iguales no prueban montos correctos.

### 5.2 Reloj simulado

El «Reloj Global» (`TimeService`) se persiste en `system_config` y **viaja con el dump**.
Confirmar que la instancia nueva **no** quedó en una fecha simulada de alguna prueba, o los
ciclos de facturación se calculan sobre una fecha falsa.

### 5.3 Funcional

- [ ] `http://soma.lan` resuelve y carga **desde otro dispositivo de la red** (no desde el
      servidor: `localhost` es secure context y oculta el problema de la cookie)
- [ ] Login de socio y de admin (5 clics en el logo) — y que **la sesión persista** al
      recargar: es la prueba de `SESSION_COOKIE_SECURE=false`
- [ ] Login de n8n por HTTP (prueba de `N8N_SECURE_COOKIE=false`)
- [ ] Resumen de un socio: ahorro, aportes, préstamos y cumplimiento con cifras correctas
- [ ] Imagen de un comprobante histórico se abre (prueba el volumen montado)
- [ ] WhatsApp de ida: mensaje de prueba desde el panel de notificaciones
- [ ] WhatsApp de vuelta: escribir «Mi cédula es: …» al número y recibir respuesta
      (valida Evolution → n8n → backend → Evolution completo)
- [ ] Pipeline de recibos: mandar una foto de comprobante y verla en «Revisar Pagos»
- [ ] Deploy: un commit a `dev` y comprobar que el poller lo detecta y Dokploy reconstruye

### 5.4 Backups fuera de la máquina

En un VPS el disco es de otro; en casa es tuyo, y el backup diario vive en el **mismo
disco** que la base. Eso no protege de la falla más probable. Antes de cerrar la migración:
copia **cifrada y externa** (otro disco + nube) de `/root/backups/*.sql.gz`, y **probar una
restauración** desde ahí.

---

## 6. Rollback

| Momento | Cómo volver |
| --- | --- |
| Antes de §4.7 (WhatsApp) | Gratis: re-levantar backend y frontend en el VPS. Nada se perdió |
| Después de §4.7 | Re-escanear el QR en el VPS viejo. Se pierde lo escrito en el server nuevo mientras estuvo activo |
| Después de días | Ya no hay rollback: migrar de vuelta con dump en sentido inverso |

**No des de baja el VPS por al menos 2 semanas.** Déjalo con backend y frontend detenidos
pero con sus bases intactas — es la red de seguridad real. Antes de cancelarlo, resolver
qué pasa con `/root/resourcepacks` (§1.5).

---

## 7. Resumen de riesgos

| # | Riesgo | Impacto | Mitigación |
| --- | --- | --- | --- |
| 1 | Cookie `Secure` sobre HTTP | Login en bucle, sin ningún error visible | `SESSION_COOKIE_SECURE=false` (§0) y probarlo desde otro dispositivo |
| 2 | `N8N_ENCRYPTION_KEY` perdida | Workflows sin credenciales legibles; WhatsApp muerto | Capturarla en §3.1 y setearla idéntica |
| 3 | Vault atrasado | Servicios mal configurados | Inventario real (§3.1) antes de migrar |
| 4 | Deps nativas (`sharp`) | Backend en crash-loop | Ensayo en seco en Node 20 linux (§3.4) |
| 5 | Healthcheck no recreado | Un deploy roto deja sin servicio | Configurarlo en §4.5 |
| 6 | `JWT_SECRET` distinto | Se cierran todas las sesiones | Copiar idéntico |
| 7 | Sesión WhatsApp única | Un solo intento limpio de corte | Vincular al final (§4.7) |
| 8 | `pgmigrations` inconsistente | Migraciones futuras fallan o se re-aplican | Verificar en §5.1 |
| 9 | Auto-deploy roto en LAN | Los push a `dev` no se despliegan | Poller (§2.4) |
| 10 | IP del servidor cambia | Todos los clientes pierden acceso | IP fija por reserva DHCP (§2.3) |
| 11 | Sin TLS en la LAN | Sesión y credenciales en claro en la red | Red de confianza, WPA2/3, paneles solo admin (§0) |
| 12 | Luz / ISP / disco en casa | Caída sin SLA | UPS, cable, backup externo (§5.4) |
| 13 | Reloj simulado heredado | Cálculos sobre fecha falsa | Verificar en §5.2 |

---

## 8. Si el servidor cambia de red o de IP (aprendido el 2026-10-15)

Al mover el equipo a otro router (de `192.168.0.x` a `192.168.1.x`) se rompieron cuatro
cosas, ninguna con un error evidente. Revisarlas todas:

1. **El equipo queda sin red si solo tiene WiFi configurado y esa red ya no existe.** La
   configuración de netplan lista únicamente la red WiFi que se puso al instalar. Hay que
   editarla desde la consola física (teclado + pantalla) y poner la red nueva. Este
   portátil (Dell Inspiron 14-3467) **no detecta ningún puerto ethernet**, así que el WiFi
   es la única vía. Para encontrar el servidor después, buscar por su MAC en la tabla ARP
   (`arp -a`) o barrer el puerto 22 de la subred.
2. **Traefik responde 404.** El dominio del frontend en Dokploy es la IP del servidor
   (`Host(...)`). Hay que cambiarlo en Dokploy → servicio → Domains, o en la base
   (`UPDATE domain SET host = '<ip>'`) **y** en `/etc/dokploy/traefik/dynamic/*.yml`.
   Si solo se corrige el archivo, el siguiente despliegue lo regenera con la IP vieja.
3. **Los contenedores dejan de resolver nombres externos** (`getaddrinfo github.com:
   Temporary failure in name resolution`): el DNS interno de Docker guarda el servidor DNS
   de la red en la que arrancó el contenedor. Síntoma: los despliegues fallan al clonar
   desde GitHub, aunque el host sí llega. Solución: reiniciar los servicios
   (`docker service update --force <servicio>`, con `start-first` no hay corte). Para que no
   se repita se fijó `/etc/docker/daemon.json` con `{"dns": ["1.1.1.1","8.8.8.8"]}`, que
   aplica al reiniciar el demonio o el equipo.
4. **`CORS_ORIGIN` queda con la IP vieja.** Dokploy **guarda las variables de entorno
   cifradas** (`enc:v1:...`), así que no se pueden editar por SQL: hay que hacerlo en el
   panel (Environment). Hoy no afecta, porque el frontend llama al backend desde el
   servidor, pero conviene dejarlo coherente.

**Volvió a pasar (detectado el 2026-10-23):** sin cambiar de router, el DHCP le dio `192.168.1.9` en lugar de `192.168.1.46`. La web pública siguió funcionando gracias al túnel; lo que quedó roto fue la entrada por IP en la LAN (punto 2: el dominio en Dokploy sigue en `192.168.1.46`). El acceso por llave desde la máquina de desarrollo también se había perdido porque esa máquina se reinstaló sin su `~/.ssh/id_rsa`; se generó una llave `id_ed25519` nueva y se autorizó.

**Solución adoptada (2026-10-23):** como el router no es nuestro, en vez de reservar la IP el servidor se renombró a `soma-server` y anuncia `soma-server.local` por mDNS (Avahi, solo en `wlp1s0`). El dominio del frontend en Dokploy se cambió a `soma-server.local`, en la base **y** en `/etc/dokploy/traefik/dynamic/soma-frontend-ddjwy1.yml`; redesplegar no reescribe ese archivo, solo editarlo desde el panel.

Si algún día se tiene acceso al router, **reservar una IP fija** para el servidor (por su MAC) evita repetir todo esto
cada vez que el router reparta direcciones de nuevo.

---

## 9. Acceso público por Cloudflare Tunnel (desde 2026-10-15)

La web sale a internet por `https://bancasoma.online` mediante un túnel de Cloudflare, sin
abrir puertos ni depender de la IP del servidor. Esto resuelve el problema de las IP de la
sección 8: el túnel lo abre el propio servidor (conexión saliente) y se reconecta solo al
cambiar de red.

- **Dominio:** `bancasoma.online`, registrado en Namecheap con los nameservers de
  Cloudflare. Su zona gratuita proporciona el certificado HTTPS (Universal SSL).
- **Túnel `soma-local`:** contenedor `cloudflared` en `/opt/soma/docker-compose.yml`, en la
  red `dokploy-network`. El token vive en `/opt/soma/cloudflared.env` (permisos 600), **no
  en el compose ni en Git**.
- **Ruta publicada:** `bancasoma.online` → `http://soma-frontend-ddjwy1:3000`. Usa el
  nombre interno del servicio, así que no pasa por Traefik ni depende del `Host` ni de la IP.
- **Solo se publica la web.** Dokploy, n8n y Evolution no tienen registro DNS público y
  siguen únicamente en la red local.
- **Certificado nuevo:** en un dominio recién activado el handshake TLS falla
  (`SEC_E_ILLEGAL_MESSAGE`) hasta que Cloudflare emite el certificado; tarda de minutos a
  un par de horas. No es un error de la configuración.
- **Con HTTPS ya no hace falta `SESSION_COOKIE_SECURE=false`.** Dejarla en `false` solo es
  necesario si además se entra por `http://<ip>` en la red local; sin ella, esa vía deja de
  guardar la sesión.
- **Activar «Always Use HTTPS»** en Cloudflare (SSL/TLS → Edge Certificates): sin eso,
  `http://bancasoma.online` responde 200 en claro en vez de redirigir.
- La app Android sigue apuntando a `bancasoma.site` (escrito en `mobile/src/updates.ts` y en
  `apiOrigin`), por lo que no funciona con este dominio sin recompilarla.
