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

**Flujo acordado con el usuario:** al terminar cada trabajo y sus verificaciones, crear commits enfocados y hacer push a `origin dev` sin volver a pedir confirmación. Añadir únicamente los archivos de ese trabajo, conservar cambios ajenos y comprobar CI y el autodespliegue. Informar cualquier bloqueo o fallo; un push exitoso por sí solo no acredita que el despliegue haya terminado.

```bash
git add <archivos-del-trabajo>
git commit -m "<tipo>(<alcance>): <descripción>"
git push origin dev
```

Eso es todo. Para ver el progreso del build o los logs en vivo, usar el panel de Dokploy (sección del servicio → Deployments / Logs).

**Versión de Node:** ambos servicios corren en **Node 20**, fijado por `nixpacks.toml` en cada carpeta (`backend/nixpacks.toml` y `frontend/nixpacks.toml`, ambos con `nixPkgs = ["nodejs_20"]`). Sin ese archivo, Nixpacks pone Node 18 por defecto — y `sharp` (backend, OCR de recibos) requiere Node ≥20.9, así que en Node 18 el backend no arranca (crash-loop con *"Could not load the sharp module"*). Al subir una dependencia que pida más Node, revisa que el `nixpacks.toml` lo cubra, y verifica las deps nativas (`sharp`/`bcrypt`/`pg`) en un contenedor Node-20 linux real **antes** de desplegar (los tests locales usan los binarios de tu máquina y no atrapan un desajuste de plataforma).

**CI:** `.github/workflows/ci.yml` corre build+test de backend y frontend, y lint+tipos+tests+exportación web de `mobile/`, en cada push/PR a `dev`/`main`. El trabajo móvil usa Node 22; los servicios web y backend mantienen Node 20. Dokploy despliega directo de `dev`: comprobar el resultado de CI y el estado de los servicios. El APK se compila, firma y publica por separado; un push no genera un instalador nuevo.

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

### Respaldo (automatizado) — servidor local
**Desde el 2026-10-18** un respaldo **completo** corre solo todos los días a las 03:00 en el servidor local: `/usr/local/sbin/soma-backup` (fuente: `scripts/soma-backup.sh`). Guarda, cifrado con restic, las 4 bases (SOMAdb, Evolution, n8n y Dokploy), los comprobantes, la configuración de Dokploy, el túnel, las variables de entorno reales y los secretos de Dokploy. Conserva **una sola copia, que sustituye a la anterior** una vez verificada la nueva. Detalle, destino remoto y cómo restaurar: [docs/respaldo-y-restauracion.md](docs/respaldo-y-restauracion.md). La clave de cifrado está en `SECRETS_VAULT.md` y **sin ella el respaldo no se puede abrir**.

El cron antiguo del VPS (`soma_backup.sh`, `pg_dump` a 14 días) ya no aplica. Para un respaldo manual puntual de la base:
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
**Última actualización:** 2026-10-01 — SOMA Android 0.3.1: distribución más compacta del inicio y resumen móvil. La actualización dentro de la app se incorporó en 0.2.2. Actualizaciones anteriores: ciclo enero–diciembre por grupo y migración `cycle_year` (2026-09-27); healthcheck `start-first`+`rollback`, pipeline de recibos y `npm run migrate:up:prod` (2026-08-03).


## Aplicación móvil (2026-10-01)

### Versión publicada

