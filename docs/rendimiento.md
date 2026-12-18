# Rendimiento: cómo medir y qué vigilar

Los socios y la administración usan SOMA como app instalada (PWA) en celulares, muchos de gama
baja y con datos móviles. Esta guía explica cómo repetir la auditoría de rendimiento, qué
presupuestos tiene cada página y qué reglas salieron de medir. El informe con los números de
diciembre de 2026 está en [auditoria-rendimiento-2026-12.md](auditoria-rendimiento-2026-12.md).

## Herramientas (en `scripts/perf/`)

No usan dependencias nuevas: Node ≥22 y el Chrome instalado (`google-chrome-stable`, o
`CHROME_BIN`).

| Script | Qué hace | Necesita |
| --- | --- | --- |
| `route-js.mjs` | JavaScript inicial de cada página (comprimido con gzip), leído del build. Con `--check` falla si una página pasa su presupuesto (`budgets.json`). | Solo `frontend/.next` (después de `npm run build`). |
| `measure.mjs` | Carga cada ruta en Chrome sin cabeza y mide TTFB, FCP, LCP, CLS, TBT, bytes por tipo, llamadas a `/api` y el trabajo del hilo principal en reposo. | Un servidor (local o producción). Para las rutas con sesión, uno local. |
| `routes.json` | Rutas que mide `measure.mjs`, en tres grupos: `publico`, `socio`, `admin`. | |
| `budgets.json` | Presupuesto de JS inicial (KB gzip) por página. | |

### Perfiles de `measure.mjs`

- `--profile mobile` (por defecto): 375×812, CPU 4 veces más lenta, 4G lenta (150 ms de ida y
  vuelta, 1,6 Mb/s). Es un celular de gama baja con datos.
- `--profile desktop`: 1440×900, sin freno de CPU, 40 ms y 10 Mb/s.
- `--warm`: carga la ruta dos veces y mide la segunda (caché HTTP y service worker). Es lo que
  vive un socio que abre la app instalada todos los días.
- `--compare URL`: mide también otro servidor, **alternando base y cambio en cada corrida**,
  así el ruido de la máquina cae igual sobre los dos. Es la forma de medir un cambio.
- `--idle 10000` (por defecto, ms; `0` lo apaga): después de cargar, cuánto trabaja el hilo
  principal sin que nadie toque nada (relojes, polling, re-render). Con la CPU frenada es tiempo
  que un toque tendría que esperar. Debe quedar cerca de cero.
- `--only publico,socio`, `--runs 5`, `--out resultado.json`.

## Medir un cambio en local

1. Base de datos local con las migraciones al día (ver `docs/nueva-computadora.md`).
2. Credenciales de prueba **locales**: un administrador propio del backend local y un socio de
   la base local con contraseña conocida. Nunca las de producción. El script se niega a iniciar
   sesión fuera de `localhost`.
   ```bash
   # administrador del backend local (genera el hash una vez; guárdalo fuera del repo)
   node -e "console.log(require('bcrypt').hashSync(process.argv[1], 10))" '<contraseña>'
   ```
   El backend lee `ADMIN_USERNAME`/`ADMIN_PASSWORD_HASH`. Ojo: un hash bcrypt empieza con `$2b$`,
   así que va entre comillas simples en un `.env` que se cargue con `source`, o el shell lo come.
3. Dos builds de producción: la base (`dev`) y el cambio, cada uno en su carpeta (un
   `git worktree` aparte con su propia copia de `node_modules`: Turbopack no acepta un
   `node_modules` enlazado fuera de la carpeta). `npm run build && npm run start -- -p 3200`
   para la base y `-p 3201` para el cambio; los dos contra el mismo backend local.
4. Variables y corrida:
   ```bash
   export PERF_ADMIN_USER=... PERF_ADMIN_PASS=... PERF_MEMBER_CEDULA=... PERF_MEMBER_PASS=...
   export PERF_GROUP_SLUG=<grupo con datos> PERF_CAPITAL_SLUG=<grupo con bolsas de capital> PERF_PERSONAL_USER=<id con gestión personal>
   node scripts/perf/measure.mjs --base http://localhost:3200 --compare http://localhost:3201 --runs 3 --out cmp.json
   node scripts/perf/measure.mjs --base http://localhost:3200 --compare http://localhost:3201 --runs 3 --warm --idle 0
   node scripts/perf/measure.mjs --base http://localhost:3200 --compare http://localhost:3201 --runs 3 --profile desktop --idle 0
   node scripts/perf/route-js.mjs --next <carpeta-del-cambio>/frontend/.next
   ```
   Las dos sesiones (base y cambio) usan el mismo ingreso: la sesión es única por cuenta y un
   segundo ingreso cerraría el primero.

