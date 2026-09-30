# SOMA Mobile

Aplicación React Native con Expo para Android. Usa `https://bancasoma.site/api/mobile`, el mismo backend y los mismos cálculos de la web. La primera versión incluye acceso, sesión única, grupos, consulta de socios para administración, resumen, aportes, préstamos y detalle de obligaciones. No registra cobros ni modifica dinero.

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

Conservar una copia segura del almacén y sus contraseñas: las siguientes versiones deben usar la misma firma. Incrementar `expo.android.versionCode` y `expo.version` para cada actualización.

## Publicación desde SOMA

El backend sirve el instalador desde el volumen persistente de comprobantes, subdirectorio `mobile-releases`, o desde `MOBILE_RELEASES_PATH`. Subir primero el APK y comprobar su SHA-256 y tamaño; reemplazar `android.json` de forma atómica al final. No copiar claves de firma al servidor. No se requieren migraciones de base de datos.

La página `/descargar` solo muestra el botón cuando existe un instalador completo. El sitio transmite el archivo por `/api/mobile-release/:sha256`; el repositorio privado y sus credenciales no intervienen en la descarga.

## Próximas entregas

Carga de comprobantes, notificaciones push y gestión personal requieren flujos móviles propios y validación antes de incorporarlos. La consulta actual no pretende reemplazar todas las operaciones administrativas de la web. iOS está preparado en la configuración, pero esta entrega no incluye una aplicación firmada para iPhone.

También se incluye `eas.json` para compilar con Expo/EAS si se configura una cuenta y sus credenciales. La firma local de esta instalación se conserva en `~/.local/share/soma/mobile-signing/`, fuera de Git.