La versión Android actual está disponible en [bancasoma.site/descargar](https://bancasoma.site/descargar), también accesible desde el inicio de sesión. Quien ya tenga instalada la versión 0.2.2 o posterior puede usar **Menú → Actualizar aplicación** para descargarla dentro de SOMA. Desde una versión anterior hay que instalar manualmente una versión que incluya el actualizador.

| Dato | Valor |
| --- | --- |
| Versión / código Android | `0.3.1` / `7` |
| Identificador | `site.bancasoma.app` |
| Compatibilidad verificada en el APK | Android 7.0 o posterior; ARM de 32 y 64 bits |
| Tamaño | 57 995 678 bytes, aproximadamente 55,3 MiB |
| Fecha del manifiesto | 2026-10-02, 02:59:47 UTC |
| SHA-256 | `056cd197c7e3c63c699bf3ea3592514700e138da778adbf0568b8764c1e4a2b7` |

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

Las vistas nativas consultan `https://bancasoma.site/api/mobile`. Ese gateway de Next.js valida la sesión con NestJS, restringe las consultas según el usuario y reutiliza `frontend/src/lib/memberFinance.ts`; no se creó una segunda lógica de dinero para el teléfono. Los paneles administrativos integrados conservan las API de la web. Los cálculos usan el reloj del sistema, el ciclo del grupo y las reglas históricas de los cargos. Android guarda el token en SecureStore; la vista web de desarrollo lo mantiene solo en memoria. El instalador de producción exige HTTPS.

Las pantallas nativas de socio son de consulta. Los paneles administrativos integrados conservan las operaciones de la web y sus permisos; la actualización 0.3.1 fue de interfaz y no requirió migraciones, borrados de base de datos ni cambios en cargos, comprobantes o pagos existentes.

### Firma, publicación y mantenimiento

El APK está firmado con la clave de producción de SOMA y no es una compilación depurable. La firma local se conserva en `~/.local/share/soma/mobile-signing/`, fuera de Git; el almacén y sus contraseñas deben respaldarse de forma segura y reutilizarse para las actualizaciones. No copiar las claves al servidor ni incluirlas en commits. Incrementar `expo.version` y `expo.android.versionCode` para cada nueva versión.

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
- `backend/scripts/monitor-receipts-messages.sh` reemplaza `/root/backups/soma_monitor.sh` después de la migración. Supervisa comprobantes, confirmaciones, entregas y programación desde el cron del servidor, aunque el backend esté detenido. Los avisos internos de atención operativa complementan ese registro.

- Para las cuentas enmascaradas de Pichincha, una segunda lectura recupera asteriscos claros que el filtro de marcas de agua había eliminado. Conserva el campo de cuenta destino impreso, enmascarado o abreviado; mantiene monto, referencia y fecha de la primera lectura. No inventa una máscara a partir de cuatro dígitos ni reemplaza una cuenta completa discrepante.
- La acción de reintentar vuelve a leer también comprobantes procesados pero sin pago ni descarte, bajo la misma lease. La fecha bancaria admite hasta siete días calendario posteriores a la recepción para cubrir la acreditación después de fines de semana y feriados, incluso locales. Se valida contra la recepción original, no contra el día del reintento, y el cruce de mes/año no invalida ese margen. Las fechas inexistentes, más lejanas o anteriores fuera de la ventana histórica siguen en revisión.
- Si quien envía el comprobante también es el titular receptor, se verifica la cuenta destino contra la configuración del grupo antes de clasificar la dirección del dinero; no hay una excepción por rol administrativo. La cuenta se revalida bajo lock antes de aplicar. Si no coincide, se conserva el socio/grupo identificado y se avisa al remitente y a la administración para revisar la dirección de la transferencia.
- La selección de cargos y el cálculo de multas no avanzan más allá de la recepción original cuando la fecha bancaria es posterior. El voucher conserva por separado la fecha bancaria impresa. El despliegue no reescribe pagos históricos ni reintenta masivamente comprobantes ya resueltos.


### Cuenta abreviada en comprobantes Pichincha

La configuración de comprobantes permite guardar el nombre completo del titular receptor. Una cuenta de cuatro dígitos sin asteriscos se acepta en Pichincha cuando coincide con el sufijo de la cuenta configurada y el nombre completo del titular coincide (sin distinguir tildes, mayúsculas u orden de palabras). Una cuenta completa discrepante no se convierte en coincidencia por compartir el sufijo. La lectura adicional conserva los cuatro dígitos impresos sin inventar asteriscos. No requiere migración ni altera pagos históricos; configurar el titular receptor por grupo antes de usar esta verificación.
