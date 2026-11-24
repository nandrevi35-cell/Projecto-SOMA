# Modelo único de SOMA: el cuerpo, el aro y las piernas de la pose pulgar de la lámina (el dibujo oficial), sin
# el guante del pulgar ni la tableta, que pasan a ser piezas. Lo que esas piezas tapaban se reconstruye: la
# franja dorada sigue su curva, el contorno sigue la forma de la vasija y el resto es el verde del cuerpo.
# Uso: python -I preparar_cuerpo.py   (después de preparar_poses.py y preparar_piezas.py)
import json, os
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, 'work')
PIEZAS = json.load(open(os.path.join(HERE, 'piezas.json'), encoding='utf8'))
# Forma de la vasija (px de la lámina, pose pulgar): superelipse medida sobre el dibujo; la misma de soma-muneco.js.
V = dict(cx=225, cy=205, a=139, top=115, bot=141, nTop=2.4, nBot=2.1)
INK, BODY, GOLD, GOLD_D = (8, 32, 22), (19, 89, 52), (225, 178, 60), (185, 138, 42)


def vasija(shape, grow=0.0):
    pts = []
    for i in range(720):
        th = 2 * np.pi * i / 720; c, s = np.cos(th), np.sin(th); n = V['nTop'] if s < 0 else V['nBot']
        pts.append((V['cx'] + (V['a'] + grow) * np.sign(c) * abs(c) ** (2 / n),
                    V['cy'] + ((V['top'] if s < 0 else V['bot']) + grow) * np.sign(s) * abs(s) ** (2 / n)))
    im = Image.new('1', (shape[1], shape[0]), 0); ImageDraw.Draw(im).polygon(pts, fill=1)
    return np.array(im, bool)


def poly(shape, pts, grow=0):
    im = Image.new('1', (shape[1], shape[0]), 0); ImageDraw.Draw(im).polygon([tuple(p) for p in pts], fill=1)
    m = np.array(im, bool)
    for _ in range(grow):
        n = m.copy(); n[1:] |= m[:-1]; n[:-1] |= m[1:]; n[:, 1:] |= m[:, :-1]; n[:, :-1] |= m[:, 1:]; m = n
    return m


A = np.array(Image.open(os.path.join(WORK, 'pulgar-cuerpo.png')).convert('RGBA')).astype(int)
H, W = A.shape[:2]
rgb, alpha = A[..., :3], A[..., 3] > 0
r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
yy, xx = np.mgrid[0:H, 0:W]
sup = vasija((H, W))
inner = vasija((H, W), -5.5)                                    # sin el anillo del contorno
tapada = poly((H, W), PIEZAS['pulgar_arriba']['poligono'], 2) | poly((H, W), PIEZAS['tableta']['poligono'], 2)
tapa_zona = (yy < 106) & (xx >= 110) & (xx <= 330)

keep = (vasija((H, W), 2) | tapa_zona) & alpha & ~tapada
hueco = sup & ~keep

# Franja dorada: centro y grosor por columna medidos donde se ve; un polinomio la continúa bajo las piezas.
gold = (r > 170) & (g > 120) & (b < 125) & (r - b > 70) & keep & inner & (yy > 140)
xs, top, bot = [], [], []
for x in range(W):
    ys = np.where(gold[:, x])[0]
    if len(ys) > 6: xs.append(x); top.append(ys.min()); bot.append(ys.max())
xs, top, bot = np.array(xs), np.array(top), np.array(bot)
cfit = np.polyfit(xs, (top + bot) / 2, 3); hfit = np.polyfit(xs, (bot - top) / 2, 1)
cen = np.polyval(cfit, xx); half = np.polyval(hfit, xx)

