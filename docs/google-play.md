# SOMA en Google Play

Decisión del usuario del 2026-12-19: publicar la app también en Google Play. El usuario abre la cuenta y consigue a los socios de la prueba cerrada. `/descargar` y su APK siguen igual mientras tanto.

## Dos variantes, un mismo paquete

| | APK de `/descargar` | Google Play |
|---|---|---|
| Comando | `npm run build:android` | `npm run build:play` |
| Archivo | `release/<sha256>.apk` + `android.json` | `release/play/soma-<versión>-<código>.aab` |
| Actualizaciones | actualizador propio (`modules/soma-updater`) | las hace Play; «Buscar actualizaciones» abre la ficha |
| Permiso de instalar paquetes | sí | no |

- La variante Play sale de `SOMA_STORE=play` (`app.config.ts`).
- El plugin `plugins/with-play-store.cjs` saca `soma-updater` del enlazado automático (`expoAutolinking.exclude` en `settings.gradle`) y quita `REQUEST_INSTALL_PACKAGES` del manifiesto. Play no permite que una app se descargue e instale sus propias versiones.
- La app lee `extra.store` (`isPlayBuild` en `src/updates.ts`): no busca versiones en el servidor, y el botón manual abre la ficha de Play.
- Ambas usan el mismo paquete `site.bancasoma.app`, la misma firma y el mismo `versionCode`. Por eso cada número de versión sirve para las dos.

## La firma: subir NUESTRA clave a Play

Play firma las apps que distribuye («Firma de apps de Play»). Al crear la app en Play Console hay que elegir **usar la clave existente** y subir `Vital/android-firma/soma-release.jks` cifrada con la herramienta PEPK que Play indica en ese paso.

Si Play generara una clave nueva, las apps instaladas desde `/descargar` no podrían actualizarse desde Play. Cada socio tendría que desinstalar y volver a instalar, como pasó con la 0.3.3.

Esa misma clave sirve como clave de subida, o se puede crear después una clave de subida aparte. **Nunca subir la clave sin cifrar ni copiarla fuera de `Vital/`.**

## Primer lanzamiento (cuenta personal)

1. **Usuario:** crear la cuenta en Play Console (25 dólares, verificación de identidad y teléfono).
2. **Usuario:** crear la app «SOMA», con el paquete `site.bancasoma.app`, y configurar la firma como se explica arriba.
3. **Prueba cerrada:** al menos **12 socios** con su correo de Google, **14 días seguidos**. Es obligatorio en las cuentas personales nuevas antes de poder pasar a producción.
4. **Ficha de la tienda:** descripción, ícono de 512 px, gráfico de 1024×500 y capturas.
5. **Formularios:** seguridad de los datos, clasificación de contenido, público objetivo y declaración de servicios financieros.
6. Pedir el paso a producción. Google revisa en días.

## Pendiente antes de pedir producción

- **Política de privacidad** pública en `bancasoma.online`.
- **Borrado de cuenta:** hecho ([eliminar-cuenta.md](eliminar-cuenta.md)). Se pide desde el perfil (web y app); la página pública es `https://bancasoma.online/eliminar-cuenta`. Quien no tiene dinero en el libro se borra entero; quien lo tiene se *cierra*: se borran sus datos personales y quedan nombre y cédula junto a sus pagos. Así se declara en el formulario de seguridad de datos.
- **Política de préstamos personales** de Play: es el riesgo de rechazo. SOMA no presta al público, es una caja de ahorro entre socios, y hay préstamos de una cuota, más cortos que los 60 días que Play pide a las apps de préstamos. Hay que explicarlo en la declaración y, si Play no lo acepta, ajustar lo que muestra la variante Play.

## Cada actualización

1. Subir `expo.version` y `expo.android.versionCode` en `app.json`, como siempre.
2. Compilar `npm run build:play`, con las mismas variables de firma que `build:android`.
3. Subir el AAB a Play Console, en la pista de prueba o en producción, con las notas de la versión. Se puede publicar por fases.
4. Si la versión también va a `/descargar`, compilar y publicar el APK como hasta ahora.

Esto se puede automatizar más adelante con una cuenta de servicio de Play y su API, para que un comando compile y suba el AAB.
