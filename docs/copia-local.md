# Copia local para trabajar la app

Decisión del usuario (2026-12-17): la app se sigue trabajando en la PC y se publica cuando haya
una versión grande. Para probarla sin tocar producción hay una copia completa de SOMA en la PC:
base de datos, backend y web locales con datos de prueba, y la app «SOMA local» en el emulador.
Nada de esto sale de la PC ni manda WhatsApp.

## Piezas

| Pieza | Dónde | Puerto |
|---|---|---|
| Postgres 15 portátil (`@embedded-postgres/linux-x64`, sin root ni Docker) | `~/.local/opt/soma-local` (datos en `data/`, registro en `postgres.log`) | 5433, solo 127.0.0.1 |
| Backend (`start:dev`, base `soma_local`, WhatsApp apuntando a un puerto muerto) | `.claude/launch.json` → `copia-backend` | 3011 |
| Web (`next dev`, `BACKEND_URL` al backend local, cookie sin `Secure`) | `copia-web` | 3010 |
| Metro (código de la app en vivo, `SOMA_VARIANT=local`, `EXPO_PUBLIC_API_URL=http://localhost:3010`) | `copia-metro` | 8081 |
| App «SOMA local» (`site.bancasoma.app.local`, compilación debug) | emulador `SOMA_Pixel7` | — |

`copia-metro-rapido` es el mismo Metro con `--no-dev --minify`: el JavaScript corre como en el APK
firmado (sin las comprobaciones de desarrollo, que hacen la app varias veces más lenta). Úsalo para
juzgar la velocidad; `copia-metro` para programar (recarga al guardar y muestra los errores). Como
`.claude/launch.json` no está en el repo, en otra PC se agrega copiando la entrada de `copia-metro`
con esas dos opciones al final del comando. Solo uno de los dos a la vez (ambos usan el puerto 8081).

Si los servidores dejan de responder (la app de Claude los apaga cuando lleva un rato sin usarlos),
la app del emulador dice «sin internet» o «No se pudo conectar»: vuelve a levantar la base con
`scripts/copia-local.sh db` y los tres `preview_start`.

Los puertos 3000/3001 quedan libres para otras sesiones que corran la web y el backend de siempre.
El emulador llega a la web como `localhost:3010` gracias a `adb reverse tcp:3010 tcp:3010` (lo hace
`copia-metro` al arrancar; también `tcp:8081` para Metro). No se usa `10.0.2.2`: `next dev` bloquea
sus archivos de desarrollo pedidos desde otro origen y el panel de gestión se quedaba en esqueletos.

«SOMA local» es otro paquete y otro esquema de enlaces, `soma-local://` (`mobile/app.config.ts` cambia nombre, paquete y esquema solo con
`SOMA_VARIANT=local`), así convive con la app de producción instalada en el emulador sin
reemplazarla ni borrar sus cuentas vinculadas. La APK de producción se niega a compilarse con
`SOMA_VARIANT` y regenera `android/` desde cero (`prebuild --clean`).

## Cuentas de prueba

Con los datos inventados (`reset`): contraseña de todas `prueba2026`. Con la copia real (`real`)
las cuentas y contraseñas son las de producción (ver «Copia real»).

- Administrador: usuario `admin.prueba` si `copia-backend` tiene el administrador de prueba; hoy
  tiene el de producción, así que con `reset` se entra con ese.
- Socios (cédula): `1700000001` Pérez Mora - Ana Lucía (al día, con finanzas personales),
  `1700000002` Alberto (préstamo de $400 al día), `1700000003` Carla, `1700000004` Diego
  (atrasado desde septiembre), `1700000005` Elena (préstamo de $150 sin pagar),
  `1700000006` Fabián (atrasado desde julio, sin agasajo).
- Grupos: «Caja de prueba 2026» (cuota $20 el 15, gestión $0,50, agasajo $60, sin cuota en
  diciembre) y «Caja de prueba 2027» (bolsas de capital, con los valores de enero).

Los teléfonos son ficticios (`0900000001`…`6`, el administrador `0900000000` vía `ADMIN_WHATSAPP_PHONE`)
y WhatsApp apunta a un puerto muerto: nada sale de la PC. Vincular una cuenta pide un código; queda
en la cola local y se lee así (desde `backend/`):

```bash
node -e "const {Client}=require('pg');(async()=>{const c=new Client({host:'127.0.0.1',port:5433,user:'soma',database:'soma_local'});await c.connect();console.log((await c.query(\"select phone, substring(message from '[0-9]{6}') code from notification_deliveries order by created_at desc limit 1\")).rows);await c.end()})()"
```

## Cómo arrancarla

```bash
scripts/copia-local.sh db          # Postgres (o reset: base nueva con migraciones y datos de prueba)
```

