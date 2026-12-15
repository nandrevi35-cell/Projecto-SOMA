# Respaldo y restauración de SOMA

Respaldo diario y completo del servidor que sostiene a SOMA. Sin credenciales en este
archivo: la clave de cifrado vive en `Vital/SECRETS_VAULT.md` (local, ignorado por git) y debe tener
una copia en un gestor de contraseñas.

## Qué se respalda

Todo lo necesario para reconstruir SOMA desde cero en otra máquina, **cifrado con restic
(AES-256) antes de salir del servidor**:

| Qué | De dónde |
| --- | --- |
| Las 4 bases Postgres: `SOMAdb`, `evolution_db`, `n8n` y la de Dokploy | `pg_dump -Fc` |
| Imágenes de comprobantes (y APK publicados) | `/var/lib/soma/receipts` |
| Configuración de Dokploy: Traefik, aplicaciones, llaves SSH | `/etc/dokploy` |
| Infraestructura (compose) y **token del túnel** de Cloudflare | `/opt/soma` |
| Datos de n8n y de Evolution, workflows de n8n en JSON legible | volúmenes Docker |
| **Variables de entorno reales** de cada contenedor | `secretos/entorno-de-contenedores.txt` |
| **Los 2 Docker secrets de Dokploy** | `secretos/docker-secret_*` |
| Definición de cada servicio de Swarm (healthcheck, `start-first`, rollback) | `swarm/service_*.json` |
| Red (netplan), systemd, cron, scripts propios, `daemon.json` | archivos del sistema |

Dos cosas que no son obvias y por las que existe esta sección:

- **Dokploy guarda las variables de entorno cifradas** (`enc:v1:...`). Su base de datos
  respaldada sola no permite leerlas en otra instalación. Por eso se guarda además el
  entorno real de los contenedores, en claro dentro del respaldo cifrado.
- **Los Docker secrets de Dokploy no se pueden leer con `docker secret`.** Se leen desde
  dentro del contenedor (`/run/secrets`) y se incluyen en el respaldo.

**No se respalda:** el código (está en GitHub), las imágenes Docker (se reconstruyen), los
logs, ni la caché de Redis. Tampoco la carpeta `Vital/` (vault, firma Android, llave SSH), que vive en tu PC: la respaldas tú aparte.

## Cuándo y cuánto

- **Todos los días a las 03:00** (hora de Ecuador): `/usr/local/sbin/soma-backup`
  (fuente en `scripts/soma-backup.sh`).
- **Historial: 14 copias diarias y una por mes de los últimos 6 meses** (`KEEP_DAILY=14`,
  `KEEP_MONTHLY=6`, se pueden cambiar en el cron). Hasta el 2026-10-24 se guardaba una sola
  copia: si un error borraba o corrompía datos y nadie lo notaba antes de las 03:00, el
  respaldo de esa noche sustituía a la única copia buena. La deduplicación guarda solo lo
  que cambia, así que el historial apenas ocupa más.
- Las copias viejas solo se podan **después** de que la nueva se creó y pasó `restic check`
  y una comprobación de que trae `SOMAdb.dump`. Un respaldo fallido nunca deja sin copia.
- **Tamaño:** 464 MiB de datos ocupan unos 125 MiB cifrados y comprimidos.
- Además queda una copia rápida de los dumps en `/root/backups/latest` (se reescribe a diario).

**Comprobar que funciona:**

```bash
sudo cat /var/lib/soma-backup/last_status.json      # {"ok":true,...}
sudo tail -20 /var/log/soma-backup.log
sudo RESTIC_PASSWORD_FILE=/etc/soma-backup/restic.pass restic -r /var/backups/soma-restic snapshots
```

Si `ok` es `false` o la fecha tiene más de un día, el respaldo no está corriendo.

## Destino remoto (fuera de la máquina)

El repositorio local vive en el **mismo disco** que la base: no protege de la falla más
probable. Para eso existe el destino remoto, que el script usa automáticamente si existe
`/etc/soma-backup/offsite.env`:

```bash
# Backblaze B2 por su API compatible con S3 (10 GB gratis, sin tarjeta)
OFFSITE_REPO=s3:https://s3.us-east-005.backblazeb2.com/<bucket>/soma
AWS_ACCESS_KEY_ID=<keyID de la Application Key>
AWS_SECRET_ACCESS_KEY=<applicationKey>
AWS_DEFAULT_REGION=us-east-005
```

Configurado desde el 2026-10-18 con el bucket privado `soma-respaldo-nixon-2026` (región
`us-east-005`) y una Application Key limitada a ese bucket. El fichero es
`/etc/soma-backup/offsite.env` (permisos 600, fuera del respaldo). La misma clave de cifrado
sirve para los dos repositorios y el proveedor solo ve datos cifrados. Se usa la API S3 y
no la nativa de B2 (`b2:`) porque con una clave limitada a un bucket evita problemas al
listar buckets.

