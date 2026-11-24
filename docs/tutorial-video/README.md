# Videos tutoriales: activar la cuenta y registrarse

Son **dos videos verticales independientes** (1080×1920), uno por camino, para que cada persona vea solo el suyo:

- **`soma-activar.mp4`, "Activa tu cuenta"** (~1:39): para los socios de un grupo que entran por primera vez al
  nuevo sistema (cédula → código por WhatsApp → nueva contraseña), con el consejo de olvidar contraseña.
- **`soma-registro.mp4`, "Regístrate"** (~1:26): para personas nuevas (datos → contraseña y celular → verificar
  el número por WhatsApp → aprobación de la administración).

Los presenta la mascota SOMA. Las pantallas son las páginas reales de SOMA corriendo en local contra un backend simulado, así que no toca producción ni envía WhatsApp. Los chats de WhatsApp son ilustraciones que usan los textos reales de `backend/src/messaging/message-catalog.ts`.

La mascota es **SOMA v2** de [`docs/marca/mascota-soma/rig2/`](../marca/mascota-soma/rig2/README.md): las poses de la lámina v2 tal como están dibujadas, con la cara y los efectos animados en capas. `stage.html` decide en `SOMA_PLAN` qué pose y cara usa en cada frase según lo que dice (cada cambio de pose es un saltito que cae justo al empezar la frase o la palabra indicada), dónde se para según lo que hay en pantalla (`PLACE`) y mueve la boca con la envolvente de la narración (`timeline-<video>.json` → `mouth`). Junto al teléfono van las poses angostas (`senalar`, `pensar`, `idea`, `amor`, `cool`); `heroe` y `celebrar` solo a pantalla completa o junto a las tarjetas.

## Piezas

| Archivo | Qué hace |
| --- | --- |
| `mock-backend.js` | Backend simulado en `:3999`: activación, registro, estado y login. `GET /__verify` marca el número como verificado. |
| `capture.mjs` | Abre las páginas reales en Edge sin ventana, a tamaño de celular (390×844 @3x), llena los formularios y guarda `shots/*.png` con las coordenadas de cada botón. |
| `chat.html`, `chatcap.mjs` | Pantallas de chat de WhatsApp (`chatA`, `chatB1`, `chatB2`). |
| `scenes.py` | Guiones de los dos videos (`VIDEOS`: qué escenas lleva cada uno; las escenas de pasos se comparten). Uso: `python -I scenes.py [activar\|registro]`. Genera la narración con `edge-tts` (voz `es-EC-AndreaNeural`) **oración por oración**: ritmo y tono según si es explicación (−6 %), pregunta (+4 Hz) o exclamación (+4 %, +6 Hz), y una pausa de respiración de 0,32–0,55 s entre oraciones. Guarda `narration-<video>.wav` y en `timeline-<video>.json` los subtítulos (cortados en la palabra dicha que les corresponde), el volumen por cuadro y el tiempo de cada palabra y oración, que SOMA usa para la boca y los gestos. `--fresh` vuelve a pedir el audio (el de cada oración queda en `audio/<escena>-<n>.mp3`: si cambias el texto de una escena, cámbiale el id). |
| `stage.html` | Escenario animado: teléfono, resaltados dorados, subtítulos, tarjetas y la mascota (SOMA v2). `stage.html?v=activar` o `?v=registro`; `render(t)` dibuja el instante `t`. |
| `render.mjs` | Renderiza el escenario cuadro a cuadro con Chrome sin ventana y lo codifica con ffmpeg. `VIDEO=activar\|registro`. Acepta tramos (`START`/`END`/`PORT`/`SEG`) para renderizar en paralelo. |
| `render-todo.sh` | Render completo en 3 tramos paralelos y unión con la narración → `soma-activar.mp4` y `soma-registro.mp4` (o solo el que se pida). |

## Cómo regenerarlo

Necesita Node 22 o superior (o Node 20 con `--experimental-websocket`), Python con `edge-tts` y `numpy`, ffmpeg y Chrome (en Windows las capturas usan Edge). La ruta del navegador se puede fijar con `CHROME=...`; por defecto es la de Windows o `/usr/bin/google-chrome-stable`.

```
node mock-backend.js                                      # terminal 1
cd ../../frontend && BACKEND_URL=http://127.0.0.1:3999 npx next dev -p 3100   # terminal 2
node --experimental-websocket capture.mjs                  # pantallas reales + coordenadas
node --experimental-websocket chatcap.mjs                  # chats
python -I scenes.py                                        # narración, subtítulos, timeline de los dos videos
VIDEO=registro TEST="3,28,60" node --experimental-websocket render.mjs   # cuadros de prueba (test-registro-*.jpg)
./render-todo.sh                                           # los dos videos → soma-activar.mp4, soma-registro.mp4
```

Para capturar cuadros, Chrome tarda unos 66 ms por cuadro y Edge sin ventana unos 1 s, por eso `render.mjs` usa Chrome. Antes de un render largo, cierra los navegadores sin ventana que hayan quedado de corridas anteriores.

`edge-tts` envía el texto del guion al servicio de voz de Microsoft. Solo es texto público del tutorial, sin datos de socios.

## Sincronía de la boca y viñeta

- Los tiempos de palabra que da el sintetizador se corren hasta ±0,15 s (más en palabras largas). `scenes.py`
  (`nuclei`) mide en el audio real el centro de cada sílaba (picos de energía en la banda de las vocales, alineados
  con las sílabas esperadas de cada oración) y lo guarda en cada palabra (`timeline.json` → `words[].n`).
  `SomaMotion` pone cada vocal en su sílaba y las consonantes justo antes o después; el gesto de énfasis cae en la
  sílaba tónica. Cuando la voz calla, los labios se juntan.
- La viñeta es verde SOMA con borde dorado y cola hacia la mascota; lo que se toca en pantalla va en dorado. Se
  coloca al costado de SOMA (`placeBubble`), con el ancho de las poses que usa en la escena, así nunca la tapa.

