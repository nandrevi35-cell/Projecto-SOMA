# SOMA v2 animada (lámina v2)

SOMA tal como está en la lámina **`../referencia-lamina-v2.webp`**, en movimiento. A diferencia del rig anterior
(`../rig/`, que calcaba en vector y redibujaba la cara), aquí **cada pose son los píxeles de la lámina**: en reposo
se ve exactamente el dibujo. Lo que se anima va en capas separadas del mismo dibujo:

- **Cara**: cejas, ojos y boca de cada pose se recortan de la lámina y la piel de debajo se rellena (relleno
  armónico, que continúa el brillo y la sombra). Así parpadea (párpados curvos que se juntan en una línea) y sube
  las cejas.
- **Habla con bocas dibujadas**: como en la animación 2D, cada sonido usa una boca ya dibujada en la lámina
  (`BOCAS` en `soma2.js`): m/b/p = la sonrisa cerrada de "amor", consonantes = la de dientes de "cool" más chica,
  i = la de "cool", e = la de "señalar", a = la de la cara feliz (o la de risa si va acentuada o exclamando),
  o/u = la de sorpresa. Se colocan en el labio de arriba de la cara, a su tamaño. Callada, vuelve a su boca propia.
  Nunca se estira ni se aplasta una boca.
- **Gestos al hablar** (`SomaMotion`): un golpecito del cuerpo y las cejas en cada palabra, asiente y se acerca en
  las palabras clave, ladea la cabeza en las preguntas, salta en las exclamaciones.
- **Caras de la lámina en cualquier pose** (`cue.expr`): `feliz`, `risa`, `sorpresa`, `enojo`, `travieso` (las cinco
  cabezas) y las caras de las poses: `guino` (héroe), `contento` (señalar), `pensando`, `enamorado`, `idea`,
  `celebra`. Se ajustan a los ojos de la pose. Sin `expr` (o `propia`) se usa la cara dibujada en esa pose.
- **Efectos**: los corazones laten y flotan, el foco brilla, el signo de pregunta se mece y los destellos titilan.
- **Cuerpo**: respira, se balancea, salta al cambiar de pose y gesticula al hablar (`SomaMotion`, compartido con
  el rig anterior). Cada pose tiene además su propio movimiento: celebrar rebota, amor se mece, idea da saltitos.

## Poses

| Pose | En la lámina |
| --- | --- |
| `heroe` | pulgar arriba con guiño y tableta (dibujada más grande) |
| `celebrar` | salta con los puños arriba |
| `senalar` | señala a quien mira |
| `pensar` | mano en la barbilla, signo de pregunta |
| `cool` | lentes oscuros, brazos cruzados, destellos |
| `amor` | abraza la moneda de dólar, corazones |
| `idea` | dedo arriba con el foco |
| `frente`, `lado`, `espalda` | vistas de giro |

## Uso

```html
<script src="soma2-datos.js"></script>
<script src="../rig/soma-rig.js"></script>   <!-- SomaMotion -->
<script src="soma2.js"></script>
<script>
  const rig = SomaRig2.mount(document.getElementById('soma'));
  await rig.ready;                                     // las imágenes ya decodificadas (antes del primer cuadro)
  rig.render(SomaMotion.state(t, { cues: [{ t: 0, pose: 'senalar', expr: 'sorpresa' }, { t: 2, pose: 'idea' }], speech }));
</script>
```

Mismas unidades que el rig anterior: origen en los pies, SOMA de pie mide 1850 unidades, así que reemplaza al rig
anterior sin cambiar la colocación (ver `docs/tutorial-video/stage.html`).

Demo (`python3 -m http.server 8765 --directory docs`): `rig2/demo.html?modo=comparar` (lámina y rig lado a lado),
`?modo=caras`, `?modo=gestos`, `?modo=reel` (secuencia animada; `node grabar.mjs` la graba a MP4).

## Regenerar `soma2-datos.js`

Necesita Python con `pillow`, `numpy` y `scipy`.

```
python -I recortar.py    # recorta cada figura con el borde limpio → work/
python -I preparar.py    # separa la cara, rellena la piel, amplía (Lanczos) → soma2-datos.js
```

| Archivo | Qué hace |
| --- | --- |
| `figuras.json` | Caja de cada figura en la lámina, efectos, huecos de fondo entre las piernas, escala del dibujo y la caja de cada rasgo de la cara (medida a mano). |
| `recortar.py` | Quita el fondo (blanco, halo verde, sombra del piso) y desmezcla el borde para que no quede aureola. |
| `preparar.py` | Capas de la cara, relleno de la piel, ampliación y `soma2-datos.js` (WebP en data URI). |
| `soma2.js` | Dibuja y anima (SVG). |
| `captura.mjs`, `grabar.mjs` | Captura de una página y grabación de la demo con Chrome sin ventana. |