**El bucket debe tener el ciclo de vida «Keep only the last version of the file».** Con
«Keep all versions» Backblaze conserva ocultos los archivos que restic borra al sustituir
el respaldo anterior y el espacio crece sin límite hasta pasar los 10 GB gratis. Comprobar
de vez en cuando que «Tamaño actual» del bucket ronde los 140 MB y no crezca cada día.

## Restaurar

Todo se hace con la clave de cifrado. En una máquina nueva:

```bash
sudo apt-get install -y restic
export RESTIC_PASSWORD='<clave del vault>'
export AWS_ACCESS_KEY_ID=<keyID> AWS_SECRET_ACCESS_KEY=<applicationKey>
R=s3:https://s3.us-east-005.backblazeb2.com/soma-respaldo-nixon-2026/soma
restic -r $R snapshots
restic -r $R restore latest --target /var/tmp/restauracion
```

**Nunca restaures con `--target /`**: sobrescribiría el sistema en uso. Restaura a una
carpeta y copia solo lo que necesites. El contenido queda así:

```
/var/tmp/restauracion/var/backups/soma-stage/{db,n8n,secretos,swarm,sistema}
/var/tmp/restauracion/var/lib/soma/receipts   /etc/dokploy   /opt/soma ...
```

### A) Una base de datos dañada o un borrado por error

```bash
D=/var/tmp/restauracion/var/backups/soma-stage/db      # o /root/backups/latest/db
docker exec -i soma-postgres pg_restore -U nixjosue -d SOMAdb --clean --if-exists --no-owner < $D/SOMAdb.dump
```

Restaura SOMAdb con el backend detenido (`docker service scale soma-backend-bzwric=0`) para
que no escriba mientras tanto, y vuelve a subirlo a 1 al terminar. Comprueba después los
conteos y la suma de cargos, y que `/health` del backend responda.

### B) El servidor entero se perdió

1. **Sistema:** Ubuntu Server (el VPS de Contabo usa 24.04), zona horaria `America/Guayaquil`,
   SSH solo con llave, swap, Docker 29.9.0 y Dokploy v0.30.8. En un servidor con IP pública
   también el firewall de `GUIA_DE_TRABAJO.md` §1 (`ufw` + regla `DOCKER-USER`, IPv4 e IPv6),
   porque Docker publica sus puertos saltándose `ufw`. Ajustes de `sistema/` y `daemon.json`
   desde el respaldo. La mudanza del 2026-11-09 al VPS se hizo en caliente (copia binaria de
   los volúmenes desde el servidor vivo, con los dos secretos de Dokploy copiados) y es la
   referencia más reciente; detalle en `GUIA_DE_TRABAJO.md`.
2. **Infraestructura:** copiar `/opt/soma` desde el respaldo (trae el compose y
   `cloudflared.env`) y `docker compose up -d`. **`evolution-api` NO arranca** (va detrás
   del perfil `whatsapp`): es a propósito, ver abajo.
3. **Datos:** con las bases recién creadas por el compose, restaurar los 3 dumps
   (`SOMAdb`, `evolution_db`, `n8n`) con `pg_restore`. Copiar `receipts` a
   `/var/lib/soma/receipts` y los volúmenes de n8n/Evolution a su sitio.
4. **Dokploy y las dos aplicaciones.** Lo más fiable es crearlas a mano: proyecto `SOMA`,
   `soma-backend` y `soma-frontend` (Git por SSH, rama `dev`, Build Path `/backend` y
   `/frontend`, Nixpacks), cargando las variables desde
   `secretos/entorno-de-contenedores.txt` y el healthcheck/`start-first` desde
   `swarm/service_soma-backend-*.json`. Restaurar la base de Dokploy sobre una instalación
   nueva exige reponer sus dos Docker secrets con los valores guardados; **eso no se ha
   probado**, por eso no es el camino recomendado.
5. **Autodeploy:** registrar de nuevo el runner (`gh api -X POST
   repos/<owner>/<repo>/actions/runners/registration-token`) y volver a guardar las URL de
   webhook de Dokploy como secrets del repo.
6. **Túnel:** ya viene en `cloudflared.env`; si el token se regeneró, ponerlo de nuevo.
7. **WhatsApp:** levantar `docker compose --profile whatsapp up -d` **solo cuando ningún
   otro Evolution esté vivo**. La sesión viaja dentro de `evolution_db`; al arrancar se
   reconecta sola y le quita la sesión a cualquier otro servidor que la use. Revisar luego
   el webhook de la instancia y las URL de los nodos de n8n (sección 8 del runbook).

### Verificar una restauración

