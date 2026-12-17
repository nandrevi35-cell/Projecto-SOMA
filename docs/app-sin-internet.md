# La app sin internet y el bloqueo al salir (desde 0.5.0)

Decisión del usuario, 2026-12-16:

- Al cerrar la app o al salir de ella, la sesión se cierra y se vuelve a entrar con la huella,
  como en la app de un banco.
- Se puede entrar sin internet.
- Lo que el socio anota en «Mis finanzas» sin internet se envía después, sin perderse.

Esta decisión reemplaza la regla anterior de «nunca se guarda dinero en el disco del teléfono».

## Bloqueo

`mobile/src/sessionContext.tsx` aplica el bloqueo a una **cuenta vinculada** a este celular
(`docs/vincular-cuenta.md`):

- **Al abrir la app** no se reusa la sesión guardada. Se borra y el ingreso abre directo en esa
  cuenta (`lockedSubject`). La huella se pide sola.
- **Al volver después de 1 minuto o más** fuera de la app (`LOCK_AFTER_MS`, evento `background`
  de `AppState`), pasa lo mismo. Una salida corta (contestar un mensaje) no bloquea.

Una cuenta que entró con contraseña y nunca se vinculó (solo pasa en la vista previa web)
conserva el comportamiento anterior.

## Entrar sin internet

En la pantalla de la cuenta, si `POST /auth/device-login` falla **por conexión** (`ApiError`
con `status 0`), `enterOffline` en `AccessFlow.tsx` abre una sesión sin internet:

| Forma de entrar | Sin internet |
|---|---|
| Huella | Sí: la huella ya se confirmó en el celular |
| PIN | Sí, comparado con la copia guardada (ver abajo) |
| Contraseña | No: la contraseña solo la comprueba el servidor. Se le dice que use huella o PIN |
| Administrador | No: la gestión necesita internet |

Reglas de la sesión sin internet:

- La sesión (`Session.offline = true`) **no tiene token** y vive solo en memoria
  (`saveSession` la ignora).
- `api()` no llama al servidor con ella. Devuelve un error de conexión y las pantallas muestran
  la copia guardada.
- **Cada 20 s** (y al volver a la app) se intenta `auth/device-login` con el mismo vínculo y el
  mismo PIN. Al lograrlo la sesión pasa a ser real sin que el socio haga nada.
- Si el servidor responde que el vínculo ya no sirve (`LINK_REVOKED`, 401, 403), se vuelve al
  ingreso.

**El PIN sin internet**: cada vez que el servidor acepta el PIN (al crearlo o al entrar), el
celular guarda una copia en `expo-secure-store` (`soma.pin.<linkId>`). SecureStore la cifra con
una llave del Keystore de Android, igual que la llave del vínculo.

- Sin internet, el PIN se compara con esa copia.
- 5 fallos seguidos la borran, y desde ahí hace falta conexión.
- Desvincular la cuenta la borra.
- Una cuenta que nunca usó su PIN con internet en esta versión todavía no tiene copia, y se le
  pide entrar una vez con conexión.

## Copia de lo último visto

`mobile/src/offline/` guarda la última respuesta de cada pantalla en la carpeta privada de la app
(`expo-file-system`, `Paths.document/soma-offline/<id de la cuenta>/`), que otra app no puede
leer:

| Archivo | Pantalla |
|---|---|
| `groups` | «Mis grupos» |
| `personal-<mes>` | «Mis finanzas», un archivo por mes visto (el mes en curso también alimenta la tarjeta de «Mis grupos») |
| `profile` | «Mi perfil» |
| `group-<slug>` | Inicio, Pagos, Préstamo y Grupo de cada grupo |

- `loadWithCopy` pide al servidor y guarda la copia. Sin conexión devuelve la copia con la hora
  en que se guardó, y las pantallas muestran «Sin internet · Ves lo que se guardó el…»
  (`OfflineBanner`).
- Es la misma respuesta ya calculada por el servidor. El teléfono sigue sin sumar dinero.
- Desvincular la cuenta borra su carpeta y su copia en memoria.

