# Video tutorial: cómo entrar a SOMA

Es un video vertical (1080×1920, unos 2:54) para enseñar a los socios a **activar su cuenta** (cédula → código por WhatsApp → nueva contraseña) y a **registrarse**. Lo presenta la mascota SOMA. Las pantallas son las páginas reales de SOMA corriendo en local contra un backend simulado, así que no toca producción ni envía WhatsApp. Los chats de WhatsApp son ilustraciones que usan los textos reales de `backend/src/messaging/message-catalog.ts`.

> **Pendiente antes del render final:** `soma.js` es una SOMA provisional dibujada a mano y el usuario la rechazó porque no se parece al diseño oficial. Antes de volver a renderizar hay que reemplazarla por el modelo oficial calcado (`docs/marca/mascota-soma/`) y sus poses. No publiques un video con la mascota provisional.

## Piezas

| Archivo | Qué hace |
| --- | --- |
| `mock-backend.js` | Backend simulado en `:3999`: activación, registro, estado y login. `GET /__verify` marca el número como verificado. |
| `capture.mjs` | Abre las páginas reales en Edge sin ventana, a tamaño de celular (390×844 @3x), llena los formularios y guarda `shots/*.png` con las coordenadas de cada botón. |
| `chat.html`, `chatcap.mjs` | Pantallas de chat de WhatsApp (`chatA`, `chatB1`, `chatB2`). |
| `scenes.py` | Guion (19 escenas). Genera la narración con `edge-tts` (voz `es-EC-AndreaNeural`), `narration.wav`, los subtítulos y la apertura de la boca por cuadro en `timeline.json`. |
| `stage.html` | Escenario animado: teléfono, resaltados dorados, subtítulos, tarjetas y la mascota. `render(t)` dibuja el instante `t`. |
| `render.mjs` | Renderiza el escenario cuadro a cuadro con Chrome sin ventana y lo codifica con ffmpeg. Acepta tramos (`START`/`END`/`PORT`/`SEG`) para renderizar en paralelo. |

## Cómo regenerarlo

Necesita Node con `--experimental-websocket` (Node 20) o Node 22 o superior, Python con `edge-tts` y `numpy`, ffmpeg, Chrome y Edge.

```
node mock-backend.js                                      # terminal 1
cd ../../frontend && BACKEND_URL=http://127.0.0.1:3999 npx next dev -p 3100   # terminal 2
node --experimental-websocket capture.mjs                  # pantallas reales + coordenadas
node --experimental-websocket chatcap.mjs                  # chats
python -I scenes.py                                        # narración, subtítulos, timeline
TEST="3,28,168" node --experimental-websocket render.mjs   # cuadros de prueba (test-*.jpg)
# render completo en 3 tramos paralelos y unión con la narración:
for k in 0 1 2; do START=$((k*1741)) END=$(((k+1)*1741)) PORT=$((9400+k)) SEG=seg$k.mp4 node --experimental-websocket render.mjs & done; wait
printf "file 'seg0.mp4'\nfile 'seg1.mp4'\nfile 'seg2.mp4'\n" > segs.txt
ffmpeg -f concat -safe 0 -i segs.txt -i narration.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 160k \
  -af "loudnorm=I=-16:TP=-1.5" -shortest -movflags +faststart soma-tutorial.mp4
```

Para capturar cuadros, Chrome tarda unos 66 ms por cuadro y Edge sin ventana unos 1 s, por eso `render.mjs` usa Chrome. Antes de un render largo, cierra los navegadores sin ventana que hayan quedado de corridas anteriores.

`edge-tts` envía el texto del guion al servicio de voz de Microsoft. Solo es texto público del tutorial, sin datos de socios.
