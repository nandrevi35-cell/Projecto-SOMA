# Auditoría de rendimiento — diciembre de 2026

Medición del 8 de diciembre de 2026 sobre `dev` en `40f1bc2` (PR #117), el mismo código que
corría en producción. Cómo repetirla: [rendimiento.md](rendimiento.md).

## Resumen

- **Lo más pesado era el detalle de grupo de la administración**: 483 KB de JavaScript
  comprimido antes de poder pintar, porque todas sus pestañas y modales viajaban juntos en un
  bloque de 1 MB. Con carga por pestaña quedó en 212 KB (−56 %), y en un celular lento la pestaña aparece en 2,6–2,9 s en vez de 4,2–4,7 s.
- **El reloj global se renovaba cada segundo** y con él toda la página del grupo y el
  recálculo de multas del socio. Ahora va por minuto: el hilo principal queda quieto cuando
  nadie toca nada.
- **`/login` salía vacía del build** y en un celular lento se veía recién al hidratar. Es la
  página a la que vuelve cada socio cuando vence su sesión de 12 h. LCP: 2,25 s → 1,21 s.
- **La mayor latencia no es del código sino de la distancia**: Cloudflare atiende desde
  Guayaquil, pero el VPS está en Europa (~210 ms de ida y vuelta). Cada página o llamada a
  `/api` paga ~250–300 ms antes de empezar, y las cadenas de llamadas en serie lo multiplican.
- Lo que ya estaba bien: los archivos estáticos se sirven `immutable` y desde la caché de
  Cloudflare; el service worker hace que una visita repetida no descargue JavaScript (LCP
  ~0,4–0,5 s en producción); páginas y `/api` nunca se guardan; CLS ≈ 0 en casi todo.

## Cómo se midió

- **Local**: build de producción (`next build && next start`) de la base en el puerto 3200 y
  del cambio en el 3201, contra el mismo backend local compilado (`node dist/main`) y la base de
  datos local con las migraciones al día. Credenciales de prueba locales (un administrador
  propio del backend local y un socio de la base de demostración con contraseña de prueba).
- **Producción**: solo las páginas públicas (`https://bancasoma.online`), sin iniciar sesión.
- `scripts/perf/measure.mjs` con Chrome sin cabeza. **Celular**: 375×812, CPU 4× más lenta,
  4G lenta (150 ms, 1,6 Mb/s). **Escritorio**: 1440×900, 40 ms, 10 Mb/s. Mediana de 3 corridas
  (5 en producción), base y cambio alternados en cada corrida.
- Datos locales: el grupo de demostración tiene 10 socios y 282 cargos; en producción, el grupo
  2026 tiene 26 socios, 857 cargos, 48 préstamos y 240 comprobantes, y el 2027, 30 socios y 696
  cargos (≈3 veces más). Lo que depende del tamaño de los datos (respuestas, cálculo) pesa más
  en producción que en estas tablas.
- INP no se puede medir sin interacciones reales. En su lugar: TBT (tareas largas durante la
  carga) y el **trabajo en reposo** (ms del hilo principal en 10 s sin tocar nada, con la CPU
  frenada), que es lo que retrasa un toque.

## Producción, páginas públicas

Perfil mobile, 5 corridas (mediana). 2026-12-08.

| Ruta | TTFB ms | FCP ms | LCP ms | TBT ms | CLS | JS KB | Total KB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | 590 | 2188 | 2864 | 155 | 0.000 | 196 | 356 |
| `/registro` | 275 | 1696 | 1696 | 157 | 0.000 | 193 | 326 |
| `/login` | 267 | 2336 | 2336 | 0 | 0.000 | 185 | 315 |
| `/descargar` | 236 | 1520 | 1520 | 101 | 0.000 | 156 | 292 |
| `/ayuda/prestamo` | 238 | 1788 | 2488 | 101 | 0.000 | 153 | 359 |

Perfil desktop, 3 corridas (mediana). 2026-12-08.

| Ruta | TTFB ms | FCP ms | LCP ms | TBT ms | CLS | JS KB | Total KB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | 281 | 600 | 720 | 0 | 0.075 | 196 | 360 |
| `/registro` | 245 | 540 | 1356 | 0 | 0.000 | 193 | 327 |
| `/login` | 367 | 760 | 760 | 0 | 0.000 | 185 | 316 |
| `/descargar` | 237 | 516 | 516 | 0 | 0.000 | 157 | 292 |
| `/ayuda/prestamo` | 240 | 576 | 696 | 0 | 0.000 | 195 | 401 |

Visita repetida (app instalada, caché y service worker): JavaScript descargado 0 KB en todas, LCP
0,35–0,50 s. El service worker y la caché funcionan como se diseñaron.

El TTFB del HTML en producción (240–300 ms sin freno de red; 590 ms en la portada fría) es casi
todo distancia: el borde de Cloudflare está en Guayaquil (`cf-ray …-GYE`, conexión en 11 ms) y
el VPS en Europa (ping 200–245 ms). Una llamada a `/api/build-id`, que no hace nada, tarda
280–350 ms desde aquí.

## Local: base → cambio

### Celular, primera visita (todas las rutas, con los tres cambios)

Perfil mobile, 3 corridas (mediana), base → cambio. 2026-12-08.

| Ruta | FCP ms | LCP ms | TBT ms | CLS | JS KB | Total KB | Reposo ms/10 s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | 1276 → **1320** | 3232 → **2424** | 157 → **106** | 0.000 | 204 | 367 | 134 |
| `/registro` | 1224 → **1208** | 1224 → **1208** | 135 → **157** | 0.000 | 200 | 335 → **312** | 1 |
| `/login` | 2252 → **1212** | 2252 → **1212** | 0 → **106** | 0.000 | 192 → **156** | 324 → **267** | 2 → **1** |
| `/descargar` | 1236 → **1228** | 1236 → **1228** | 104 → **103** | 0.000 | 162 | 301 → **277** | 1 |
| `/ayuda/prestamo` | 1200 → **1212** | 1200 → **1212** | 102 → **104** | 0.000 | 159 | 300 → **277** | 1 → **2** |
| `/dashboard` | 1224 → **1200** | 2444 → **2328** | 143 → **139** | 0.000 | 181 → **183** | 330 → **309** | 9 → **2** |
| `/groups/<grupo>` | 1220 → **1192** | 2616 → **2488** | 160 → **164** | 0.000 | 202 → **201** | 360 → **334** | 46 → **2** |
| `/groups/<grupo>/pagos` | 1216 → **1208** | 2500 → **2388** | 155 → **157** | 0.000 | 183 → **184** | 337 → **314** | 57 → **1** |
| `/groups/<grupo>/prestamo` | 1224 → **1200** | 2728 → **2628** | 163 → **160** | 0.000 | 199 → **202** | 355 → **333** | 55 → **2** |
| `/groups/<grupo>/miembros` | 1224 → **1196** | 2492 → **2376** | 158 → **162** | 0.000 | 182 | 338 → **314** | 38 → **1** |
| `/dashboard/personal` | 1220 → **1196** | 2532 → **2408** | 165 → **171** | 0.000 | 220 → **221** | 362 → **339** | 10 → **2** |
| `/admin/groups` | 1172 → **1216** | 1172 → **1216** | 146 → **135** | 0.000 | 213 → **215** | 354 → **357** | 85 → **12** |
| `/admin/groups/<grupo>?tab=overview` | 4184 → **2752** | 4184 → **3032** | 0 → **1** | 0.000 | 501 → **228** | 655 → **360** | 179 → **14** |
| `/admin/groups/<grupo>?tab=pagos` | 4360 → **2864** | 4360 → **3164** | 0 | 0.000 | 501 → **228** | 660 → **365** | 159 → **12** |
| `/admin/groups/<grupo>?tab=reportes` | 4200 → **2736** | 4720 → **3576** | 0 | 0.000 | 501 → **228** | 677 → **382** | 98 → **16** |
| `/admin/groups/<grupo-2027>?tab=capital` | 4028 → **2652** | 4392 → **3332** | 0 → **4** | 0.000 | 501 → **228** | 645 → **350** | 96 → **12** |
| `/admin/receipt-review` | 1176 → **1208** | 2508 → **2480** | 145 → **138** | 0.033 | 214 → **217** | 356 → **359** | 52 → **12** |
| `/admin/personal/:id` | 1168 → **1208** | 2924 → **2840** | 159 → **152** | 0.000 | 266 → **268** | 413 → **416** | 74 → **13** |

En esta primera corrida el detalle de grupo todavía usaba `next/dynamic`. Con la versión final (`lazyComponent` y la pestaña abierta pedida al montar), 5 corridas:

Perfil mobile, 5 corridas (mediana), base → cambio. 2026-12-08.

| Ruta | FCP ms | LCP ms | JS KB | Total KB | Reposo ms/10 s |
| --- | ---: | ---: | ---: | ---: | ---: |
| `/admin/groups/<grupo>?tab=overview` | 4180 → **2764** | 4180 → **2764** | 501 → **256** | 655 → **388** | 180 → **53** |
| `/admin/groups/<grupo>?tab=pagos` | 4364 → **2856** | 4364 → **2856** | 501 → **338** | 660 → **473** | 161 → **57** |
| `/admin/groups/<grupo>?tab=reportes` | 4192 → **2768** | 4712 → **2768** | 501 → **257** | 677 → **389** | 102 → **54** |
| `/admin/groups/<grupo-2027>?tab=capital` | 4024 → **2608** | 4392 → **2608** | 501 → **244** | 645 → **362** | 99 → **51** |

El reposo del detalle de grupo (≈53 ms) incluye ahora la precarga de las pestañas de la barra inferior, que ocurre justamente en ese momento de reposo.

`/login` pasa de TBT 0 a 106 ms porque antes no pintaba nada hasta hidratar: la hidratación caía antes del primer pintado y no contaba. La portada (`/`) no cambió; la diferencia de LCP es ruido (su H1 animado varía 2,4–3,6 s entre corridas).

### Celular, visita repetida (caché y service worker)

Perfil mobile (visita repetida), 3 corridas (mediana), base → cambio. 2026-12-08.

| Ruta | FCP ms | LCP ms | JS KB | Total KB |
| --- | ---: | ---: | ---: | ---: |
| `/` | 156 → **168** | 1072 → **1076** | 0 | 15 |
| `/registro` | 112 → **108** | 112 → **108** | 0 | 1 |
| `/login` | 144 → **88** | 144 → **88** | 0 | 1 |
| `/descargar` | 72 | 72 | 0 | 5 |
| `/ayuda/prestamo` | 96 | 96 | 0 | 6 |
| `/dashboard` | 68 | 340 → **344** | 0 | 17 |
| `/groups/<grupo>` | 80 → **76** | 392 | 0 | 24 |
| `/groups/<grupo>/pagos` | 76 → **72** | 404 → **408** | 0 | 21 |
| `/groups/<grupo>/prestamo` | 72 → **80** | 548 → **552** | 0 | 22 |
| `/groups/<grupo>/miembros` | 80 → **72** | 392 → **384** | 0 | 23 |
| `/dashboard/personal` | 72 → **68** | 328 → **316** | 0 | 10 |
| `/admin/groups` | 116 | 116 | 0 | 5 |
| `/admin/groups/<grupo>?tab=overview` | 540 → **492** | 540 → **776** | 0 | 21 |
| `/admin/groups/<grupo>?tab=pagos` | 736 → **680** | 736 → **980** | 0 | 26 |
| `/admin/groups/<grupo>?tab=reportes` | 568 → **492** | 1088 → **1348** | 0 | 43 |
| `/admin/groups/<grupo-2027>?tab=capital` | 408 → **412** | 772 → **1072** | 0 | 11 |
| `/admin/receipt-review` | 100 → **104** | 356 → **368** | 0 | 6 |
| `/admin/personal/:id` | 112 → **96** | 496 → **492** | 0 | 11 |

Con la versión final del detalle de grupo, 5 corridas:

Perfil mobile (visita repetida), 5 corridas (mediana), base → cambio. 2026-12-08.

| Ruta | FCP ms | LCP ms | JS KB | Total KB |
| --- | ---: | ---: | ---: | ---: |
| `/admin/groups/<grupo>?tab=overview` | 536 → **556** | 536 → **556** | 0 | 21 |
| `/admin/groups/<grupo>?tab=pagos` | 724 → **760** | 724 → **760** | 0 | 26 |
| `/admin/groups/<grupo>?tab=reportes` | 548 → **556** | 1068 → **1076** | 0 | 43 |
| `/admin/groups/<grupo-2027>?tab=capital` | 420 → **392** | 776 → **764** | 0 | 11 |

### Escritorio, primera visita

Perfil desktop, 3 corridas (mediana), base → cambio. 2026-12-08.

| Ruta | FCP ms | LCP ms | TBT ms | CLS | JS KB | Total KB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | 256 → **272** | 476 | 0 | 0.075 | 204 | 371 |
| `/registro` | 248 → **260** | 1160 → **1128** | 0 | 0.000 | 200 | 336 → **313** |
| `/login` | 428 → **248** | 428 → **248** | 0 | 0.000 | 192 → **156** | 325 → **268** |
| `/descargar` | 252 → **256** | 252 → **256** | 0 | 0.000 | 162 | 301 → **277** |
| `/ayuda/prestamo` | 232 → **256** | 232 → **256** | 0 | 0.000 | 159 | 300 → **277** |
| `/dashboard` | 240 → **252** | 496 → **484** | 0 | 0.000 | 181 → **183** | 335 → **314** |
| `/groups/<grupo>` | 240 → **228** | 524 → **500** | 0 | 0.000 | 202 → **201** | 358 → **333** |
| `/groups/<grupo>/pagos` | 236 → **240** | 504 → **492** | 0 | 0.000 | 183 → **184** | 336 → **314** |
| `/groups/<grupo>/prestamo` | 244 → **232** | 572 → **544** | 0 | 0.000 | 199 → **202** | 353 → **332** |
| `/groups/<grupo>/miembros` | 228 → **236** | 512 → **492** | 0 | 0.000 | 182 | 338 → **314** |
| `/dashboard/personal` | 240 → **244** | 508 → **496** | 0 | 0.000 | 220 → **221** | 361 → **337** |
| `/admin/groups` | 240 → **252** | 240 → **252** | 0 | 0.000 | 213 → **215** | 354 → **357** |
| `/admin/groups/<grupo>?tab=overview` | 800 → **548** | 800 → **844** | 0 | 0.000 | 501 → **228** | 655 → **360** |
| `/admin/groups/<grupo>?tab=pagos` | 848 → **556** | 848 → **872** | 0 | 0.000 | 501 → **228** | 660 → **365** |
| `/admin/groups/<grupo>?tab=reportes` | 796 → **544** | 1316 → **1352** | 0 | 0.000 → **0.006** | 501 → **228** | 677 → **382** |
| `/admin/groups/<grupo-2027>?tab=capital` | 756 → **524** | 872 → **928** | 0 | 0.000 | 501 → **228** | 645 → **350** |
| `/admin/receipt-review` | 232 → **248** | 232 → **248** | 0 | 0.049 → **0.048** | 214 → **217** | 356 → **359** |
| `/admin/personal/:id` | 236 → **244** | 572 → **560** | 0 | 0.002 | 266 → **268** | 413 → **416** |

Con la versión final del detalle de grupo, 5 corridas:

Perfil desktop, 5 corridas (mediana), base → cambio. 2026-12-08.

| Ruta | FCP ms | LCP ms | JS KB | Total KB |
| --- | ---: | ---: | ---: | ---: |
| `/admin/groups/<grupo>?tab=overview` | 804 → **552** | 804 → **552** | 501 → **256** | 655 → **388** |
| `/admin/groups/<grupo>?tab=pagos` | 852 → **572** | 852 → **572** | 501 → **338** | 660 → **473** |
| `/admin/groups/<grupo>?tab=reportes` | 808 → **544** | 1324 → **544** | 501 → **257** | 677 → **389** |
| `/admin/groups/<grupo-2027>?tab=capital` | 764 → **524** | 880 → **524** | 501 → **244** | 645 → **362** |

## JavaScript inicial por página (build)

`node scripts/perf/route-js.mjs`: lo que se descarga para pintar la página (KB gzip), sin lo que
se carga después a pedido.

| Página | Antes | Después |
| --- | ---: | ---: |
| `/admin/groups/[slug]` | 483 | **212** |
| `/admin/personal/[userId]` | 252 | **254** |
| `/admin` | 212 | **215** |
| `/dashboard/personal` | 209 | 209 |
| `/admin/personal` | 201 | **202** |
| `/admin/receipt-review` | 201 | **203** |
| `/admin/groups` | 200 | **202** |
| `/` | 192 | 192 |
| `/registro` | 190 | 190 |
| `/groups/[slug]` | 190 | 190 |
| `/groups/[slug]/prestamo` | 188 | **189** |
| `/login` | 181 | **147** |
| `/groups/[slug]/miembros` | 172 | 172 |
| `/groups/[slug]/pagos` | 172 | 172 |
| `/dashboard` | 171 | 171 |
| `/descargar` | 153 | 153 |
| `/ayuda/prestamo` | 150 | 150 |
| `/activar` | 148 | 148 |

El piso es ~131 KB: React + el runtime de Next (`rootMainFiles`) y el layout raíz (~14 KB, con
`sonner`). Ahí no hay nada razonable que recortar.

## Lado del servidor

### Tamaño de los datos

La base de producción pesa 18 MB. La tabla más grande (`charges`) tiene 1 553 filas. Con estos
tamaños ninguna consulta individual es lenta: la consulta de cuotas del grupo 2026 tarda 16 ms
(`EXPLAIN ANALYZE`, solo lectura), con índices en `voucher_allocations(charge_id)` y la clave de
`vouchers`. No hace falta ningún índice nuevo hoy; los `Seq Scan` que aparecen son sobre tablas
de decenas o cientos de filas, donde son lo más rápido.

### Respuestas grandes

- **`GET /groups/:slug/fees`** (todo el arreglo `fees` que usa `useGroupPageLogic`): para el
  grupo 2026 son **1,5 MB de JSON** (103 KB con gzip). El 45 % es `rules_config`, la copia de la
  configuración de multas que guarda cada cargo: 857 copias de solo 2 valores distintos (en el
  grupo 2027, 696 copias de 3). El navegador del administrador las descarga y las convierte en
  objetos en cada apertura del grupo y cada `fetchFees()`.
- `telefono` viaja en cada cargo (857 veces) aunque la pantalla lo tiene en `group.members`.

### Llamadas por pantalla

- **Abrir un grupo (admin)**: dos rondas en serie (`groups/:slug` + `fees`, y después `loans`,
  `liquidity` y `loan-requests`, que necesitan el id). Con la distancia a Europa, cada ronda
  cuesta ≥300 ms.
- **Reportes (admin)**: el saldo arrastrado pide `GET /charges/group/:id/metrics/:mes` **una vez
  por cada mes anterior** más el mes actual: en diciembre son **12 llamadas**, y cada
  `getMonthlyMetrics` lanza ~21 consultas (19 en paralelo + 2). Son ~250 consultas para una
  pantalla, que se encolan en el pool de 10 conexiones. Medido en local responde en ~60 ms en
  total y las 12 salen en paralelo (una sola ronda por la distancia), así que hoy no es lo que
  más pesa; crece con los datos y con cada mes del año.
- **Inicio del socio**: 5–8 llamadas, todas en paralelo; el proxy `summary` junta tres del
  backend en una. Bien.
- El procesamiento en el servidor es rápido en todas (6–25 ms en local). Lo que cuesta en
  producción es la distancia: cada ronda en serie suma ~300 ms.

Local, mediana de 5 (el backend local con los datos de demostración; en producción hay que sumar ~300 ms de distancia por ronda):

| Pantalla | Llamadas | Ráfaga (todas a la vez) | La más pesada |
| --- | ---: | ---: | --- |
| Admin: abrir el grupo | 5 | 35 ms | `/api/admin/groups/<grupo>/fees`: 25 ms, 344 KB (14 KB gzip) |
| Admin: Reportes (métricas de 12 meses) | 12 | 61 ms | `/api/admin/charges/group/:id/metrics/2026-01`: 10 ms, 2 KB (1 KB gzip) |
| Admin: Revisar Pagos | 1 | 6 ms | `/api/admin/receipt-review`: 6 ms, 0 KB (0 KB gzip) |
| Admin: gestión personal | 1 | 13 ms | `/api/admin/personal/:id`: 14 ms, 19 KB (4 KB gzip) |
| Socio: Inicio | 5 | 23 ms | `/api/user/groups/details/<grupo>/summary?userId=:id`: 11 ms, 44 KB (2 KB gzip) |
| Socio: Grupo | 1 | 6 ms | `/api/user/groups/<grupo>/member-view`: 6 ms, 3 KB (1 KB gzip) |

### Polling

| Qué | Cada | Dónde | Comentario |
| --- | --- | --- | --- |
| `TimeContext` | 1 s → **1 min** | admin y socio | Era el problema: re-render de la página entera. Corregido. |
| `/api/auth/session` | 15 s + al volver a la pestaña | admin y socio | Una consulta liviana; se pausa con la pestaña oculta. Bien. |
| `/api/build-id` | 4 min | todas | Liviano. Bien. |
| Vincular chat de WhatsApp | 5 s | Configuración, mientras la tarjeta está abierta y visible | Bien. |
| Cierre del ciclo | 15 s | solo con entregas en cola | Bien. |
| Historial de entregas de avisos | 15 s | Avisos, abierto | Aceptable. |

### Caché

| Recurso | `cache-control` | Cloudflare |
| --- | --- | --- |
| `/_next/static/*` (JS, CSS, fuentes) | `public, max-age=31536000, immutable` | `HIT` |
| Páginas (`/`, `/login`…) | `s-maxage=31536000` (Next) | `DYNAMIC`: no se guardan |
| `/api/*` | `no-store` | `DYNAMIC` |
| `/sw.js` | `no-cache, no-store` | `BYPASS` |
| Íconos y marca (`/icons`, `/brand`) | `public, max-age=14400` | `MISS`/`EXPIRED` |

Cloudflare sirve el HTML con **brotli** pero los archivos estáticos de su caché con el **gzip** que
manda Next: guardó la versión comprimida del origen. Con brotli, el JavaScript y el CSS de SOMA
pesan un **18 % menos** (964 → 789 KB sumando todos los archivos).

El service worker (`public/sw.js`) guarda solo archivos inmutables, íconos y marca; páginas y
`/api` van siempre a la red. Comprobado en la visita repetida: 0 KB de JS descargado y los datos
pedidos de nuevo.

### Imágenes y fuentes

- Imágenes: casi no hay (íconos SVG; la portada carga 7 imágenes, 13 KB). Nada que optimizar.
- Fuentes: tres woff2 locales (Bricolage 41 KB, Geist 29 KB, Geist Mono 23 KB), **las tres
  precargadas en todas las páginas**. Geist Mono casi solo se usa en cifras de la administración:
  ya no se precarga. Geist (texto) y Bricolage (cifras grandes del socio) siguen precargadas.

## Verificación en producción (después del despliegue)

#118, #119 y #120 se fusionaron y desplegaron el mismo 8 de diciembre (el contenedor del frontend
trae el código de los tres). Páginas públicas en `https://bancasoma.online`, mismas condiciones que
la medición de la mañana (celular: mediana de 5; escritorio: de 3). No es una medición intercalada:
producción solo tiene una versión a la vez.

