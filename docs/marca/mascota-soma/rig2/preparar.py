# Paso 2 de SOMA v2: separa los rasgos animables de cada figura (cejas, ojos, boca) en capas propias, rellena
# la piel que había debajo (relleno armónico: continúa el brillo y la sombra de alrededor), amplía todo con
# Lanczos y arma soma2-datos.js con las imágenes (WebP en data URI), las medidas y los efectos.
# En reposo, capas encima del cuerpo = el dibujo de la lámina, píxel por píxel.
# Uso: python -I preparar.py   (después de recortar.py)
import base64, io, json, os
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as nd
from scipy.sparse import lil_matrix
from scipy.sparse.linalg import spsolve

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, 'work')
FIG = {k: v for k, v in json.load(open(os.path.join(HERE, 'figuras.json'), encoding='utf8')).items() if not k.startswith('_')}
REC = json.load(open(os.path.join(WORK, 'recortes.json')))
ALTO_SALIDA = 1000      # alto aproximado (px) de cada pose ya ampliada: nítida hasta ~1000 px en pantalla
ESCALA_CARAS = 3        # las caras sueltas se amplían 3× (se trasplantan a cualquier pose)
ALTO_RIG = 1850         # alto de SOMA de pie (pose senalar) en unidades del rig


def harmonic(img, region):
    """Rellena `region` resolviendo Laplace con los píxeles de alrededor como borde (por canal)."""
    ys, xs = np.where(region)
    idx = -np.ones(region.shape, int); idx[ys, xs] = np.arange(len(ys))
    n = len(ys); A = lil_matrix((n, n)); b = np.zeros((n, 3))
    H, W = region.shape
    for i, (y, x) in enumerate(zip(ys, xs)):
        A[i, i] = 4
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            yy, xx = min(max(y + dy, 0), H - 1), min(max(x + dx, 0), W - 1)
            if region[yy, xx]: A[i, idx[yy, xx]] -= 1
            else: b[i] += img[yy, xx]
    A = A.tocsr(); out = img.copy()
    for c in range(3): out[ys, xs, c] = spsolve(A, b[:, c])
    return out


def feat_mask(a, box):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1); lum = a @ [.3, .59, .11]
    gold = (r > 150) & (g > 110) & (b < 120) & (r - b > 60)
    f = ((lum < 48) | ((mn > 160) & (mx - mn < 70)) | ((r > 140) & (r - g > 45))) & ~gold
    if isinstance(box, np.ndarray): inbox = box
    else: x0, y0, x1, y1 = box; inbox = np.zeros(f.shape, bool); inbox[max(y0, 0):y1, max(x0, 0):x1] = True
    f = nd.binary_closing(f, iterations=1) & inbox
    lab, n = nd.label(f); sizes = nd.sum(f, lab, range(1, n + 1))
    f = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= 12])
    return nd.binary_fill_holes(f)


def webp(im, q=92):
    buf = io.BytesIO(); im.save(buf, 'WEBP', quality=q, method=6, exact=True)
    return 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()


def up(arr_rgba, k):
    im = Image.fromarray(arr_rgba, 'RGBA')
    w, h = round(im.width * k), round(im.height * k)
    im = im.resize((w, h), Image.LANCZOS)
    rgb = im.convert('RGB').filter(ImageFilter.UnsharpMask(radius=1.6 * k / 2, percent=45, threshold=2))
    im = Image.merge('RGBA', (*rgb.split(), im.split()[3]))
    return im


def coin_geo(rgba):
    a = rgba[..., :3].astype(float); al = rgba[..., 3] > 200
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    gold = (r > 170) & (g > 130) & (b < 130) & (r - b > 70) & al
    H = gold.shape[0]; top = np.zeros_like(gold); top[:int(H * .3)] = True
    lab, n = nd.label(gold & top)
    if not n: return None
    sizes = nd.sum(gold, lab, range(1, n + 1)); k = int(np.argmax(sizes)) + 1
    ys, xs = np.where(lab == k)
    rr = (xs.max() - xs.min() + 1) / 2 + 2.5      # + el contorno de tinta
    return dict(cx=float((xs.max() + xs.min()) / 2), top=float(ys.min() - 2.5), r=float(rr))