```sql
SELECT count(*), round(sum(amount),2) FROM charges;   -- comparar con producción
SELECT count(*) FROM pgmigrations;                    -- 50 al 2026-10-18
```

## Probar el respaldo

Un respaldo que nunca se restauró no es un respaldo. El 2026-10-18 se probó a mano, desde el
repositorio local y desde Backblaze, y coincidió exactamente (875 cargos, $18 515,48, 50
migraciones).

**Prueba automática mensual** (`scripts/soma-restore-test.sh` → `/usr/local/sbin/soma-restore-test`,
cron el día 1 a las 04:00): saca `SOMAdb.dump` del último snapshot local, lo restaura en un
Postgres 15 desechable **sin red** y compara las filas de las tablas de dinero con la base
real (nunca menos filas, ninguna tabla vacía, mismas migraciones). Solo lee producción y
nunca restaura `evolution_db`. Resultado en `/var/lib/soma-backup/last_restore_test.json`.
Primera corrida el 2026-10-24: OK (877 cargos, 215 comprobantes, 712 asignaciones, 52
migraciones, idénticos a producción).

Esto prueba la copia local; la de Backblaze conviene probarla a mano un par de veces al año
como se hizo el 2026-10-18.

## Monitor del servidor

`scripts/soma-monitor.sh` → `/usr/local/sbin/soma-monitor`, cron cada 10 minutos. Vigila lo
que el monitor interno del backend no puede ver porque cae con él: backend sin contenedor
sano, frontend o Postgres detenidos, la web pública sin responder en 3 intentos seguidos, con 20 s de pausa (túnel/Cloudflare/red; cada intento fallido queda en el log con el código de curl),
WhatsApp desconectado, respaldo fallido o viejo (>26 h, o sin llegar a B2), prueba de
restauración fallida o vieja (>40 días) y disco >85 %. Avisa por WhatsApp al canal de
administración (`system_config.admin_channel`, [canal-de-administracion.md](canal-de-administracion.md))
o, si no hay, a `ADMIN_WHATSAPP_PHONE`, llamando a Evolution directamente, repite cada 6 h mientras siga el
problema y avisa cuando se normaliza. Log en `/var/log/soma-monitor.log` (también registra
los conteos de comprobantes y mensajes que antes guardaba `monitor-receipts-messages.sh`).
También avisa, una vez por mensaje, de un **mensaje que WhatsApp mostró en el celular de SOMA
pero no entregó al servidor** (Evolution registra «Original message not found for update» al
llegarle el «leído» de un mensaje que no tiene): ver [verificacion-de-whatsapp.md](verificacion-de-whatsapp.md).

- **Probar sin enviar nada:** `sudo DRY_RUN=1 /usr/local/sbin/soma-monitor`.
- **Probar que los avisos llegan:** `sudo TEST_ALERT=1 /usr/local/sbin/soma-monitor` manda un WhatsApp de prueba y sale. Hasta el 2026-11-25 ningún aviso salió (el número no se convertía a 593…, Evolution respondía 400): conviene correrlo después de tocar el script.
- **Si el servidor entero se apaga o WhatsApp es lo que falla**, no hay por dónde avisar.
  Para eso: crear un chequeo gratuito en un servicio tipo healthchecks.io (periodo 10 min,
  gracia 30 min) y poner su URL en `/etc/soma-monitor.env` como `HEALTHCHECK_URL=...`
  (permisos 600). El monitor le hace ping solo cuando todo está bien; si los pings dejan de
  llegar, ese servicio avisa por correo.

**Instalación** (desde el repo, en tu PC):

```bash
for f in soma-backup soma-restore-test soma-monitor; do
  ssh nixjo@45.81.4.48 "cat > /tmp/$f && sudo install -o root -g root -m 700 /tmp/$f /usr/local/sbin/$f && rm /tmp/$f" < scripts/$f.sh
done
ssh nixjo@45.81.4.48 'sudo crontab -l > /tmp/c
grep -q soma-restore-test /tmp/c || echo "0 4 1 * * /usr/local/sbin/soma-restore-test >> /var/log/soma-backup.cron.log 2>&1" >> /tmp/c
grep -q soma-monitor /tmp/c || echo "*/10 * * * * /usr/local/sbin/soma-monitor >/dev/null 2>&1" >> /tmp/c
sudo crontab /tmp/c && rm /tmp/c && sudo crontab -l'
```

## Si cambian las claves

- **Clave de restic:** no se puede cambiar sin recrear el repositorio. Si se pierde, los
  respaldos existentes son irrecuperables.
- **Credenciales de B2:** editar `/etc/soma-backup/offsite.env`.
- **Nuevo servicio o volumen:** añadir su ruta a `PATHS` en `scripts/soma-backup.sh` y
  reinstalar con `sudo install -m 750 scripts/soma-backup.sh /usr/local/sbin/soma-backup`.
