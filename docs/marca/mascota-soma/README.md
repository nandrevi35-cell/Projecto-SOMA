# SOMA, la mascota oficial

La mascota se llama **SOMA** (no "SOMI"). Es una vasija verde bosque, extensión del isotipo de la marca. El diseño oficial es la lámina **`referencia-lamina-v2.webp`** (poses, emociones y giro), en estilo cartoon 2D; la animada sale de ella (`rig2/`). La lámina anterior, `referencia-lamina.webp`, queda como historia. Esa lámina incluye poses, expresiones y la paleta.

Reglas de la lámina:

- Mantener la silueta de vasija del isotipo.
- La moneda dorada va siempre en la abertura.
- El verde bosque es el color dominante, con una franja dorada en diagonal.
- Tiene guantes blancos, piernas verdes y zapatillas verdes con suela blanca.
- Hay un único diseño oficial. Lo que cambia son las poses, los accesorios y las expresiones.

## Archivos

| Archivo | Qué es |
| --- | --- |
| `referencia-lamina-v2.webp` | Lámina de diseño vigente. Es la fuente de verdad. |
| `rig2/` | SOMA animada a partir de la lámina v2 (ver su README). |
| `referencia-lamina.webp` | Lámina anterior (de ella salen `soma-oficial.svg` y `rig/`). |
| `soma-oficial.svg` | SOMA en vector, calcado de la pose "pulgar arriba con tableta". |
| `preparar_referencia.py` | Paso 1: recorta esa pose de la lámina y quita el fondo, los destellos y la sombra. |
| `build_soma.py` | Paso 2: genera `soma-oficial.svg` a partir del recorte. |

## Cómo se genera `soma-oficial.svg`

No está dibujado a mano: se calca la lámina para que sea idéntico.

1. Se recorta la pose y se quita el fondo, incluido el que queda encerrado entre las piernas y junto a la moneda.
2. Se escala ×5 y se suaviza la textura de la imagen original.
3. Se reduce a una **paleta fija** sacada de la lámina: tinta, tres verdes, dos brillos, oro, blancos y los tonos de la boca.
4. Se calca con [vtracer](https://github.com/visioncortex/vtracer) usando curvas suaves.
5. Los verdes del cuerpo calcados quedaban manchados, así que se reemplazan por un degradado radial limpio sobre la silueta.

Para regenerarlo (necesita Python con `pillow`, `numpy` y `vtracer`):

```
pip install vtracer pillow numpy
python -I preparar_referencia.py
python -I build_soma.py
```

El resultado sale idéntico byte a byte. Los archivos intermedios no se versionan: ver `.gitignore`.

## Limitaciones conocidas

La lámina mide unos 440 px por personaje, así que hay detalles finos que no salen tan limpios como en el original:

- un arco oscuro en el borde izquierdo de la moneda;
- algunos bordes blancos de las zapatillas y la tableta;
- un par de brillos suaves del cuerpo.

Con una lámina original en mayor resolución, el mismo proceso da un resultado más limpio.

Las demás poses de la lámina (teléfono, OK, moneda, laptop, asomarse) y la animación (parpadeo, mirada, habla, expresiones y cambios de pose) están en [`rig/`](rig/README.md).