| Ruta | LCP celular antes → después | JS KB | Total KB | LCP escritorio |
| --- | ---: | ---: | ---: | ---: |
| `/` | 2864 → **3272** | 196 → **197** | 356 → **357** | 720 → **760** |
| `/registro` | 1696 → **1588** | 193 → **193** | 326 → **303** | 1356 → **1368** |
| `/login` | 2336 → **1500** | 185 → **151** | 315 → **259** | 760 → **536** |
| `/descargar` | 1520 → **1532** | 156 → **157** | 292 → **269** | 516 → **560** |
| `/ayuda/prestamo` | 2488 → **2412** | 153 → **154** | 359 → **336** | 696 → **832** |

`/login` aparece ~0,8 s antes en celular y ~0,2 s antes en escritorio. Las demás páginas bajan
~23 KB (la fuente mono ya no se precarga). La portada no cambió: su LCP depende del H1 animado y
varía 2,4–3,6 s entre corridas. Las pantallas con sesión no se pueden medir en producción sin una
cuenta de prueba (entrar con una real cerraría la sesión de esa persona); sus números son los del
build local de arriba, que es el mismo código.

## Lista priorizada

Impacto: cuánto mejora a un socio o a la administración en un celular de gama baja. Riesgo: qué
puede salir mal.

