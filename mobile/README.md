# SOMA Mobile

Aplicación React Native con Expo para Android. Usa `https://bancasoma.online/api/mobile`, el mismo backend y los mismos cálculos de la web. El acceso de socios mantiene resumen, aportes, préstamos y detalle de obligaciones. Desde 0.2.0, administración incorpora una barra nativa y los paneles de gestión web dentro de una WebView autenticada: usuarios, grupos, gestión personal, miembros, caja, reportes, configuración, revisión de comprobantes y reloj global. Las operaciones usan las mismas API, permisos y confirmaciones de la web.

> **Retomada el 2026-12-13: la app convive con la web instalable (PWA).** De la 0.4.0 a la 0.4.2 el socio veía el panel web dentro de una WebView. **Desde la 0.5.0 las pantallas del socio son nativas**, y las de administración pasarán a serlo una por una ([docs/app-nativa.md](../docs/app-nativa.md)). Ver `CLAUDE.md` → "Mobile app". `/descargar` ofrece la app debajo de la PWA mientras haya una versión publicada. Toda publicación se confirma antes con el usuario.

## 0.6.0 — perfil y efectivo (publicada el 2026-12-17)

- **Perfil** (`socio/perfil`, [docs/perfil.md](../docs/perfil.md)): avatar, apodo, correo, WhatsApp con código y solicitudes de cambio de datos.
- **Efectivo** en «Mis finanzas» ([docs/efectivo.md](../docs/efectivo.md)): opcional; Gasto/Ingreso eligen banco o efectivo, «Retirar o depositar», Movimientos por cuenta. El interés sigue siendo solo del banco.
- **APK publicada:** 58 217 886 bytes, SHA-256 `a9fe492f8f2c0becd63e36b28fcb7ca58b1fea8fa7fbfe909495f1bb669839e8`, el mismo certificado (`6bfc639f…94acb4`). La descarga pública se verificó con el mismo hash. Antes se desplegó la web (PR #174) y se aplicó la migración `1789340000000_personal-cash` (pgmigrations 91/91).

## 0.5.0 — pantallas nativas del socio e ingreso nuevo (publicada el 2026-12-16)

Decisión del 2026-12-15, «Nativas para ambos». El diseño completo está en [docs/app-nativa.md](../docs/app-nativa.md).

- **Ingreso:** sigue el acceso nuevo de la web (PR #158).
  - La primera vez se entra con la cédula como usuario y contraseña.
  - El login responde `ACTIVATION_REQUIRED` y la app muestra «Crea tu contraseña», nativa, con comprobaciones en vivo.
  - Guarda con `auth/change-password` y vuelve a entrar sola.
  - Se quitaron la WebView de `/activar` y el enlace «Activa o recupera tu cuenta».
- **Socio:** «Mis grupos» y, por grupo, Inicio, Pagos, Préstamo y Grupo como pantallas nativas, con la marca (papel, bosque, oro y Bricolage).
  - Todo el dinero llega calculado de `GET /api/mobile/member/groups/:slug`. El teléfono solo lo dibuja.
- **Admin:** sin cambios. Sigue en la WebView mientras se migra cada pantalla.
- **Vinculación, bloqueo y sin internet:** vincular la cuenta con código de WhatsApp y entrar con huella o PIN ([docs/vincular-cuenta.md](../docs/vincular-cuenta.md)); se bloquea al cerrar o al salir más de un minuto; sin internet se ve lo último guardado y los gastos e ingresos anotados se envían después ([docs/app-sin-internet.md](../docs/app-sin-internet.md)).
- **APK publicada:** 58 063 105 bytes, SHA-256 `165f262a07877efdec724341a73f0a772d0be939691c6c83e9539c47bf33924a`, el mismo certificado (`6bfc639f…94acb4`). La descarga pública se verificó con el mismo hash.
- **Probada el 2026-12-16 en el Redmi Note 13:** con la cuenta de socio funcionan «Mis grupos», «Mis finanzas», las cuatro pestañas de los dos grupos (cierre 2026, frasco en 0 % en 2027) y Atrás hasta salir. Al reabrir vuelve a «Mis grupos», sin pantalla en blanco. La gestión sigue igual (Miembros, Caja y Reportes). No se probó «Crea tu contraseña» en el teléfono, solo en el navegador.
- **Requiere la web desplegada:** el gateway nuevo (`member/groups/:slug` y `auth/change-password`) tiene que estar en producción antes de publicar esta APK.

## 0.4.2 — Atrás en el panel del socio (compilada, nunca publicada: la reemplaza la 0.5.0)

Se probó la 0.4.1 en el mismo teléfono, con una cuenta de socio. Funcionaron el saludo con el nombre, Inicio (el cierre del año y el frasco), Pagos, Préstamo y Grupo, y Atrás entre secciones. El error: al llegar a «Mis grupos», Atrás no hacía nada y no se podía salir de la app. La causa era que el script de navegación informaba `history.length > 1`, que también cuenta las páginas «adelante», y pisaba el `canGoBack` nativo. Ahora solo se usa el nativo. Comprobado en el teléfono: Préstamo → Pagos → Inicio → «Mis grupos» → sale, y al reabrir conserva la sesión.

Datos de la APK: 57 602 490 bytes, SHA-256 `f9b02678134cc23c04f3ad2270fe84bb67385661ef438f0e8d3a733b80998934`, el mismo certificado.

## 0.4.1 — correcciones de la prueba en un teléfono real (publicada el 2026-12-15)

Se probó la 0.4.0 en un Redmi Note 13 con Android 15, por USB. Funcionaron el ingreso, la activación, la búsqueda de actualizaciones, el panel de administración, el teclado y la actualización encima de la versión anterior sin perder la sesión. La prueba encontró dos errores, corregidos en la 0.4.1:

- **Pantalla en blanco al volver a abrir la app.** Atrás en la pantalla raíz cerraba la actividad, pero el proceso seguía vivo; al reabrirla, expo-router quedaba con un estado viejo. Ahora `plugins/with-back-to-background.cjs` hace que Atrás mande la app al fondo, como el botón de inicio.
- **Aviso falso de contraseña creada.** «Volver a iniciar sesión» desde `/activar` mostraba ese aviso aunque no se había creado ninguna contraseña. Ahora solo aparece si la web vuelve con `/login?cedula=…`, que es el final con éxito.

Datos de la APK: 57 602 550 bytes, SHA-256 `e7d5027a3dbbf44a337e610cf0c29af507ffbc6b1b3cd88803e358daa803e88b`, el mismo certificado. La descarga pública se verificó con el mismo hash. Falta probar en el teléfono el panel del socio: la prueba se hizo con la cuenta de administrador.

## 0.4.0 — panel web del socio (publicada el 2026-12-14)

57 602 482 bytes, SHA-256 `f44c5c72bf53b5ef9b569b2f98769b59e7e2fc49c8679edb807210a45c1c1258`. Está firmada con el mismo certificado de la 0.3.3 (`6bfc639f…94acb4`), así que se instala encima. Arquitecturas arm64-v8a y armeabi-v7a. La descarga pública se verificó con el mismo hash y tamaño. Por decisión del usuario se publicó sin probarla antes en un teléfono físico, y esa prueba sigue pendiente.

En la PC, `sdkmanager` ahora envuelve el nuevo «Android CLI», que recolecta métricas de uso. Para evitarlo: `android --no-metrics --sdk=$ANDROID_HOME sdk install "<paquete>"`.

- `MemberWorkspace` abre `/dashboard` mediante `/api/mobile-session`, con la misma `ManagementView` del admin. Las rutas del socio se validan en `src/webPanel.ts` y en `frontend/src/lib/mobileSession.ts` (`memberTarget`).
- La WebView escribe `localStorage.soma_user` antes de cada página (`storedUserScript`) y agrega `SomaApp/<versión>` al user agent (`appUserAgent`). Con eso la web oculta su aviso de instalar la PWA.
- `ActivationView` abre `/activar`, en modo incógnito y sin sesión, cuando el login responde `ACTIVATION_REQUIRED` o el socio toca «Activa o recupera tu cuenta». Cuando la web va a `/login`, la app vuelve a su ingreso.
- `LoginScreen` usa la marca (`src/brand.ts`) y Bricolage Grotesque 800 (`assets/fonts/`, instancia estática de la variable de la web, licencia OFL al lado).
- Las pantallas nativas de socio de 0.3.x quedan solo para el modo «consultas» del admin.

## Estado de la entrega — 2026-10-23

**SOMA Android 0.3.3** (`versionCode: 9`, paquete `site.bancasoma.app`) cambia el dominio de `bancasoma.site` (el VPS, ya apagado) a `bancasoma.online`: API, descarga de actualizaciones y enlace de acceso. Sin cambios de interfaz respecto a 0.3.2.

APK firmada para Android 7.0 o posterior y ARM de 32 y 64 bits: 58 002 638 bytes (55,3 MiB). SHA-256: `bbd66b8f0ed3bf97aa6be2ea5156af8062ae3c35f48afe96b14205334707b5e0`.

**Firma nueva.** La clave de 0.1.0–0.3.2 se perdió al reinstalar la PC de desarrollo sin copia. 0.3.3 usa una clave nueva (certificado `6bfc639f…94acb4`, ver [GOOGLE_DISTRIBUTION.md](GOOGLE_DISTRIBUTION.md)), así que Android no la instala encima de una versión anterior: hay que **desinstalar SOMA y luego instalar** desde [bancasoma.online/descargar](https://bancasoma.online/descargar). Las versiones siguientes vuelven a actualizarse desde la app con Menú → Actualizar aplicación, siempre que se firmen con esta misma clave.

El historial y alcance completo están en [GUIA_DE_TRABAJO.md](../GUIA_DE_TRABAJO.md#aplicación-móvil-2026-10-01).

## Actualizaciones y registro ante Google

La versión 0.1.1 incorpora búsqueda automática y manual de versiones, novedades, descarga oficial y aplazamiento de 24 horas. La comprobación usa el código real de la APK instalada, nunca ofrece versiones anteriores y no envía credenciales al endpoint público. No bloquea el acceso si falla la conexión.

Registro externo, huella del certificado y límites de Play Protect: [GOOGLE_DISTRIBUTION.md](GOOGLE_DISTRIBUTION.md). La verificación de identidad del desarrollador sigue pendiente en la cuenta de Google del titular.

## Desarrollo

```bash
cd mobile
npm ci
npm start
npm run typecheck
npm run lint
npm test
npm run export:web
```

La vista web sirve para revisar el diseño; mantiene el acceso solo en memoria. Android guarda el token en SecureStore. `EXPO_PUBLIC_API_URL` permite usar un servidor de pruebas; un APK de producción exige HTTPS. Esa variable es pública: nunca poner secretos en ella.

## Instalador firmado

Requisitos: Node 22 o posterior, JDK 21 y Android SDK (plataforma 36, build-tools 36.0.0 **y 35.0.0** —la pide `react-native-gesture-handler` y el script no deja que Gradle la descargue—, NDK 27.1.12297006, CMake 3.22.1). En la PC de desarrollo están instalados sin sudo en `~/.local/opt/` (`jdk21`, `node22`, `android-sdk`). Los archivos nativos se generan con Expo y no se versionan.

Configurar en el entorno, desde un gestor de secretos o archivo privado fuera del repositorio:

- `JAVA_HOME`, `ANDROID_HOME`.
- `SOMA_ANDROID_KEYSTORE`: ruta absoluta del almacén de firma.
- `SOMA_ANDROID_STORE_PASSWORD`, `SOMA_ANDROID_KEY_PASSWORD`, `SOMA_ANDROID_KEY_ALIAS`.

```bash
source ../Vital/android-firma/signing.env   # desde mobile/
export JAVA_HOME=~/.local/opt/jdk21 ANDROID_HOME=~/.local/opt/android-sdk
export PATH=~/.local/opt/node22/bin:$JAVA_HOME/bin:$PATH
npm run build:android
```

El script exige la firma de producción, construye para ARM de 32 y 64 bits, verifica con apksigner y genera `release/android.json` más el APK nombrado por SHA-256. Nunca publica un APK firmado con la clave de depuración.

El almacén está en `Vital/android-firma/soma-release.jks`, en la raíz del repo (carpeta ignorada por git; alias `soma`; la contraseña, en `Vital/SECRETS_VAULT.md`). **Guardar una copia del `.jks` fuera de la PC**: las siguientes versiones deben usar la misma firma, y la clave anterior se perdió por no tenerla. Incrementar `expo.android.versionCode`, `expo.version` y la versión de `package.json` para cada actualización. Actualizar `release-notes.json` con hasta seis novedades breves para el aviso de la aplicación.

## Publicación desde SOMA

El backend sirve el instalador desde el volumen persistente de comprobantes, subdirectorio `mobile-releases`, o desde `MOBILE_RELEASES_PATH`. Publicar **después** de que termine el despliegue del frontend: un redespliegue reemplaza el contenedor y corta las descargas en curso. Subir primero el APK y comprobar su SHA-256 y tamaño; reemplazar `android.json` de forma atómica al final. No copiar claves de firma al servidor. Desde la PC de desarrollo:

```bash
H=<sha256>   # el de release/android.json
scp release/$H.apk release/android.json nixjo@45.81.4.48:/tmp/
# La carpeta solo la lee root (sin sudo, sha256sum falla). El manifiesto solo se publica si el hash coincide.
ssh nixjo@45.81.4.48 "D=/var/lib/soma/receipts/mobile-releases; \
  sudo install -m 644 /tmp/$H.apk \$D/ && echo '$H  '\$D/$H.apk | sudo sha256sum -c - \
  && sudo install -m 644 /tmp/android.json \$D/android.json.new && sudo mv \$D/android.json.new \$D/android.json"
curl -s https://bancasoma.online/api/mobile-release                 # debe mostrar la versión nueva
curl -s https://bancasoma.online/api/mobile-release/$H | sha256sum  # la descarga pública completa debe dar $H
```

No se requieren migraciones de base de datos.

La página `/descargar` solo muestra el botón cuando existe un instalador completo. El sitio transmite el archivo por `/api/mobile-release/:sha256`; el repositorio privado y sus credenciales no intervienen en la descarga.

En el servidor de producción, los archivos se publican en `/var/lib/soma/receipts/mobile-releases`, montado en el backend como `/app/storage/receipts/mobile-releases`. El autodeploy por push a `dev` actualiza backend y frontend; **no genera ni publica un APK nuevo**. Cada entrega móvil requiere ejecutar la compilación firmada y completar la publicación anterior por separado.

## Próximas entregas

Los cobros, comprobantes y gestión personal requieren flujos nativos propios si se quiere prescindir de los paneles web integrados. Faltan notificaciones push y validar archivos y operaciones administrativas en un Android físico. iOS está preparado en la configuración, pero esta entrega no incluye una aplicación firmada para iPhone.

También se incluye `eas.json` para compilar con Expo/EAS si se configura una cuenta y sus credenciales. La firma local se conserva en `Vital/android-firma/` (raíz del repo, ignorada por git).

## Gestión integrada de administración (0.2.0)

- Barra inferior persistente: Usuarios, Grupos, Personal y Más.
- Selector del grupo: Miembros, Caja, Reportes y Configuración; permanece visible sobre los paneles.
- Más: revisión de comprobantes, reloj global, consultas de socios y cierre de sesión con confirmación.
- La administración conserva los paneles web dentro de la APK; no se reimplementaron los cálculos financieros en otro cliente. El acceso de socios sigue usando sus pantallas nativas.
- La WebView abre `/api/mobile-session` mediante POST con el token en el cuerpo, nunca en la URL ni en JavaScript inyectado. Nest valida el token y la sesión activa; el servidor establece cookies HttpOnly y responde con 303 hacia una ruta de administración permitida. No crea otro inicio de sesión.
- El modo integrado elimina la barra lateral web y su espacio reservado. El navegador normal conserva su navegación. Los enlaces internos conservan la autenticación; los externos se abren en el navegador.
- La navegación interna de Next comunica cambios de URL a la barra nativa, incluidos perfiles y vistas de Caja/Reportes. La WebView admite volver con el botón de Android.
- La vista previa web comprueba las barras y menús, pero no transfiere credenciales a iframes: la integración se activa en Android.

Validación pendiente en teléfono: sesión integrada real, formularios y confirmaciones, carga de imágenes/comprobantes, apertura/descarga de archivos y botón Atrás. Las descargas del componente WebView en Android 7–9 pueden exigir almacenamiento; esos permisos siguen bloqueados. No se ejecutaron pagos, eliminaciones ni envíos reales para comprobar esta implementación.

Publicación 0.2.0 verificada: metadatos, enlace y descarga pública completa coinciden con el tamaño y SHA-256 del manifiesto. CI `36789793470` (commit `512b40b`) aprobó backend, frontend y móvil. Frontend: 145 pruebas; móvil: 19. La ruta desplegada de sesión integrada rechaza tokens de administración falsificados con HTTP 401.

## Actualización integrada de Android (0.2.2)

El módulo local `modules/soma-updater` descarga el APK oficial a caché privada, muestra progreso y permite cancelar. Comprueba tamaño, SHA-256, paquete, versión y certificado antes de abrir el instalador de Android. No abre un navegador ni solicita acceso general al almacenamiento.

En Android 8 o posterior se abre el ajuste de autorización de instalación para SOMA si hace falta. Al volver, «Instalar actualización» utiliza el archivo ya descargado. La instalación requiere la confirmación del sistema. Las versiones anteriores necesitan instalar 0.2.2 manualmente una vez para incorporar el módulo.

Pruebas nativas después de generar Android con Expo: `cd android && ./gradlew :soma-updater:testReleaseUnitTest`. Se comprobaron 12 casos: descarga íntegra, hash incorrecto, truncamiento, tamaño excesivo, cancelación, rutas no válidas, límite de tamaño, paquete, certificado, versión esperada y rechazo de versiones anteriores. Las pruebas móviles cubren el enlace con el módulo, progreso, cancelación, limpieza de suscripciones y errores. La descarga requiere que el proceso de la app siga disponible; no se implementó un servicio persistente para continuar tras el cierre forzado de Android. Falta validar instalación y permisos en un teléfono físico.
