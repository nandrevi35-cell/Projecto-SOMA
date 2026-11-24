# Paso 1b del muñeco: recorta las piezas sueltas (guantes, teléfono, tableta, zapatillas) de la lámina y,
# de la pose pulgar ya preparada, la tapa (aro + abertura) y la moneda únicas.
# Uso: python -I preparar_piezas.py   (después de preparar_poses.py) → work/pieza-*.png, work/piezas.json
import json, os
from collections import deque
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, 'work')
POSES = json.load(open(os.path.join(HERE, 'poses.json'), encoding='utf8'))
PIEZAS = {k: v for k, v in json.load(open(os.path.join(HERE, 'piezas.json'), encoding='utf8')).items() if not k.startswith('_')}
lamina = np.array(Image.open(os.path.join(HERE, '..', 'referencia-lamina.webp')).convert('RGB')).astype(int)
N4 = ((1, 0), (-1, 0), (0, 1), (0, -1))


def flood(seeds, allowed):
    H, W = allowed.shape
    seen = np.zeros((H, W), bool)
    q = deque((y, x) for y, x in zip(*np.where(seeds & allowed)))
    for y, x in q: seen[y, x] = True
    while q:
        y, x = q.popleft()
        for dy, dx in N4:
            yy, xx = y + dy, x + dx
            if 0 <= yy < H and 0 <= xx < W and allowed[yy, xx] and not seen[yy, xx]:
                seen[yy, xx] = True; q.append((yy, xx))
    return seen


def dilate(m, r):
    o = m.copy()
    for _ in range(r):
        n = o.copy(); n[1:] |= o[:-1]; n[:-1] |= o[1:]; n[:, 1:] |= o[:, :-1]; n[:, :-1] |= o[:, 1:]; o = n
    return o


def largest(mask):
    H, W = mask.shape
    lab = np.zeros((H, W), np.int32); best, bestn, n = 0, 0, 0
    for y0, x0 in zip(*np.where(mask)):
        if lab[y0, x0]: continue
        n += 1; lab[y0, x0] = n; q = deque([(y0, x0)]); s = 0
        while q:
            y, x = q.popleft(); s += 1
            for dy, dx in N4:
                yy, xx = y + dy, x + dx
                if 0 <= yy < H and 0 <= xx < W and mask[yy, xx] and not lab[yy, xx]:
                    lab[yy, xx] = n; q.append((yy, xx))
        if s > bestn: best, bestn = n, s
    return lab == best


out = {}
for name, p in PIEZAS.items():
    x0, y0, x1, y1 = POSES[p['pose']]['recorte']
    a = lamina[y0:y1, x0:x1]
    H, W, _ = a.shape
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1)
    lum = .3 * r + .59 * g + .11 * b
    poly = Image.new('1', (W, H), 0); ImageDraw.Draw(poly).polygon([tuple(v) for v in p['poligono']], fill=1)
    inside = np.array(poly, bool)
    edge = inside & ~(~dilate(~inside, 1))
    light = (mn > 175) & (mx - mn < 48)
    bg = flood(edge & light, light & inside)                   # fondo claro que entra por el borde del polígono
    if p['modo'] == 'guante':
        # El polígono corta el guante en el puño, así que el fondo no se busca por relleno desde el borde:
        # se descarta lo que tiene color de halo (verde pálido) y luego se queda la pieza blanca más grande.
        halo = (g - r >= 7) & (mn < 245) & light
        whiteish = (mn > 150) & (mx - mn < 50) & inside & ~halo
        if p.get('sin_oro'): whiteish &= ~((r > 170) & (b < 140) & (r - b > 60))
        whiteish = largest(dilate(whiteish, 1)) & whiteish
        ink = (lum < 80) & inside & dilate(whiteish, 5)
        keep = whiteish | ink
        keep = dilate(keep, 1) & ~(~dilate(~keep, 1)) | keep      # cierra huecos de 1 px
    else:
        # Verde oscuro del cuerpo que asoma por detrás (entra por el borde del polígono); la pantalla del
        # teléfono es un verde más claro y no se toca.
        bodyish = (g - r > 20) & (g < 112) & (lum > 35) & inside      # sin la tinta del contorno (más oscura)
        keep = inside & ~bg
        if p.get('sin_cuerpo'): keep &= ~flood(edge & bodyish, bodyish)
        keep = largest(keep)
    keep &= inside
    ys, xs = np.where(keep)
    bx0, by0, bx1, by1 = xs.min() - 2, ys.min() - 2, xs.max() + 3, ys.max() + 3
    rgba = np.dstack([a.astype(np.uint8), (keep * 255).astype(np.uint8)])[by0:by1, bx0:bx1]
    Image.fromarray(rgba, 'RGBA').save(os.path.join(WORK, f'pieza-{name}.png'))
    rec = dict(origen=[int(bx0), int(by0)], tam=[int(bx1 - bx0), int(by1 - by0)], pose=p['pose'])
    for k in ('muneca', 'hacia_codo', 'tobillo'):
        if k in p: rec[k] = p[k]
    out[name] = rec
    print('pieza', name, rec['tam'])

