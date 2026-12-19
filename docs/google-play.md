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

- **Política de privacidad:** hecha, `https://bancasoma.online/privacidad` (`frontend/src/app/privacidad/page.tsx`). Está enlazada desde la portada, desde el perfil (web y app) y desde `/eliminar-cuenta`. Responsable: Nixon Josué Andrade Vélez, Santo Domingo, Ecuador, elnixjo@gmail.com. Si cambia lo que SOMA guarda o con quién lo comparte, se actualiza la página y su fecha.
- **Borrado de cuenta:** hecho ([eliminar-cuenta.md](eliminar-cuenta.md)). Se pide desde el perfil (web y app); la página pública es `https://bancasoma.online/eliminar-cuenta`. Quien no tiene dinero en el libro se borra entero; quien lo tiene se *cierra*: se borran sus datos personales y quedan nombre y cédula junto a sus pagos. Así se declara en el formulario de seguridad de datos.
- **Préstamos:** decisión del usuario del 2026-12-19: SOMA se presenta como **gestor de ahorro de grupos**, no como entidad de préstamo. Es lo que es: no presta dinero ni lo capta del público. Los préstamos son acuerdos internos del grupo entre sus socios, y SOMA solo los registra. Las respuestas están abajo, en «Respuestas para Play Console». Si Play lo rechaza igual, se ajusta lo que muestra la variante Play.

## Cada actualización

1. Subir `expo.version` y `expo.android.versionCode` en `app.json`, como siempre.
2. Compilar `npm run build:play`, con las mismas variables de firma que `build:android`.
3. Subir el AAB a Play Console, en la pista de prueba o en producción, con las notas de la versión. Se puede publicar por fases.
4. Si la versión también va a `/descargar`, compilar y publicar el APK como hasta ahora.

Esto se puede automatizar más adelante con una cuenta de servicio de Play y su API, para que un comando compile y suba el AAB.

## Respuestas para Play Console

Las preparé para copiarlas tal cual. Si una pregunta de la consola no está aquí, la respuesta sale de la política de privacidad.

### Ficha de la tienda

- **Nombre:** SOMA — Ahorro en grupo
- **Descripción breve** (80 caracteres como máximo): Lleva las cuentas de tu grupo de ahorro: aportes, pagos y lo que te toca.
- **Descripción completa:**

  > SOMA es la libreta de tu grupo de ahorro comunitario. Ahí ves, en tu celular, todo lo que el grupo lleva de ti.
  >
  > • Cuánto llevas ahorrado en el año y lo que pagaste mes a mes.
  > • Lo que te falta pagar y cuándo vence, con cualquier multa explicada.
  > • Tus comprobantes: envías la foto de tu transferencia por WhatsApp y SOMA la registra.
  > • Lo que te toca en el cierre del año.
  > • Mis finanzas: tus propios movimientos, planes y metas.
  > • Entras con tu huella o un PIN, y tus datos se ven aunque no tengas internet.
  >
  > SOMA no es un banco ni presta dinero: solo lleva las cuentas que el grupo y su administración acuerdan. Para usarla necesitas ser socio de un grupo que use SOMA.
- **Categoría:** Finanzas, porque es donde la buscan las cajas de ahorro. Si Google pide más requisitos por esa categoría, la alternativa es Productividad.
- **Correo de contacto:** elnixjo@gmail.com · **Sitio web:** https://bancasoma.online · **Política de privacidad:** https://bancasoma.online/privacidad
- **Gráficos:**
  - ícono de 512 px: sale de `frontend/public/brand/soma-app.svg`, con `rsvg-convert`;
  - gráfico de 1024×500 y capturas del teléfono: salen del emulador con la copia local (`docs/copia-local.md`), **con datos de la semilla, nunca de la copia `real`**.

### Acceso a la app (revisión de Google)

Google pide una cuenta para revisarla. Se crea en producción un **grupo de demostración** con un socio de prueba, con datos inventados y sin teléfono real. Su cédula y su contraseña se escriben solo en Play Console y en `Vital/SECRETS_VAULT.md`.

### Declaración de funciones financieras

- La pregunta es qué funciones financieras ofrece la app. La respuesta es **ninguna de las de la lista**: SOMA no da préstamos personales, no presta ni intermedia dinero, no hace pagos ni transferencias, no es billetera ni banca, y no tiene criptomonedas ni inversiones.
- Si piden explicarlo: «SOMA es un registro contable para grupos de ahorro comunitarios. Los socios hacen sus aportes y pagos directamente a la cuenta bancaria de su grupo; SOMA registra esos movimientos. Los préstamos son acuerdos internos del grupo entre sus propios socios, decididos por la administración del grupo; SOMA solo anota el plan de pagos. La app no ofrece crédito al público ni mueve dinero.»

### Seguridad de los datos

| Pregunta | Respuesta |
|---|---|
| ¿Recopila o comparte datos? | Recopila: sí. Comparte con terceros: **no**. Los proveedores que solo hacen funcionar SOMA no cuentan como compartir. |
| ¿Cifrado en tránsito? | Sí (HTTPS) |
| ¿Se puede pedir el borrado? | Sí, desde la app y en https://bancasoma.online/eliminar-cuenta |
| Información personal | Nombre, correo, teléfono, otra información (cédula, fecha de nacimiento, sexo). Todo es obligatorio salvo el correo. El propósito es la funcionalidad de la app y la administración de la cuenta. |
| Información financiera | «Otra información financiera»: aportes, pagos y préstamos del grupo, y Mis finanzas. El propósito es la funcionalidad de la app. |
| Fotos | No desde la app: los comprobantes llegan por WhatsApp, no por la app. Si algún día la app sube comprobantes, se marca «Fotos». |
| Mensajes | No desde la app |
| Ubicación, contactos, audio, salud, navegación, publicidad, analítica | No |
| Identificadores del dispositivo | No. La llave del celular vinculado es un número al azar de SOMA, no un identificador del dispositivo. |

### Clasificación de contenido

En el cuestionario IARC se responde «No» a todo: violencia, sexo, lenguaje, drogas, juegos de azar, interacción entre usuarios, compras y ubicación. La categoría es «Utilidad, productividad, comunicación u otra».

### Público objetivo

Solo **18 años o más**. La app no está pensada para niños. A un menor que sea socio lo registra la administración, y sus avisos van a un adulto responsable.

### Anuncios

La app no tiene anuncios.