Luego, desde Claude Code, `preview_start` de `copia-backend`, `copia-web` y `copia-metro`, y el
emulador:

```bash
~/.local/opt/android-sdk/emulator/emulator -avd SOMA_Pixel7 -gpu host -no-boot-anim &
```

La primera vez (o tras cambiar algo nativo) se compila e instala «SOMA local» desde `mobile/`:

```bash
SOMA_VARIANT=local EXPO_PUBLIC_API_URL=http://10.0.2.2:3010 npx expo prebuild --platform android --clean --no-install
SOMA_VARIANT=local EXPO_PUBLIC_API_URL=http://10.0.2.2:3010 npx expo run:android --no-bundler --variant debug
```

(con `JAVA_HOME=~/.local/opt/jdk21`, `ANDROID_HOME=~/.local/opt/android-sdk`). Los cambios de
JavaScript se ven al instante sin recompilar; para reabrir la app contra Metro:
`adb shell am start -a android.intent.action.VIEW -d "soma-local://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081" site.bancasoma.app.local`.

El WebView de una compilación debug se puede inspeccionar: `adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>`
y Chrome DevTools Protocol en `localhost:9333/json`.

## Copia real (datos de producción)

Decisión del usuario (2026-12-17): para probar bien, la copia local puede tener los datos reales de
producción **tal cual**, nombres, cédulas y teléfonos incluidos (se le ofreció la versión anonimizada
de `scripts/staging-refresh.sh` y eligió esta). `scripts/copia-local.sh real`:

- Lee producción con `pg_dump` por SSH (solo lectura) y lo guarda en un archivo temporal `600`
  fuera del repo que se borra al terminar. Postgres de producción es 15, igual que el local.
- `backend/scripts/load-prod-copy.cjs` lo carga **idéntico**: mismas cuentas, mismas contraseñas
  (aclaración del usuario: «exactamente los mismos datos»). Solo marca como no enviables las
  entregas de WhatsApp pendientes y las confirmaciones de comprobantes. Producción no cambia.
- Se entra exactamente como en producción: el administrador con su usuario y contraseña de siempre
  (`copia-backend` usa el `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH` de producción, guardados solo en
  `.claude/launch.json`, que git ignora; se leen del contenedor del backend con
  `ssh root@45.81.4.48 'docker exec $(docker ps -qf name=soma-backend) printenv ADMIN_USERNAME ADMIN_PASSWORD_HASH'`),
  y cada socio con su cédula y su contraseña. Para vincular, el código no se envía: se ve con
  `scripts/copia-local.sh codigo` (los teléfonos son reales, por eso WhatsApp apunta a un puerto muerto:
  **nunca** le pongas un `EVOLUTION_API_URL` real a `copia-backend`).
- Los datos personales de todos los socios quedan en `~/.local/opt/soma-local/data` de esta PC: no
  se copian a otro lado ni al repo. `reset` vuelve a los datos de prueba inventados.

La primera carga (17/12/2026): 38 usuarios, 2 grupos, 1652 cargos, 253 comprobantes, 91 migraciones;
el control del libro dio `ok: true` y la app mostró los grupos reales.

## Datos de prueba

`backend/scripts/seed-local-app.ts` (lo corre `copia-local.sh reset`): usa los servicios reales de
SOMA (pagos con `processBatchPayment`, préstamos con `createLoan`), se niega a correr fuera de una
base local vacía y no pone teléfonos. Tras cargar, `GET /charges/integrity-check` da `ok: true`.

## Lo que ya encontró

- Una cuenta vinculada en «SOMA local» guarda su usuario: al pasar de los datos de prueba a la copia
  real, la del administrador seguía mandando `admin.prueba` y rechazaba la contraseña real. Se
  arregla borrando los datos de esa app (`adb shell pm clear site.bancasoma.app.local`, no toca la
  app de producción) y vinculando de nuevo.

- Tras `reset` o `real` hay que **reiniciar `copia-backend`**: la base se recrea con `DROP … WITH
  (FORCE)`, el backend pierde su conexión y se cae. La app sigue mostrando la última copia con
  «No se pudieron cargar tus grupos»; al reiniciar, pide volver a entrar (las sesiones vivían en la
  base anterior). No es un error de la app.

- 2026-12-17, 0.6.1 sin publicar: en la gestión, tras el primer salto de pantalla las pestañas
  dejaban de responder. Android avisa `onLoadStart` en cada cambio de URL dentro de la página
  (pushState, el propio `__somaNavigate`) sin un `onLoadEnd` después, y el panel quedaba «cargando»
  para siempre. Ahora solo una carga real (`nativeEvent.loading`) lo marca así
  (`ManagementView.native.tsx`). Probado en la copia: Caja, Reportes, Configuración y Miembros
  cambian sin recargar y la sesión se entrega una sola vez por apertura.
