# Vectoriza a SOMA (mascota oficial) desde la lámina de referencia, fiel al original.
# Pasos: limpiar fondo encerrado → reducir a la paleta exacta del personaje → calcar con vtracer →
# reemplazar el relleno verde del cuerpo por un degradado suave → contorno de la moneda.
# Uso: python -I build_soma.py   (entrada: ref-soma-limpio.png, salida: soma-oficial.svg)
from PIL import Image, ImageFilter
import numpy as np, vtracer, re

S = 5  # escala de trabajo
src = Image.open('ref-soma-limpio.png').convert('RGBA')
a = np.array(src).astype(int)
H0, W0 = a.shape[:2]
r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
mx, mn = a[..., :3].max(-1), a[..., :3].min(-1)
yy, xx = np.mgrid[0:H0, 0:W0]

# 1) Fondo encerrado: verde muy claro entre las piernas / bajo la tableta y la sombra del piso; cuña blanca junto a la moneda.
light_green = (mn > 180) & (mx - mn < 50) & (g - r >= 5)
remove = (yy >= 300) & light_green
remove |= (yy < 80) & (xx < 215) & (mn > 200) & (mx - mn < 30)
a[..., 3] = np.where(remove, 0, al)
clean = Image.fromarray(a.astype(np.uint8), 'RGBA')

# Contorno de la moneda: círculo que ajusta los píxeles dorados de arriba.
gold = (r > 180) & (g > 130) & (b < 110) & (yy < 90) & (al > 0)
gy, gx = np.where(gold)
cr0 = (gx.max() - gx.min()) / 2  # el borde inferior lo tapa el aro: el centro sale del borde superior + radio
coin = ((gx.min() + gx.max()) / 2, gy.min() + cr0, cr0)

# 2) Paleta exacta: colores del cuerpo y, aparte, los de la boca (si no, el rojo se pierde).
big = clean.resize((W0 * S, H0 * S), Image.LANCZOS)
rgb = big.convert('RGB').filter(ImageFilter.MedianFilter(13)).filter(ImageFilter.MedianFilter(13))
alpha = np.array(big.split()[-1].filter(ImageFilter.GaussianBlur(3))) > 127
A = np.array(rgb).astype(np.float32); H, W, _ = A.shape

# Paleta fija tomada de la referencia (tinta, verdes, brillos, oro, blancos, boca).
PALETTE = {
    'tinta': '#082016', 'verdeOscuro': '#0E4026', 'verde': '#135934', 'verdeMedio': '#206E42',
    'brillo': '#648C6C', 'brilloClaro': '#96B498', 'sombraGuante': '#D5DAD5', 'blanco': '#F9FAF9', 'oliva': '#505A3F',
    'oro': '#E1B23C', 'oroOscuro': '#B98A2A', 'boca': '#341B0C', 'bocaBorde': '#826850', 'lengua': '#DC583D',
}
pal = np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)] for h in PALETTE.values()], np.float32)
flat = A.reshape(-1, 3); lab = np.empty(len(flat), np.int32)
for i in range(0, len(flat), 200000):
    lab[i:i + 200000] = ((flat[i:i + 200000, None, :] - pal[None]) ** 2).sum(-1).argmin(1)
q = pal[lab].astype(np.uint8); q[~alpha.reshape(-1)] = (255, 0, 255)
Image.fromarray(q.reshape(H, W, 3)).filter(ImageFilter.ModeFilter(13)).save('ref-soma-plano.png')

# 3) Calco
vtracer.convert_image_to_svg_py('ref-soma-plano.png', 'calco.svg', colormode='color', hierarchical='cutout', mode='spline',
    filter_speckle=18, color_precision=8, layer_difference=2, corner_threshold=110, length_threshold=10.0, max_iterations=10,
    splice_threshold=45, path_precision=1)
m = Image.fromarray(np.where(alpha, 0, 255).astype(np.uint8)).convert('RGB'); m.save('silueta.png')
vtracer.convert_image_to_svg_py('silueta.png', 'silueta.svg', colormode='binary', mode='spline', filter_speckle=40,
    corner_threshold=110, length_threshold=10.0)

s = open('calco.svg', encoding='utf8').read()
head = s[:s.find('<path')]
paths = re.findall(r'<path[^>]*/>', s)
def rgbof(p):
    h = re.search(r'fill="#([0-9A-Fa-f]{6})"', p).group(1); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
def is_magenta(c): return c[0] > 200 and c[1] < 90 and c[2] > 200
BODY = {PALETTE['verdeOscuro'], PALETTE['verde'], PALETTE['verdeMedio']}
def is_body_green(c): return '#%02X%02X%02X' % c in BODY
def is_mouth_dark(c): return c[0] > c[1] + 15 and c[0] < 70 and c[2] < 30
SNAP = list(PALETTE.values()) + ['#FF00FF']
SNAP_RGB = [tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) for h in SNAP]
def snap(c):
    # cada trazo toma el color exacto de la paleta más cercano (evita tintes rosados del fondo temporal)
    k = min(range(len(SNAP_RGB)), key=lambda i: sum((c[j] - SNAP_RGB[i][j]) ** 2 for j in range(3)))
    return SNAP_RGB[k]
out = []
for p in paths:
    c = snap(rgbof(p))
    p = re.sub(r'fill="#[0-9A-Fa-f]{6}"', 'fill="#%02X%02X%02X"' % c, p)
    if is_magenta(c) or is_body_green(c): continue
    if is_mouth_dark(c): p = re.sub(r'fill="#[0-9A-Fa-f]{6}"', 'fill="#561B0B"', p)
    out.append(p)
sil = re.findall(r'<path[^>]*/>', open('silueta.svg', encoding='utf8').read())[0]
sil = re.sub(r'fill="[^"]*"', 'fill="url(#cuerpo)"', sil)
cx, cy, cr = (v * S for v in coin)
defs = '''<defs>
 <radialGradient id="cuerpo" cx="0.38" cy="0.26" r="0.78">
  <stop offset="0" stop-color="#2A7A49"/><stop offset="0.38" stop-color="#1D6B40"/><stop offset="0.68" stop-color="#145632"/><stop offset="1" stop-color="#0B3B22"/>
 </radialGradient>
</defs>'''
ring = f'<path d="M{cx - cr:.1f} {cy:.1f} A{cr:.1f} {cr:.1f} 0 0 1 {cx + cr:.1f} {cy:.1f}" fill="none" stroke="#3A2A0E" stroke-width="{2.2 * S:.1f}" stroke-linecap="round"/>'
svg = head.replace('<svg ', f'<svg viewBox="0 0 {W} {H}" ', 1) + defs + '\n' + sil + '\n' + '\n'.join(out) + '\n</svg>'  # la moneda ya trae su contorno del calco
open('soma-oficial.svg', 'w', encoding='utf8').write(svg)
print('paleta', len(pal), 'trazos', len(paths), '->', len(out), 'moneda', [round(v) for v in coin], 'KB', len(svg) // 1024)