### Con internet: al instante (2026-12-17)

La red hasta el servidor cuesta 0,25–0,55 s por petición (Cloudflare → túnel → VPS; dentro del
servidor cada salto web→backend son 10–60 ms), así que esperar la respuesta para dibujar se notaba.
Ahora las pantallas no esperan:

- **La copia se dibuja primero.** `loadWithCopy(path, session, key, onCopy)` pide al servidor y, a
  la vez, entrega a `onCopy` la última copia (de memoria, o del archivo del celular tras abrir la
  app). La pantalla la dibuja sin aviso y la respuesta nueva la reemplaza en cuanto llega. Las
  pantallas solo llenan con la copia lo que aún está vacío, así que una copia tardía nunca tapa la
  respuesta nueva. El aviso «Sin internet» sigue siendo solo para cuando la respuesta no llega.
- **Memoria por cuenta, no por sesión.** La copia en memoria (`peekCopy`) vive mientras viva el
  proceso de la app, también tras bloquearse; así el primer dibujo de cada pantalla ya trae datos.
- **Precarga.** Cuando «Mis grupos» recibe la lista, trae por detrás cada grupo y «Mi perfil»
  (`prefetch`); la tarjeta de finanzas pide el mismo `personal?month=<mes>` que «Mis finanzas».
  Una petición en curso se comparte: la pantalla no la repite.
- Se probó dejar que el gateway verificara la sesión en paralelo con los datos: ahorraba un salto
  interno (10–60 ms) pero rompía la regla de que, con la sesión reemplazada, no se consulta nada
  más. No compensa.
- La administración sigue siendo el panel web dentro de la app (WebView): esto no la acelera.

## Anotar sin internet

Solo los **gastos e ingresos** de «Mis finanzas» (`POST personal/transactions`). Los demás
formularios (planes, metas, préstamos, grupos) muestran «Estás sin internet».

1. Cada gasto o ingreso nuevo lleva un `requestId` (UUID) **desde el primer intento**.
2. Sin sesión real, o si el envío falla por conexión, va a la cola `queue` de esa cuenta.
3. «Por enviar (N)» lo lista en «Mis finanzas» tal cual, **sin sumarlo a ningún saldo**: el saldo
   lo da el servidor cuando llega.
4. Con sesión real, `sendQueued` manda la cola en orden: al entrar, al reconectarse y al volver a
   la app. Al terminar, las pantallas vuelven a pedir sus datos (`syncVersion`).
   - Un corte de conexión o de sesión (0, 401, 5xx) detiene el envío y deja lo que falta para
     después.
   - Un rechazo del servidor (por ejemplo, una categoría que ya no existe) marca ese movimiento
     con el motivo. Se queda a la vista con un botón para quitarlo.
5. **No se duplica**: el backend guarda `personal_transactions.request_id` (migración
   `1789320000000`, índice único parcial `(user_id, request_id)`). Un `requestId` repetido
   devuelve el movimiento ya creado, también con dos envíos a la vez
   (`test/personal-transaction-request-db.e2e-spec.ts`). Antes de aplicar la migración el
   servicio inserta como siempre (`hasTransactionRequestId`).
6. Desvincular una cuenta con movimientos por enviar avisa cuántos se perderían.

## Probar

En la vista previa web (`docs/app-nativa.md` → «Probar sin teléfono»):

1. Vincula la cuenta con un PIN, abre «Mis finanzas» y un grupo para que se guarden.
2. Corta la conexión en la consola, reemplazando `window.fetch` por uno que rechace.
3. Pulsa «Salir» y entra con el PIN. Debe aparecer el aviso «Sin internet».
4. Anota un gasto. Debe quedar en «Por enviar».
5. Devuelve el `fetch` original. En unos 20 s la sesión se vuelve real, el gasto se envía y el
   saldo lo incluye.

El bloqueo se prueba disparando `visibilitychange` con `document.visibilityState` en `hidden` y
`Date.now` adelantado 61 s.
