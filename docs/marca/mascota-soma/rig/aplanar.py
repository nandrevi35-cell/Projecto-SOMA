# Paso 2 del rig: lleva cada recorte (cuerpo y moneda) a la paleta fija de la lámina, a 5× de tamaño,
# listo para calcar. Uso: python -I aplanar.py   → work/<pose>-cuerpo-plano.png, -silueta.png, -moneda-plano.png
import json, os
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, 'work')
S = 5
# Paleta de la lámina (la misma de build_soma.py) más los accesorios: pantalla del teléfono y laptop.
PALETTE = {
    'tinta': '#082016', 'verdeOscuro': '#0E4026', 'verde': '#135934', 'verdeMedio': '#206E42',
    'brillo': '#648C6C', 'brilloClaro': '#96B498', 'sombraGuante': '#D5DAD5', 'blanco': '#F9FAF9', 'oliva': '#505A3F',
    'oro': '#E1B23C', 'oroOscuro': '#B98A2A', 'boca': '#341B0C', 'bocaBorde': '#826850', 'lengua': '#DC583D',
    'pantalla': '#16824E', 'laptop': '#40464A', 'gris': '#8A918E',
}
pal = np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in PALETTE.values()], np.float32)
json.dump(PALETTE, open(os.path.join(WORK, 'paleta.json'), 'w'), indent=1)


def flatten(src, out, sil=None):
    im = Image.open(src).convert('RGBA')
    W0, H0 = im.size
    big = im.resize((W0 * S, H0 * S), Image.LANCZOS)
    rgb = big.convert('RGB').filter(ImageFilter.MedianFilter(13)).filter(ImageFilter.MedianFilter(13))
    alpha = np.array(big.split()[-1].filter(ImageFilter.GaussianBlur(3))) > 127
    A = np.array(rgb).astype(np.float32); H, W, _ = A.shape
    flat = A.reshape(-1, 3); lab = np.empty(len(flat), np.int32)
    for i in range(0, len(flat), 200000):
        lab[i:i + 200000] = ((flat[i:i + 200000, None, :] - pal[None]) ** 2).sum(-1).argmin(1)
    q = pal[lab].astype(np.uint8); q[~alpha.reshape(-1)] = (255, 0, 255)
    Image.fromarray(q.reshape(H, W, 3)).filter(ImageFilter.ModeFilter(13)).save(out)
    if sil:
        Image.fromarray(np.where(alpha, 0, 255).astype(np.uint8)).convert('RGB').save(sil)


import sys
SOLO_PIEZAS = '--piezas' in sys.argv
for name in ([] if SOLO_PIEZAS else json.load(open(os.path.join(HERE, 'poses.json'), encoding='utf8'))):
    flatten(os.path.join(WORK, f'{name}-cuerpo.png'), os.path.join(WORK, f'{name}-cuerpo-plano.png'), os.path.join(WORK, f'{name}-silueta.png'))
    flatten(os.path.join(WORK, f'{name}-moneda.png'), os.path.join(WORK, f'{name}-moneda-plano.png'))
    print('aplanado', name)

# Piezas del muñeco (preparar_piezas.py). La tapa lleva silueta: su verde se pinta con el degradado del cuerpo.
for f in sorted(os.listdir(WORK)):
    if f.startswith('pieza-') and f.endswith('.png') and '-plano' not in f and '-silueta' not in f:
        n = f[:-4]
        flatten(os.path.join(WORK, f), os.path.join(WORK, n + '-plano.png'), os.path.join(WORK, n + '-silueta.png') if n in ('pieza-tapa', 'pieza-cuerpo') else None)
        print('aplanado', n)