# Tapa (aro + abertura, sin la moneda) y moneda: de la pose pulgar ya preparada (cara borrada, moneda aparte).
cuerpo = np.array(Image.open(os.path.join(WORK, 'pulgar-cuerpo.png')).convert('RGBA'))
moneda = np.array(Image.open(os.path.join(WORK, 'pulgar-moneda.png')).convert('RGBA'))
TAPA_Y = 104   # debajo de esta línea empieza el cuerpo redondo (que se dibuja en vector)
tapa = cuerpo.copy(); tapa[TAPA_Y:, :, 3] = 0
tapa[:, :112, 3] = 0; tapa[:, 326:, 3] = 0                       # fuera la mano del pulgar y el borde derecho
med = json.load(open(os.path.join(WORK, 'medidas.json'), encoding='utf8'))['pulgar']['moneda']
yy, xx = np.mgrid[0:tapa.shape[0], 0:tapa.shape[1]]
ring = ((xx - med['cx']) ** 2 + (yy - med['cy']) ** 2 <= (med['r'] + 5) ** 2) & (yy < med['cy'] + 2)
tapa[ring, 3] = 0                                                  # el contorno de la moneda queda con la moneda
ys, xs = np.where(tapa[..., 3] > 0)
bx0, by0, bx1, by1 = xs.min(), ys.min(), xs.max() + 1, TAPA_Y
Image.fromarray(tapa[by0:by1, bx0:bx1], 'RGBA').save(os.path.join(WORK, 'pieza-tapa.png'))
out['tapa'] = dict(origen=[int(bx0), int(by0)], tam=[int(bx1 - bx0), int(by1 - by0)], pose='pulgar')
ys, xs = np.where(moneda[..., 3] > 0)
bx0, by0, bx1, by1 = xs.min() - 1, ys.min() - 1, xs.max() + 2, ys.max() + 2
Image.fromarray(moneda[by0:by1, bx0:bx1], 'RGBA').save(os.path.join(WORK, 'pieza-moneda.png'))
out['moneda'] = dict(origen=[int(bx0), int(by0)], tam=[int(bx1 - bx0), int(by1 - by0)], pose='pulgar')
json.dump(out, open(os.path.join(WORK, 'piezas.json'), 'w', encoding='utf8'), indent=1)

# Hoja de diagnóstico sobre gris.
ims = [(n, Image.open(os.path.join(WORK, f'pieza-{n}.png'))) for n in out]
Wt = sum(im.width + 8 for _, im in ims); Ht = max(im.height for _, im in ims) + 14
sheet = Image.new('RGB', (Wt, Ht), (128, 128, 128)); x = 0
for n, im in ims:
    sheet.paste(im, (x, 14), im); ImageDraw.Draw(sheet).text((x + 2, 1), n, fill=(255, 255, 0)); x += im.width + 8
sheet.save(os.path.join(WORK, 'piezas-diag.png'))
