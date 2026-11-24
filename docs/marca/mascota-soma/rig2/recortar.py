# Paso 1 de SOMA v2: recorta cada figura de la lámina v2 con su borde limpio (sin fondo, sin sombra del piso,
# sin el halo verde pálido). Los píxeles de la figura son los de la lámina; solo el anillo del borde se
# "desmezcla" del fondo para que quede transparente sin aureola. Uso: python -I recortar.py → work/<fig>.png
import json, os
import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, 'work'); os.makedirs(WORK, exist_ok=True)
FIG = {k: v for k, v in json.load(open(os.path.join(HERE, 'figuras.json'), encoding='utf8')).items() if not k.startswith('_')}
L = np.array(Image.open(os.path.join(HERE, '..', 'referencia-lamina-v2.webp')).convert('RGB')).astype(float)
H, W, _ = L.shape
mx, mn = L.max(-1), L.min(-1); lum = L @ [.3, .59, .11]
# Fondo: claro y poco saturado (blanco, halo verde pálido, sombra gris del piso), conectado al borde de la lámina.
cand = ((mn > 150) & (mx - mn < 70) & (lum > 185)) | ((L[..., 1] > 195) & (L[..., 1] - L[..., 0] > 25) & (lum > 175))   # + halo verde pálido
lab, _ = nd.label(cand)
bg = np.isin(lab, list(set(np.unique(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]])) - {0}))
for f in FIG.values():                                   # fondo encerrado entre las piernas (no toca el borde)
    for x, y in f.get('huecos', []): bg |= (lab == lab[y, x]) & (lab[y, x] > 0)
figlab, _ = nd.label(~bg)


def matte(mask, box):
    """RGBA de la figura `mask` (bool, tamaño lámina) recortada a `box` con un margen, borde desmezclado."""
    x0, y0, x1, y1 = box; x0 -= 4; y0 -= 4; x1 += 4; y1 += 4
    m = mask[y0:y1, x0:x1]; a = L[y0:y1, x0:x1]; b = bg[y0:y1, x0:x1]
    inner = nd.binary_erosion(m, iterations=1)
    ring = nd.binary_dilation(m, iterations=2) & ~inner
    far_bg = b & ~nd.binary_dilation(m, iterations=3)
    _, ib = nd.distance_transform_edt(~far_bg, return_indices=True)
    _, ik = nd.distance_transform_edt(~nd.binary_erosion(m, iterations=2), return_indices=True)
    B = a[ib[0], ib[1]]; K = a[ik[0], ik[1]]
    d = K - B; den = np.maximum((d * d).sum(-1), 1)
    al = np.clip(((a - B) * d).sum(-1) / den, 0, 1)
    alpha = np.where(inner, 1.0, np.where(ring, al, 0.0))
    alpha[ring & (np.abs(d).sum(-1) < 60)] = m[ring & (np.abs(d).sum(-1) < 60)]   # sin contraste: binario
    col = np.where(alpha[..., None] > .02, (a - (1 - alpha[..., None]) * B) / np.maximum(alpha[..., None], .02), a)
    col = np.where(inner[..., None], a, np.clip(col, 0, 255))
    return np.dstack([col, alpha * 255]).round().astype(np.uint8), [x0, y0]


out = {}
for name, f in FIG.items():
    x0, y0, x1, y1 = f['caja']
    sub = figlab[y0:y1, x0:x1]
    ids, cnt = np.unique(sub[sub > 0], return_counts=True)
    main = ids[np.argmax(cnt)]
    mask = np.zeros((H, W), bool); mask[y0:y1, x0:x1] = sub == main
    mask = nd.binary_fill_holes(mask) & (~bg | (figlab == main))      # huecos de fondo encerrados quedan fuera
    ys, xs = np.where(mask)
    box = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
    rgba, org = matte(mask, box)
    Image.fromarray(rgba, 'RGBA').save(os.path.join(WORK, f'{name}.png'))
    rec = dict(origen=org, tam=[rgba.shape[1], rgba.shape[0]], efectos={})
    for ef, (ex0, ey0, ex1, ey1) in f.get('efectos', {}).items():
        s2 = figlab[ey0:ey1, ex0:ex1]
        em = np.zeros((H, W), bool); em[ey0:ey1, ex0:ex1] = (s2 > 0) & (s2 != main)
        em = nd.binary_opening(em, iterations=1) | (em & nd.binary_dilation(nd.binary_opening(em, iterations=1), iterations=2))
        lab_e, n_e = nd.label(em); sizes = nd.sum(em, lab_e, range(1, n_e + 1))
        em = np.isin(lab_e, [i + 1 for i, s in enumerate(sizes) if s >= 15])
        ys, xs = np.where(em)
        ebox = [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]
        erg, eorg = matte(em, ebox)
        Image.fromarray(erg, 'RGBA').save(os.path.join(WORK, f'{name}-{ef}.png'))
        rec['efectos'][ef] = dict(origen=eorg, tam=[erg.shape[1], erg.shape[0]])
    out[name] = rec
    print(name, rec['tam'], list(rec['efectos']))
json.dump(out, open(os.path.join(WORK, 'recortes.json'), 'w'), indent=1)

# Diagnóstico: todas las figuras sobre gris medio, en su lugar de la lámina.
dia = Image.new('RGBA', (W, H), (110, 120, 115, 255))
for name, r in out.items():
    dia.alpha_composite(Image.open(os.path.join(WORK, f'{name}.png')), tuple(r['origen']))
    for ef, e in r['efectos'].items():
        dia.alpha_composite(Image.open(os.path.join(WORK, f'{name}-{ef}.png')), tuple(e['origen']))
dia.convert('RGB').save(os.path.join(WORK, 'diag-recortes.png'))
