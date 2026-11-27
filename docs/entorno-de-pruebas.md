# Entorno de pruebas (staging)

Hoy todo se prueba en producción: el "Reloj Global" cambia la fecha simulada en la base real,
y cualquier cambio de dinero se ve por primera vez con datos de socios reales. Staging es una
segunda copia de SOMA en el mismo servidor, con **datos de dinero reales pero personas
anónimas** y **sin WhatsApp**, para probar ahí primero.

## Qué ya está listo

- `scripts/staging-refresh.sh`: copia producción (solo lectura) a la base de staging,
  conserva intactos cargos, comprobantes, asignaciones, préstamos, traspasos y cierres, y
  reemplaza nombres, cédulas, correos, teléfonos, cuentas, textos de mensajes, OCR, imágenes
  y constancias. Deja todas las entregas de WhatsApp sin envío pendiente y termina
  verificando que no quedó ningún dato real.
- Probado el 2026-10-24 en un contenedor desechable del servidor: dinero idéntico a
  producción (877 cargos, $18 620,48; 215 comprobantes, $14 540,58), libro de pagos sin
  inconsistencias (`LEDGER_INTEGRITY_SQL`) y ninguno de los 49 teléfonos/cédulas reales
  presente en ninguna columna de texto.

## Montarlo (una vez, ~30 min)

Decisiones tomadas para que sea simple y privado: **sin acceso público** (no se publica en el
túnel de Cloudflare), sin despliegue automático y sin conexión con Evolution ni n8n.

1. **Base de datos.** Añadir a `/opt/soma/docker-compose.yml` y levantarla
   (`cd /opt/soma && sudo docker compose up -d soma-staging-postgres`):

   ```yaml
     soma-staging-postgres:
       image: postgres:15
       container_name: soma-staging-postgres
       restart: unless-stopped
       environment:
         POSTGRES_USER: nixjosue
         POSTGRES_PASSWORD: <contraseña nueva, guardarla en el vault>
         POSTGRES_DB: SOMAdb
       volumes: [soma-staging-pgdata:/var/lib/postgresql/data]
       networks: [dokploy-network]
   # y en "volumes:" del archivo:  soma-staging-pgdata:
   ```

2. **Copiar los datos:** `sudo STAGING_DB_CONTAINER=soma-staging-postgres scripts/staging-refresh.sh`
   (desde una copia del repo en el servidor).

3. **Backend en Dokploy** — nueva Application `soma-staging-backend`: mismo repo, rama
   `dev`, build path `/backend`, Nixpacks, **sin autodeploy**. Variables:

   | Variable | Valor |
   | --- | --- |
   | `PORT` | `3001` |
   | `DB_HOST` / `DB_NAME` / `DB_USER` / `DB_PASSWORD` | `soma-staging-postgres` / `SOMAdb` / `nixjosue` / la del paso 1 |
   | `JWT_SECRET` | uno **nuevo** (no el de producción) |
   | `ADMIN_USERNAME` / `ADMIN_PASSWORD_HASH` | credenciales **propias de staging** |
   | `EVOLUTION_API_URL` | `http://127.0.0.1:9` (dirección muerta: **nunca** la real) |
   | `EVOLUTION_API_KEY` / `EVOLUTION_INSTANCE_NAME` | `staging` / `staging` |
   | `WHATSAPP_RECEIPT_WEBHOOK_SECRET` | uno nuevo |
   | `RECEIPTS_STORAGE_PATH` | `/tmp/receipts` |
   | `ADMIN_WHATSAPP_PHONE` | **no definir** |

   Desplegar y, dentro del contenedor, `npm run migrate:up:prod`.

4. **Frontend en Dokploy** — `soma-staging-frontend`: build path `/frontend`, sin
   autodeploy, `BACKEND_URL=http://<nombre interno de soma-staging-backend>:3001`,
   `SESSION_COOKIE_SECURE=false` (solo por túnel SSH y datos anónimos), y publicar el puerto
   3000 del contenedor como **3100** en el host. En el VPS ese puerto queda bloqueado desde
   internet (regla `DOCKER-USER`): se abre por túnel SSH,
   `ssh -L 3100:localhost:3100 nixjo@45.81.4.48`, y queda en `http://localhost:3100`.

5. **Comprobar:** entrar con el admin de staging, ver que los socios se llaman "Socio 01 …",
   y que `sudo docker logs <staging-backend>` no muestra intentos de envío a Evolution.

## Usarlo

- **Antes de desplegar algo que toque dinero:** en Dokploy, cambiar la rama de
  `soma-staging-*` a la del PR (o dejar `dev`), *Deploy*, probar, y recién entonces fusionar.
- **Reloj Global y simulaciones de cierre**: aquí, no en producción.
- **Refrescar los datos** cuando se quiera partir de lo real de hoy: repetir el paso 2 y
  `npm run migrate:up:prod` en el backend de staging.
- Para probar como socio: fijar a mano una contraseña a un socio de staging (el script deja
  todas inutilizables).

## Reglas

- Staging **nunca** apunta a Evolution, n8n ni al Postgres de producción. Si algún día se
  necesita probar WhatsApp, usar un número de prueba distinto, jamás la instancia `SOMA`.
- No publicar staging en el túnel ni abrir puertos en el router.
- No se respalda (se regenera desde producción en minutos).

## Ensayo del cierre anual (sin montar staging)

`scripts/ensayo-cierre/ensayar.sh` arma una copia anonimizada en un Postgres desechable, en una red
de Docker **interna** (sin salida a internet: no puede salir ningún WhatsApp), levanta la misma imagen
del backend que está en producción con el reloj fijado en diciembre y hace las llamadas de la pantalla
del cierre: reparto, borrador, guardar agasajo, vista previa del mensaje, aprobar, subir comprobante,
entregar a cada socio, revertir y volver a entregar; al final revisa el libro. Al terminar borra todo.

```bash
sudo ENSAYO_FECHA=2026-12-15T15:00:00Z ENSAYO_ANIO=2026 bash scripts/ensayo-cierre/ensayar.sh
```

Primer ensayo (2026-11-27, cierre 2026 con datos del 27 de noviembre):

- Todos los pasos funcionaron y el libro quedó en cero. Antes de `1789010000000_closeout-actor-text` ninguno
  se podía guardar (el administrador tiene `sub = 'admin'` y las columnas eran UUID).
- Faltaba efectivo: a devolver $6,688.90 (agasajo devuelto a todos), en caja $3,076.18. La diferencia
  está afuera: $3,149.09 en 42 salidas de liquidez sin devolver y $1,173.07 de capital de préstamos aún
  sin pagar. El sistema solo deja entregar lo que hay en caja; lo demás queda pendiente.
- El ensayo destapó un error en `staging-refresh.sh` (el teléfono de los comprobantes es parte de una
  clave única y se ponía igual para todos); ya corregido.
