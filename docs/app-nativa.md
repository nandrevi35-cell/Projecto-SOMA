# App nativa (Android)

Decisión del usuario, 2026-12-15: «Nativas para ambos». La app dejó de envolver la web
para el socio y tendrá pantallas nativas también para la administración, una por una.
La razón es que, con una WebView, la app se sentía como una página web dentro de un marco.

## Regla principal: el teléfono solo dibuja

Todo cálculo de dinero (multas, saldos, lo atrasado, el ahorro, el préstamo, el cierre)
lo hace el servidor, con las mismas funciones puras que usa la web
(`lib/memberFinance.ts`, `lib/memberPanel.ts`, `lib/memberCloseout.ts`). El gateway
`/api/mobile/*` (`frontend/src/lib/mobileGateway.ts`) arma un «modelo de vista» ya
calculado y el teléfono lo muestra tal cual.

Así una APK instalada nunca queda con una fórmula de dinero vieja: cambiar una regla
solo requiere desplegar la web, no publicar otra APK. El teléfono solo da formato
(`mobile/src/member/format.ts`: `$20.00`, «15 de diciembre»).

## Ingreso (desde 0.5.0)

- **Vincular la cuenta** (2026-12-16, `docs/vincular-cuenta.md`): la primera vez se entra
  con cédula, contraseña y un código de WhatsApp. Después, con huella, PIN o contraseña.
  Se pueden vincular varias cuentas en el mismo celular. Lo dibuja
  `mobile/src/components/access/AccessFlow.tsx`; las cuentas viven en `mobile/src/access/`.
- **Bloqueo y sin internet** (2026-12-16, `docs/app-sin-internet.md`):
  - Una cuenta vinculada se bloquea al abrir la app o al volver después de un minuto fuera.
  - Sin internet se entra con la huella o el PIN y se ve la última copia guardada en el
    celular.
  - Los gastos e ingresos anotados sin conexión esperan en «Por enviar» y se mandan solos, con
    `requestId` para no duplicarse.

