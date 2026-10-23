# SOMA Mobile

Aplicación React Native con Expo para Android. Usa `https://bancasoma.site/api/mobile`, el mismo backend y los mismos cálculos de la web. El acceso de socios mantiene resumen, aportes, préstamos y detalle de obligaciones. Desde 0.2.0, administración incorpora una barra nativa y los paneles de gestión web dentro de una WebView autenticada: usuarios, grupos, gestión personal, miembros, caja, reportes, configuración, revisión de comprobantes y reloj global. Las operaciones usan las mismas API, permisos y confirmaciones de la web.

## Estado de la entrega — 2026-10-01

**SOMA Android 0.3.1** (`versionCode: 7`, paquete `site.bancasoma.app`) reorganiza la pantalla de grupos y el resumen del socio para mostrar más información útil en teléfonos pequeños. Reduce la altura de encabezados y navegación sin perder controles táctiles, conserva los nombres completos de grupos y permite desplazar el detalle de obligaciones.

APK firmada para Android 7.0 o posterior y ARM de 32 y 64 bits: 57 995 678 bytes (55,3 MiB). SHA-256: `056cd197c7e3c63c699bf3ea3592514700e138da778adbf0568b8764c1e4a2b7`. El certificado coincide con 0.3.0.

La versión publicada puede descargarse con Menú → Actualizar aplicación desde SOMA 0.2.2 o posterior, o desde [bancasoma.site/descargar](https://bancasoma.site/descargar). Cada APK conserva el certificado de firma anterior.

Esta versión incorpora directorio nativo de grupos, búsqueda y recarga al deslizar. Dentro del grupo, una sola barra inferior reúne Miembros, Caja, Reportes y Configuración. Los paneles integrados ahora agrupan acciones secundarias, muestran filtros completos y ofrecen configuración adaptada a teléfono. El plan y los límites de la conversión nativa están en [UX_PLAN.md](UX_PLAN.md).

Conserva la descarga e instalación desde SOMA de 0.2.2 y la corrección del acceso administrativo. Las operaciones financieras siguen utilizando la WebView autenticada y las mismas API; no toda la aplicación está reescrita en componentes nativos. No se modificaron registros financieros ni se aplicaron migraciones.

Validación de 0.3.1: 31 pruebas móviles, lint, tipos y exportación web; revisión visual de inicio administrativo y resumen de socio a 360/390/430 px, sin desbordamiento horizontal. Falta comprobar teclado, gestos, WebView e instalación en un teléfono físico.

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

Requisitos: Node 22 o posterior, JDK 21 y Android SDK (plataforma 36, build-tools 36.0.0, NDK 27.1.12297006, CMake 3.22.1). Los archivos nativos se generan con Expo y no se versionan.

Configurar en el entorno, desde un gestor de secretos o archivo privado fuera del repositorio:

- `JAVA_HOME`, `ANDROID_HOME`.
- `SOMA_ANDROID_KEYSTORE`: ruta absoluta del almacén de firma.
- `SOMA_ANDROID_STORE_PASSWORD`, `SOMA_ANDROID_KEY_PASSWORD`, `SOMA_ANDROID_KEY_ALIAS`.

```bash
npm run build:android
```

El script exige la firma de producción, construye para ARM de 32 y 64 bits, verifica con apksigner y genera `release/android.json` más el APK nombrado por SHA-256. Nunca publica un APK firmado con la clave de depuración.

Conservar una copia segura del almacén y sus contraseñas: las siguientes versiones deben usar la misma firma. Incrementar `expo.android.versionCode`, `expo.version` y la versión de `package.json` para cada actualización. Actualizar `release-notes.json` con hasta seis novedades breves para el aviso de la aplicación.

## Publicación desde SOMA

El backend sirve el instalador desde el volumen persistente de comprobantes, subdirectorio `mobile-releases`, o desde `MOBILE_RELEASES_PATH`. Subir primero el APK y comprobar su SHA-256 y tamaño; reemplazar `android.json` de forma atómica al final. No copiar claves de firma al servidor. No se requieren migraciones de base de datos.

La página `/descargar` solo muestra el botón cuando existe un instalador completo. El sitio transmite el archivo por `/api/mobile-release/:sha256`; el repositorio privado y sus credenciales no intervienen en la descarga.

En el servidor de producción, los archivos se publican en `/var/lib/soma/receipts/mobile-releases`, montado en el backend como `/app/storage/receipts/mobile-releases`. El autodeploy por push a `dev` actualiza backend y frontend; **no genera ni publica un APK nuevo**. Cada entrega móvil requiere ejecutar la compilación firmada y completar la publicación anterior por separado.

## Próximas entregas

Los cobros, comprobantes y gestión personal requieren flujos nativos propios si se quiere prescindir de los paneles web integrados. Faltan notificaciones push y validar archivos y operaciones administrativas en un Android físico. iOS está preparado en la configuración, pero esta entrega no incluye una aplicación firmada para iPhone.

También se incluye `eas.json` para compilar con Expo/EAS si se configura una cuenta y sus credenciales. La firma local de esta instalación se conserva en `~/.local/share/soma/mobile-signing/`, fuera de Git.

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