| # | Qué | Impacto | Riesgo | Estado |
| --- | --- | --- | --- | --- |
| 1 | Pestañas y modales del detalle de grupo con carga a pedido (`lazyComponent`); la pestaña abierta se pide junto con los datos y las de la barra inferior se precargan en reposo; cierre del ciclo al abrir su ventana | Alto (−271 KB gzip; LCP en celular 4,2–4,7 s → 2,6–2,9 s) | Bajo: mismo JSX; un esqueleto breve al abrir una pestaña que no se precargó | **Hecho y desplegado** (#120) |
| 2 | Reloj global por minuto; `now()` para fechar acciones | Alto en uso (reposo del hilo principal), sobre todo en el panel del socio y la Caja | Bajo: multas por día de Ecuador; las fechas de pagos usan la hora exacta del clic | **Hecho y desplegado** (#118) |
| 3 | `/login` con HTML completo y sin framer-motion | Alto para socios (cada vez que vence la sesión): LCP −1 s | Bajo | **Hecho y desplegado** (#119) |
| 4 | Geist Mono sin precarga | Bajo-medio (−23 KB de prioridad alta en cada página) | Muy bajo | **Hecho y desplegado** (#119) |
| 5 | Presupuestos de JS por página en el CI (`route-js.mjs --check`) | Evita volver atrás | Bajo | **Hecho** (PR de esta auditoría) |
| 6 | Brotli en los estáticos: `compress: false` en Next para que Cloudflare comprima (o una regla de compresión en Cloudflare) | Medio: −18 % de JS/CSS en la primera visita | Medio: cambia cómo comprime Cloudflare; hay que verificar `/api` y el túnel | **Propuesto, necesita tu visto bueno** |
| 7 | VPS más cerca de Ecuador (p. ej. Contabo EE. UU. Este) | Muy alto: −100 a −150 ms en **cada** página y llamada | Alto: mudanza completa (ya se hizo una vez con copia binaria) | **Propuesto, decisión tuya** |
| 8 | Reportes: un endpoint con las métricas de todos los meses del año (o el arrastre calculado en el backend) en lugar de 12 llamadas | Bajo hoy (una ronda en paralelo, ~60 ms en el servidor); crece con los datos | Medio: es dinero; la suma debe dar exactamente lo mismo (hay e2e del estado de cuenta contra la tarjeta) | Pendiente |
| 9 | `fees` sin `rules_config` repetido (diccionario por valor) ni `telefono` por cargo | Medio: 1,5 MB → ~0,8 MB de JSON a convertir en el celular | Medio: es la entrada del cálculo de multas; el resultado debe ser idéntico | Pendiente |
| 10 | Abrir un grupo en una sola ronda (`loans`, `liquidity`, `loan-requests` por slug, en paralelo con `fees`) | Medio: −300 ms por la distancia | Bajo | Pendiente |
| 11 | Caja: modales anuales, panel de pago y «Crear valores del año» con carga diferida + precarga | Medio | Bajo | Pendiente |
| 12 | Gestión personal (252 KB admin, 209 KB socio): pestañas con carga diferida | Medio | Bajo | Pendiente |
| 13 | Portada: el H1 animado con framer-motion no aparece hasta hidratar (LCP 2,9 s en celular) | Medio para quien no conoce SOMA | Bajo | Pendiente |
| 14 | `/activar`: mismo HTML vacío que tenía `/login` | Bajo (se usa una vez) | Bajo (el título depende del modo) | Pendiente |

## Lo que se aprendió en esta auditoría

1. **`next/dynamic` no sirve para la vista principal.** Usa Suspense, y React retiene el
   contenido ~300 ms después de mostrar un fallback. Medido con caché: Caja 0,73 s → 0,98 s de
   LCP aunque el código ya estaba pedido. `components/ui/lazyComponent.tsx` pinta en el mismo
   render si el módulo ya llegó; `next/dynamic` queda bien para cosas que se abren con un toque.
2. **Pedir el código de la pestaña junto con los datos**, no después: si no, son dos esperas
   seguidas.
3. **React Compiler está activo** (`next.config.ts`) y **las pruebas de vitest no pasan por él.**
   Dos errores de esta auditoría solo aparecieron en el build de producción: un componente que
   leía una variable del módulo al renderizar quedó con el fallback para siempre, y un reloj que
   llamaba a `now()` al renderizar quedó congelado. Todo lo que cambia la salida tiene que llegar
   por props, estado, contexto o un store. Después de un cambio así, probar el build en el
   navegador.
4. Medir siempre base y cambio alternados el mismo día, en primera visita **y** en visita
   repetida: la primera versión de las pestañas mejoraba la primera visita y empeoraba la
   repetida, que es la de todos los días.