out = rgb.copy()
out[hueco] = BODY
band = hueco & inner & (np.abs(yy - cen) <= half)
out[band] = GOLD
out[band & (yy - cen > half * .55)] = GOLD_D                  # borde inferior de la franja, más oscuro
out[hueco & ~inner] = INK                                     # contorno de la vasija
a_out = keep | hueco
# El contorno de la moneda va con la moneda (si no, queda un arco al moverla).
med_m = json.load(open(os.path.join(WORK, 'medidas.json'), encoding='utf8'))['pulgar']
mo = med_m['moneda']
a_out &= ~((((xx - mo['cx']) ** 2 + (yy - mo['cy']) ** 2) <= (mo['r'] + 5) ** 2) & (yy < mo['cy'] + 2))
# Restos de la cara (puntas de pupila, lengua): la cara se dibuja en vector encima.
R = med_m['rostro']; rest = np.zeros((H, W), bool)
for e in R['ojos']:
    rest |= ((xx - e['cx']) / (e['rx'] + 9)) ** 2 + ((yy - e['cy']) / (e['ry'] + 9)) ** 2 <= 1
bo = R['boca']; mcx = (bo['i'][0] + bo['d'][0]) / 2; mcy = (min(bo['i'][1], bo['d'][1]) + bo['abajo'][1]) / 2
rest |= ((xx - mcx) / ((bo['d'][0] - bo['i'][0]) / 2 + 12)) ** 2 + ((yy - mcy) / ((bo['abajo'][1] - min(bo['i'][1], bo['d'][1])) / 2 + 12)) ** 2 <= 1
for x0_, y0_, xm, ym, x1_, y1_, gr in R['cejas']:
    cx_, cy_ = 2 * xm - (x0_ + x1_) / 2, 2 * ym - (y0_ + y1_) / 2
    for t in np.linspace(0, 1, 40):
        px = (1 - t) ** 2 * x0_ + 2 * (1 - t) * t * cx_ + t ** 2 * x1_; py = (1 - t) ** 2 * y0_ + 2 * (1 - t) * t * cy_ + t ** 2 * y1_
        rest |= (xx - px) ** 2 + (yy - py) ** 2 <= (gr / 2 + 6) ** 2
franja = (np.abs(yy - cen) <= half + 3) & (r > 150) & (b < 125)      # la franja real, no restos anaranjados de la lengua
out[rest & inner & ~franja & a_out] = BODY
Image.fromarray(np.dstack([out.astype(np.uint8), (a_out * 255).astype(np.uint8)]), 'RGBA').save(os.path.join(WORK, 'pieza-cuerpo.png'))

# Piernas y zapatillas: lo que queda debajo de la vasija (sin la tableta).
# (dentro de la vasija solo las columnas de cada pierna: así sus extremos quedan debajo del cuerpo, sin el
# trozo de contorno inferior que hay entre ambas)
columnas = ((xx >= 158) & (xx <= 206)) | ((xx >= 234) & (xx <= 284))
legs = alpha & (yy > 322) & (~vasija((H, W), 8) | columnas) & ~tapada
ys, xs2 = np.where(legs)
x0, y0, x1, y1 = xs2.min() - 1, ys.min() - 1, xs2.max() + 2, ys.max() + 2
Image.fromarray(np.dstack([rgb.astype(np.uint8), (legs * 255).astype(np.uint8)])[y0:y1, x0:x1], 'RGBA').save(os.path.join(WORK, 'pieza-piernas.png'))

med = json.load(open(os.path.join(WORK, 'piezas.json'), encoding='utf8'))
med['cuerpo'] = dict(origen=[0, 0], tam=[W, H], pose='pulgar')
med['piernas'] = dict(origen=[int(x0), int(y0)], tam=[int(x1 - x0), int(y1 - y0)], pose='pulgar')
json.dump(med, open(os.path.join(WORK, 'piezas.json'), 'w', encoding='utf8'), indent=1)
dia = Image.new('RGBA', (W * 2, H), (150, 150, 150, 255))
dia.alpha_composite(Image.open(os.path.join(WORK, 'pieza-cuerpo.png')), (0, 0))
dia.alpha_composite(Image.open(os.path.join(WORK, 'pieza-piernas.png')), (W + x0, y0))
dia.convert('RGB').save(os.path.join(WORK, 'cuerpo-diag.png'))
print('franja', np.round(cfit, 6).tolist(), 'grosor', np.round(hfit, 4).tolist(), 'hueco', int(hueco.sum()), 'px')