- Nuevo acceso de diciembre de 2026 (PR #158, `docs/activacion-de-cuentas.md`): la
  primera vez, o después de que la administración la restablece, la contraseña es la cédula.
- El login responde `ACTIVATION_REQUIRED`. La app muestra entonces la pantalla nativa
  **«Crea tu contraseña»** (`CreatePasswordScreen`), con las mismas tres comprobaciones
  que la web (`mobile/src/passwordRules.ts`): al menos 8 caracteres, sin la cédula,
  y las dos iguales.
- Al guardar, llama a `POST /api/mobile/auth/change-password` (el gateway solo deja pasar
  `cedula`, `currentPassword` y `newPassword`) y vuelve a entrar sola con la contraseña nueva.
- Ya no hay WebView de `/activar` ni el enlace «Activa o recupera tu cuenta». El ingreso dice:
  - «¿Primera vez en SOMA? Entra con tu cédula como usuario y como contraseña.»
  - «¿Olvidaste tu contraseña?», que la recupera con un código por WhatsApp dentro de la
    app (desde el 2026-12-16, `docs/vincular-cuenta.md`).

## Socio (desde 0.5.0)

Rutas de expo-router, en `mobile/src/app/socio/`:

| Ruta | Pantalla |
| --- | --- |
| `socio/index` | «Mis grupos»: saludo, «Mis finanzas» (si tiene gestión personal) y sus grupos |
| `socio/finanzas` | «Mis finanzas»: ver y gestionar su dinero personal (ver abajo) |
| `socio/[slug]/index` | Inicio: su cierre del año (si ya está aprobado), el frasco del ahorro con los 12 meses, lo atrasado por concepto con la multa que sube cada día, el próximo pago y el préstamo |
| `socio/[slug]/pagos` | Su año mes a mes (toca un mes para ver qué tiene), «Por pagar» con cada multa explicada y «Pagados» |
| `socio/[slug]/prestamo` | Cada préstamo: cuánto capital devolvió, cuánto le falta y sus cuotas como un camino |
| `socio/[slug]/grupo` | Las reglas del grupo en palabras simples y los socios, con nombre completo |

- **Datos:** todo viene de una sola llamada, `GET /api/mobile/member/groups/:slug`
  (`buildMemberGroupView` en `frontend/src/lib/mobileMemberView.ts`), limitada al socio
  del token (un admin recibe 403). Lee de Nest: `member-view`, sus cargos, sus préstamos,
  `/time` (respeta el reloj simulado) y su cierre aprobado. Las líneas no llevan el cargo
  completo, solo lo que se dibuja.
- **Caché:** `useMemberGroup` guarda la última respuesta en memoria. Al cambiar de pestaña
  los datos aparecen al instante y se refrescan por detrás. Al deslizar hacia abajo se recarga.
  Nada de dinero se guarda en el disco del teléfono.
- **El `slug` en las pestañas:** con `expo-router/js-tabs`, `useLocalSearchParams` dentro
  de una pestaña no trae el `[slug]` del padre. El layout del grupo lo pasa con el contexto
  `MemberGroupSlug`.
- **Sesión:** `SessionProvider` (`mobile/src/sessionContext.tsx`), en `app/_layout.tsx`, la
  comparten el ingreso, el socio y la gestión. Un 401 del gateway cierra la sesión con el
  motivo («Se inició sesión en otro dispositivo…»).
- **Atrás:**
  - En «Mis grupos» (la raíz, porque el ingreso hace `Redirect` a `/socio`) manda la app
    al fondo (`plugins/with-back-to-background.cjs`).
  - Dentro de un grupo vuelve por las pestañas visitadas y luego a «Mis grupos».

Falta en el socio nativo:

- Pedir un préstamo y ver sus solicitudes.
- Las sugerencias «camino al 65 %».
- La cuenta adicional (`?cuenta=`).
- El detalle completo del cierre (recibo por bolsa).
- En «Mis finanzas»: configurar y conciliar el interés del banco (se ve, pero se cambia en la web).

Hasta entonces, eso se hace en la web.

### «Mis finanzas» (desde 0.5.0, 2026-12-16)

El socio gestiona su dinero personal desde la app, lo mismo que en `/dashboard/personal`:

- **Encabezado:** «Total bajo gestión» en tres partes (dinero propio, caja de los grupos que
  administra y Fondos de SOMA) con su barra, o «Tu saldo» si no suma grupos. Debajo, el
  saldo personal de los últimos meses en columnas.
- **Resumen** (pestaña inicial, desde el 2026-12-16): «¿Cómo va tu mes?» (entró, salió, lo
  que queda y en qué se fue), Por pagar / Por cobrar, «Requiere atención» con «Ya pagué» y
  «Me devolvió», sus metas, el interés del banco y **«Grupos que administras»**, donde suma
  o quita grupos (`POST groups`, `POST groups/:id/unlink`).
- **Movimientos con grupos vinculados** (desde el 2026-12-16, como la web tras el PR #167): el
  estado de cuenta de **toda la cuenta del banco**. Muestra el saldo al empezar y hoy, lo que
  entró y salió, y cada pago, préstamo o salida de la caja de los grupos con la etiqueta del grupo
  y el saldo de la cuenta que dejó. Debajo de cada pago va su multa al Fondo SOMA, que no mueve el
  saldo. Filtros Todos / Míos / Grupos. Sin grupos vinculados sigue el estado de cuenta propio.
  El Resumen también lista «Últimos movimientos» (de toda la cuenta si hay grupos), y la gráfica
  del encabezado es la del saldo de toda la cuenta.
- **Interés:** el próximo interés, este mes, este año y desde el inicio, los últimos 14 días
  en barras y cada día acreditado. Solo si el backend devuelve el bloque de interés.
- **Fondos de SOMA:** las multas de sus grupos que pasaron al Fondo SOMA
  (`docs/multas-al-fondo-soma.md`), por tipo y por mes, con el saldo que dejó cada una.
  Aparece si tiene grupos o multas.
- **Historial:** el mes con lo que entró y salió, el interés del banco en una sola línea y
  cada día con el saldo con que cerró. Se puede ir a meses anteriores.
- **Planes:** pagos por realizar (también los que se repiten cada semana, mes o año) y gastos
  o ingresos previstos. Desde ahí se marca «Ya pagué» / «Ya lo recibí», se pospone, se edita
  o se quita.
- **Metas:** crear, apartar, sacar, editar y archivar.
- **Me deben:** préstamos que dio y sus abonos.
- Los botones «Gasto» e «Ingreso» del encabezado registran un movimiento.

Cómo funciona:

- **Lectura:** `GET /api/mobile/personal?month=AAAA-MM` devuelve el tablero de
  `/personal-management/me` más `statement_view`, `overview_view` y `soma_fund_view`
  (`frontend/src/lib/mobilePersonalView.ts`). `overview_view` usa las mismas cuentas que
  `Overview.tsx` (también los anchos y altos de las barras) y `soma_fund_view` las de
  `somaFund.ts`. `GET /api/mobile/personal/groups` lista los grupos que puede sumar.
  `account_view` (`buildMobileAccountStatement`) es el estado de cuenta de toda la cuenta, con
  las funciones de `account.ts` de la web; `null` sin grupos vinculados. `statement_view` se arma con las mismas
  funciones de la web (`statementDays`, `recentWithoutInterest`): los días con su saldo de
  cierre (calculado en el backend) y el interés diario resumido. El teléfono no suma dinero.
- **Escrituras:** `POST`/`PUT /api/mobile/personal/...` pasan a
  `/personal-management/me/...` solo si están en la lista cerrada `personalWriteRoute`:
  movimientos, pagos por realizar (crear, confirmar, posponer, quitar), planes (crear,
  editar, cumplir, cancelar), metas (crear, editar, mover, archivar), préstamos (crear,
  abonar, posponer) y grupos que administra (sumar, quitar). Solo para socios (un admin recibe 403), ids como UUID. El cuerpo
  llega tal cual al backend, que lo valida con sus DTO y resuelve `me` con la sesión.
- **Formularios** (`mobile/src/member/finance/`):
  - Envían los mismos cuerpos que `frontend/.../personal/Forms.tsx`.
  - Se abren en hojas que suben desde abajo, con montos grandes.
  - Tienen un calendario propio (`kit.tsx`), así no se suma ninguna dependencia nativa.
  - El abono lleva una clave de idempotencia (`requestId`).
  - Los errores del backend se muestran dentro del formulario.

## Pantalla de arranque

`expo-splash-screen` (app.json) muestra el isotipo claro (`assets/soma-splash.png`) sobre
el verde de la marca. Sin el plugin, Android mostraba la imagen de relleno de Expo: una
cuadrícula gris con círculos sobre blanco, que parecía una «x». `app/_layout.tsx` la
mantiene hasta que la sesión guardada terminó de leerse (o 5 s como máximo).

## Administración (por fases)

Sigue en la WebView autenticada (`AdminWorkspace` + `ManagementView`) mientras cada pantalla
pasa a ser nativa. La lista de grupos ya es nativa (`AdminGroupsHome`). Cada pantalla nativa
nueva sigue la misma regla: el gateway calcula y el teléfono dibuja. La WebView queda como
respaldo para lo que aún no se migró.

**Una sola WebView viva (0.6.1, 2026-12-17).** Antes cada toque en las pestañas de abajo (Miembros,
Caja, Reportes, Configuración) o en un grupo recreaba la WebView: entregar la sesión
(`/api/mobile-session`), recargar la página, el JavaScript y todos los datos del grupo, varios
viajes de 0,25–0,55 s cada uno. Ahora `AdminWorkspace` crea una sola WebView al entrar (escondida
detrás de la lista nativa de grupos, así ya está lista al tocar el primero) y nunca la destruye;
cambiar de pantalla llama a `ManagementView`'s `go(path)`, que inyecta
`window.__somaNavigate(path)`: el puente de `MobileAdminShell` (solo con la cookie
`soma_mobile_shell`, solo rutas de `managementTarget`, `lib/mobileTargets.ts`) hace
`router.replace`, así que el grupo ya cargado solo cambia de pestaña, como en la web, y el
historial no crece (Atrás sigue llevando a la lista). Con una web sin el puente, la página se
carga con `location.assign` usando la cookie que ya tiene. Un toque antes de que la página termine
de cargar queda en espera y se aplica al terminar. Escondida, la página no atiende Atrás ni decide
qué pantalla se ve. La lista nativa de grupos también se dibuja con la última copia. Ojo: Android dispara `onLoadStart` también en cada pushState/replaceState (sin `onLoadEnd`), así que «la página no está lista» se decide solo con `nativeEvent.loading`; con cualquier `onLoadStart` las pestañas se quedaban esperando tras el primer salto (encontrado en la copia local, `docs/copia-local.md`).

**Caja nativa (2026-12-18).** La pestaña Caja de un grupo (en `AdminWorkspace` y en
`socio/administrar/[slug]` del administrador de grupo) ya no es la web: `mobile/src/manage/NativeCash.tsx`
dibuja «Por cobrar hoy» (lo atrasado del grupo con sus multas, cuántos socios están atrasados,
lo abierto del año y cuántos están al día), un buscador (sin acentos, por cualquier palabra del
nombre), filtros Todos / Atrasados / Al día y la lista de socios ordenada por lo atrasado (mayor
primero), luego por el próximo vencimiento y por nombre completo. Tocar un socio abre su detalle
(atrasado hoy, cuánto sube la multa por día, ahorrado, préstamos y cada valor pendiente con su
multa explicada). Todo sale de `GET /api/mobile/manage/groups/:slug/cash` y `.../members/:id`,
calculado por `frontend/src/lib/mobileCashView.ts` con `enrichAll` + `buildDueSummary` (el detalle
es `buildMemberGroupView`): cada número es exactamente el que ese socio ve en su propia app.
Quién puede pedirlo lo decide el backend (`/groups/:id`, `/charges/group/:id` y `/loans/group/:id`
con `@GroupAdmin('read')`). Se dibuja con la última copia y se refresca por detrás, como el socio.

**Registrar pago** sigue en la web: el botón abre en la misma WebView
`/admin/groups/<slug>?tab=pagos&pay=<id>` (`managementTarget`/`groupAdminTarget` lo permiten solo
con un UUID) y `PagosTab` abre directamente el panel de pago de ese socio; al cerrarlo la web quita
`pay` de la dirección, la app lo ve (`showsNativeCash`, `useNativeCash`) y vuelve a su Caja
pidiendo la lista de nuevo. Atrás dentro del panel hace lo mismo.

**Sensación de app, no de sitio (2026-12-18).** Todos los botones de la app usan
`components/Tap.tsx` (el `Pressable` de React Native no da ninguna señal al tocarlo; este se
aclara). La WebView de gestión inyecta `appFeelScript` (`mobile/src/webPanel.ts`) antes de
cargar: sin destello gris al tocar, sin menú de copiar al mantener presionado (sí en los campos),
sin rebote ni brillo al final, sin barras de desplazamiento; y `textZoom={100}`, sin zoom con dos
dedos, fondo papel mientras carga. Ojo al medir: «SOMA local» con Metro en modo desarrollo es
varias veces más lenta que el APK firmado; para medir de verdad usa `copia-metro-rapido`
(`docs/copia-local.md`).

**Comprobantes nativos (2026-12-18).** «Revisar Pagos» del administrador de SOMA
(`/admin/receipt-review`, panel `receipts` de `AdminWorkspace`) es la pantalla nativa
`mobile/src/manage/NativeReceipts.tsx`: arriba cuántos faltan por resolver (sin identificar,
fallos técnicos), luego «Por resolver» y «Resueltos» (los 25 últimos), cada uno con su foto,
monto, banco, socio y grupo. Al tocar uno se abre su ficha con la foto (se amplía al tocarla), lo
que leyó SOMA, la causa y las acciones que el servidor permite: **Registrar pago** (abre el panel
de pago web de ese socio, `?tab=pagos&pay=<id>`, como la Caja), **Reintentar lectura** y
**Descartar** con los mismos motivos que la web, confirmados con `SomaDialog`. Un duplicado o
algo que no es un pago nunca ofrece registrar. El gateway (`manage/receipts`, solo rol `admin`:
un administrador de grupo nunca ve el Revisar Pagos global) arma la vista con
`lib/mobileReceiptsView.ts`, y el desenlace y la causa de cada comprobante salen de
`lib/receiptOutcome.ts`, que también usa la web; la foto pasa por
`manage/receipts/:id/image` solo si es una imagen. La conclusión auditable («Causa verificada»)
y el texto del OCR siguen en la web.

Orden propuesto para lo que sigue: Préstamos y solicitudes, el pago mismo (registrar sin la
web), Resumen y, al final, Configuración.

## Probar sin teléfono

Expo web (`npm run web` en `mobile/`, con `EXPO_PUBLIC_API_URL` apuntando a un `next dev`
local) muestra las mismas pantallas. El gateway no manda CORS, así que entre Expo web y
`next dev` hace falta un proxy que lo agregue. Para la 0.5.0 se usó un backend falso con un
socio de prueba, que no está en el repo. En web la sesión no se guarda entre recargas,
porque SecureStore solo existe en el teléfono. Lo nativo (Atrás, teclado, actualización)
solo se prueba en un teléfono.