datos = {}
geo = {}
for name, f in FIG.items():
    src = np.array(Image.open(os.path.join(WORK, f'{name}.png')).convert('RGBA'))
    ox, oy = REC[name]['origen']
    a = src[..., :3].astype(float); alpha = src[..., 3]
    solid = alpha > 250
    body = a.copy()
    capas = {}
    rostro = f.get('rostro', {})
    hueco = np.zeros(alpha.shape, bool)
    cajas = {rol: [v - o for v, o in zip(spec[:4], (ox, oy, ox, oy))] for rol, spec in rostro.items()}
    # Cada mancha (componente) va entera al rasgo cuya caja contiene su centro (si hay dos, gana la boca y
    # luego el ojo): así la comisura de la boca que entra en la caja del ojo no se va con el ojo.
    PRI = {'boca': 0, 'ojo_i': 1, 'ojo_d': 1, 'ceja_i': 2, 'ceja_d': 2}
    union = np.zeros(alpha.shape, bool)
    for c in cajas.values(): union[max(c[1], 0):c[3], max(c[0], 0):c[2]] = True
    U = feat_mask(a, union) & solid
    lab, n = nd.label(U)
    masks = {rol: np.zeros_like(U) for rol in cajas}
    inside = lambda c, x, y: c[0] <= x < c[2] and c[1] <= y < c[3]
    for i, sl in enumerate(nd.find_objects(lab)):
        comp = lab[sl] == i + 1
        cy_, cx_ = nd.center_of_mass(comp); cy_ += sl[0].start; cx_ += sl[1].start
        cands = [r for r, c in cajas.items() if inside(c, cx_, cy_)]
        if not cands:
            cands = [max(cajas, key=lambda r: (lab[max(cajas[r][1], 0):cajas[r][3], max(cajas[r][0], 0):cajas[r][2]] == i + 1).sum())]
        r = min(cands, key=lambda r: PRI.get(r, 3)); c = cajas[r]
        keep = np.zeros_like(U); keep[sl] = comp
        box = np.zeros_like(U); box[max(c[1] - 3, 0):c[3] + 3, max(c[0] - 3, 0):c[2] + 3] = True
        masks[r] |= keep & box
    for rol, spec in rostro.items():
        m = masks[rol]
        if not m.any(): print('  ¡sin rasgo!', name, rol); continue
        otros = np.zeros_like(m)
        for r, mm in masks.items():
            if r != rol: otros |= mm
        layer = nd.binary_dilation(m, iterations=2) & solid & ~nd.binary_dilation(otros, iterations=1)
        hueco |= nd.binary_dilation(m, iterations=3) & solid
        ys, xs = np.where(layer)
        geo_r = dict(caja=[int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
                     cx=float(xs.mean()), cy=float(ys.mean()))
        ym, xm = np.where(m)
        geo_r.update(top=float(ym.min()), bot=float(ym.max() + 1), left=float(xm.min()), right=float(xm.max() + 1))
        if 'cerrado' in spec: geo_r['cerrado'] = True
        capas[rol] = (layer, geo_r)
    # Que el relleno no toque el contorno exterior: solo dentro del cuerpo, lejos del borde.
    interior = nd.binary_erosion(solid, iterations=4)
    hueco &= interior
    if hueco.any():
        body = harmonic(a, hueco)
        body = nd.gaussian_filter(body, (1.0, 1.0, 0)) * hueco[..., None] + body * ~hueco[..., None]
    H, W = alpha.shape
    k = ESCALA_CARAS if name.startswith('cara_') else max(1.0, ALTO_SALIDA / H)
    body_rgba = np.dstack([body.round().clip(0, 255).astype(np.uint8), alpha])
    Image.fromarray(body_rgba, 'RGBA').save(os.path.join(WORK, f'{name}-sin-cara.png'))
    rec = dict(w=W, h=H, origen=[ox, oy], k=round(k, 4), cuerpo=webp(up(body_rgba, k)), rasgos={}, efectos={})
    for rol, (layer, g) in capas.items():
        x0, y0, x1, y1 = g['caja']; x0 -= 2; y0 -= 2; x1 += 2; y1 += 2
        soft = nd.gaussian_filter(layer.astype(float), .7) * (alpha / 255)
        soft = np.maximum(soft, layer * (alpha / 255) * .0)  # (borde suave hacia la piel)
        rgba = np.dstack([a.round().astype(np.uint8), (soft * 255).round().clip(0, 255).astype(np.uint8)])[y0:y1, x0:x1]
        g['caja'] = [x0, y0, x1, y1]
        rec['rasgos'][rol] = dict(img=webp(up(rgba, k)), **{kk: (round(v, 2) if isinstance(v, float) else v) for kk, v in g.items()})
    for ef, e in REC[name]['efectos'].items():
        im = np.array(Image.open(os.path.join(WORK, f'{name}-{ef}.png')).convert('RGBA'))
        rec['efectos'][ef] = dict(img=webp(up(im, k)), x=e['origen'][0] - ox, y=e['origen'][1] - oy, w=e['tam'][0], h=e['tam'][1])
    # Apoyo: fila más baja con figura; centro: promedio de las columnas del 3 % más bajo.
    ys, xs = np.where(solid)
    piso = float(ys.max() + 1)
    low = ys > piso - max(4, H * .03)
    rec['piso'] = piso; rec['centro'] = float(xs[low].mean() if not name.startswith('cara_') else W / 2)
    rec['moneda'] = coin_geo(src)
    datos[name] = rec
    print(name, f'{W}x{H}', 'k', round(k, 2), 'rasgos', list(rec['rasgos']), 'moneda', rec['moneda'] and round(rec['moneda']['r'], 1))

# Unidades del rig: senalar mide ALTO_RIG de alto; las demás, a la escala en que la lámina las dibuja.
ref = datos['senalar']
u_ref = ALTO_RIG / ref['h']
for name, d in datos.items():
    d['u'] = round(u_ref / FIG[name].get('tam', 1), 4)      # la lámina dibuja las poses chicas a la misma escala

out = os.path.join(HERE, 'soma2-datos.js')
js = '// Generado por preparar.py a partir de ../referencia-lamina-v2.webp. No editar a mano.\nwindow.SOMA2_DATOS = ' + json.dumps(datos, ensure_ascii=False, separators=(',', ':')) + ';\n'
open(out, 'w', encoding='utf8').write(js)
print('soma2-datos.js', len(js) // 1024, 'KB')
for name, d in datos.items(): print(f'  {name:14s} u={d["u"]:.3f}  alto rig={d["h"] * d["u"]:.0f}')
