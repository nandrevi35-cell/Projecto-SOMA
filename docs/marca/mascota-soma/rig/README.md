# SOMA animada (rig)

SOMA con poses y movimiento natural para el video tutorial y cualquier pieza animada. El cuerpo de cada pose
se **calca de la lámina oficial** (`../referencia-lamina.webp`) igual que `soma-oficial.svg`; la **cara se dibuja
en vector encima**, medida a mano sobre la lámina en el mismo lugar y estilo. Así SOMA puede parpadear, mirar,
hablar y cambiar de expresión sin dejar de ser el diseño oficial.

Abre la demo con un servidor estático (`python3 -m http.server 8765 --directory docs`):

- `http://localhost:8765/marca/mascota-soma/rig/demo.html`: galería de poses y expresiones.
- `...demo.html?modo=reel`: secuencia animada de muestra; `?modo=uno&pose=telefono&expr=guino`: una figura grande.

## Poses

| Pose | De la lámina | Expresión propia |
| --- | --- | --- |
| `pulgar` | pulgar arriba con tableta | normal |
| `ok` | gesto OK, mano en la cadera | guiño |
| `moneda` | sostiene una moneda de dólar | feliz (ojos cerrados) |
| `telefono` | muestra el teléfono con WhatsApp y lo señala | normal |
| `laptop` | sentada con la laptop | normal |
| `asoma` | se asoma sobre un borde (para entrar a escena) | sorpresa |

Expresiones (cualquier pose): `normal`, `feliz`, `guino`, `sorpresa`, `pensando`, `orgullo`, `atento`, `estrellas`.

## Uso

```html
<script src="soma-poses.js"></script>
<script src="soma-rig.js"></script>
<script>
  const rig = SomaRig.mount(document.getElementById('soma'));
  const guion = {
    cues: [ { t: 0, pose: 'asoma', expr: 'sorpresa', y: 700 },  // y, x, s: lugar en el escenario (unidades del rig)
            { t: .5, pose: 'asoma', y: 0 },
            { t: 1.6, pose: 'telefono', expr: 'normal', look: [-.6, 0] } ],
    talk: (t) => amplitudDeLaVoz(t),   // 0..1; volumen de la voz
    speech: { words, sentences },      // opcional: tiempo de cada palabra (ver "Habla y gestos")
  };
  rig.render(SomaMotion.state(t, guion));   // un cuadro; solo depende de t (sirve para renderizar cuadro a cuadro)
</script>
```

El origen del rig es el punto de apoyo (centro de los pies); la moneda mide lo mismo en todas las poses.

## Qué hace natural el movimiento (`SomaMotion`)

- **Cambio de pose**: se agacha (anticipación), salta estirándose, cambia de pose en el punto más bajo, aterriza
  con un rebote que se amortigua; parpadea durante el salto.
- **Reposo**: respira (estira y aplasta ~1 %), se balancea levemente, mira alrededor con pequeños saltos de mirada.
- **Parpadeo** con ritmo humano (cada 2,4–5,6 s, a veces doble).
- **Habla y gestos** (con `speech`): cada palabra se descompone en sonidos (el español se escribe casi como suena) y la
  boca forma cada uno a su tiempo: A abierta, E e I estiradas, O y U redondeadas, M/B/P cerradas, F casi cerrada;
  se adelanta 45 ms a la voz y el volumen da la intensidad. Al empezar cada oración mira a cámara y sube las cejas;
  en las palabras clave (código, WhatsApp, contraseña, números, palabras con tilde o largas; dos por oración como
  mucho) asiente y levanta las cejas; en las preguntas ladea la cabeza; en las exclamaciones da un saltito; al
  terminar una frase asiente, parpadea y desvía la mirada un momento; entre frases la boca queda casi cerrada.
  `words` = `[{ w, s, e }]` (segundos), `sentences` = `[{ s, e, kind: '.'|'?'|'!', w: [primera, última+1] }]`.
  Sin `speech`, la boca sigue solo el volumen (`talk`).
- **Moneda** separada del cuerpo: reacciona con retraso a los saltos (inercia) y se mece; al bajar entra en la ranura.

## Regenerar `soma-poses.js`

Necesita Python con `pillow` y `numpy`, y Node con `@neplex/vectorizer` (VTracer; el `vtracer` de Python se
cae con Python 3.14).

```
npm i @neplex/vectorizer        # en esta carpeta
./construir.sh                  # PY=ruta/a/python si hace falta
node grabar.mjs                 # opcional: graba la demo a work/soma-demo.mp4 (Chrome + ffmpeg)
```

| Archivo | Qué hace |
| --- | --- |
| `poses.json` | Recorte de cada pose en la lámina, destellos a quitar y la **geometría de la cara** (ojos, pupilas, brillos, cejas, boca), medida a mano. |
| `preparar_poses.py` | Recorta, quita el fondo, separa la moneda y borra la cara del cuerpo. |
| `aplanar.py` | Lleva cada recorte a la paleta de la lámina a 5×. |
| `calcar.mjs` | Calca con VTracer. |
| `ensamblar.py` | Arma `soma-poses.js` (cuerpo con el degradado de la vasija, moneda aparte y medidas). |
| `soma-rig.js` | Dibuja la cara en vector y anima. |

Para añadir una pose de la lámina (profesor, expresiones), agrega su recorte y su `rostro` en `poses.json`:
mide la cara sobre una ampliación con cuadrícula. La detección automática de ojos falló con esta lámina
(pupilas pegadas al contorno), por eso las medidas son manuales.