Una corrida móvil completa con reposo tarda ~30 min (18 rutas × 3 corridas × 2 servidores).

## Medir producción

Solo las páginas públicas (no hay sesión de prueba en producción, y entrar con una cuenta real
cerraría la sesión de esa persona):

```bash
node scripts/perf/measure.mjs --base https://bancasoma.online --only publico --runs 5 --out prod.json
```

Los datos crecen cada día (más días de atraso, más pagos), así que **no compares números de
días distintos**: base y cambio, el mismo día y alternados.

### Lado del servidor

- Consultas: en el VPS, en una transacción de solo lectura
  (`set default_transaction_read_only=on`), `EXPLAIN (ANALYZE, BUFFERS)` de la consulta
  sospechosa. La base es chica (≈18 MB en dic. 2026): un `Seq Scan` sobre pocas filas no es un
  problema; mira el tiempo real y cuántas veces se repite la consulta por pantalla.
- Tamaño de las respuestas: el mismo `SELECT` del servicio envuelto en `json_agg`, medido con
  `length()` y comprimido con `gzip -c | wc -c`.
- Caché: `curl -sI https://bancasoma.online/<archivo>` y mira `cache-control` y
  `cf-cache-status`. Los archivos de `/_next/static` deben ser `immutable` y `HIT`; las páginas y
  `/api` nunca se guardan (`DYNAMIC`/`BYPASS`).

## Presupuestos

`scripts/perf/budgets.json` fija, por página, el JavaScript inicial comprimido (KB gzip) que
`route-js.mjs --check` acepta. Están puestos con poco margen sobre lo medido en diciembre de
2026. Si una página los pasa:

- Si el aumento trae algo que no hace falta para pintar la primera vista (un modal, una
  pestaña, un gráfico abajo del pliegue, una librería grande), cárgalo con `next/dynamic` o
  `import()` al abrirlo.
- Si es a propósito, sube el presupuesto en el mismo PR y explica por qué.

El CI corre `route-js.mjs --check` después de compilar el frontend (job `Frontend (build)`).

`scripts/perf/api-timing.mjs` mide, contra un servidor local, el tiempo y el tamaño de las
llamadas a `/api` de cada pantalla (de a una y en ráfaga, como el navegador), y
`scripts/perf/report.mjs` convierte la salida de `measure.mjs` en una tabla Markdown.

## Reglas aprendidas midiendo

Además de las de `CLAUDE.md` → «Mobile layout» → *Motion*:

1. **Nada que se renueve cada segundo en un contexto compartido.** El reloj global
   (`TimeContext`) se renovaba cada segundo y volvía a renderizar la página entera del grupo y el
   recálculo de multas del socio. Ahora va por minuto; para mostrar segundos está
   `<LiveClockText>`, y para fechar una acción, `now()`.
2. **Una página pública no puede salir vacía del build.** `useSearchParams` dentro de
   `<Suspense fallback={null}>` deja el HTML estático sin contenido y la página aparece recién
   al hidratar. Lee los parámetros al montar (o pon un fallback con el contenido).
3. **Una página con pestañas carga solo la pestaña abierta**, con `lazyComponent`
   (`components/ui/lazyComponent.tsx`), pide su código junto con los datos y precarga en reposo
   las de la barra inferior. No uses `next/dynamic` para la vista principal: su Suspense retiene
   el contenido ~300 ms (medido: con caché, Caja pasaba de 0,73 s a 0,98 s).
4. **No precargues fuentes que la primera vista no usa** (`preload: false` en `next/font`).
5. Las respuestas de `/api` y las páginas **nunca** se guardan en caché (ni Cloudflare ni el
   service worker): los saldos vienen siempre del servidor. La única excepción, decidida por el
   usuario el 2026-12-17 (como la APK): el panel del socio guarda en el navegador la última
   respuesta (`lib/savedCopy.ts`, `useCachedResource(..., { persist: true })`) y la muestra al
   abrir con «Actualizando…» mientras llega la nueva, que siempre la reemplaza. Se borra al
   cerrar sesión o al entrar con otra cuenta, y una copia de más de 7 días no se muestra.
6. **React Compiler está activo y vitest no pasa por él.** Lo que cambia la salida de un
   componente tiene que llegar por props, estado, contexto o un store; una variable del módulo o
   una llamada como `now()` al renderizar se memoriza y no se renueva. Después de un cambio de
   rendimiento, prueba el build de producción en el navegador, no solo las pruebas.
