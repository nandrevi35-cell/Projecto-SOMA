# Paso 1 del rig: recorta cada pose de la lámina, quita el fondo, separa la moneda y borra la cara.
# La cara (ojos, cejas, boca) se vuelve a dibujar en vector y animada (soma-rig.js); aquí se mide
# dónde va. Uso: python -I preparar_poses.py   → work/<pose>-cuerpo.png, work/<pose>-moneda.png, work/medidas.json
import json, os
from collections import deque
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, 'work')
os.makedirs(WORK, exist_ok=True)
POSES = json.load(open(os.path.join(HERE, 'poses.json'), encoding='utf8'))
lamina = np.array(Image.open(os.path.join(HERE, '..', 'referencia-lamina.webp')).convert('RGB')).astype(int)

OPENING = (8, 32, 22)  # interior oscuro de la abertura de la vasija (tinta)
BODY = (19, 89, 52)    # verde del cuerpo: lo que quede así se reemplaza por el degradado al ensamblar

N4 = ((1, 0), (-1, 0), (0, 1), (0, -1))


def flood(seeds, allowed):
    H, W = allowed.shape
    seen = np.zeros((H, W), bool)
    q = deque((y, x) for y, x in zip(*np.where(seeds)) if allowed[y, x])
    for y, x in q: seen[y, x] = True
    while q:
        y, x = q.popleft()
        for dy, dx in N4:
            yy, xx = y + dy, x + dx
            if 0 <= yy < H and 0 <= xx < W and allowed[yy, xx] and not seen[yy, xx]:
                seen[yy, xx] = True; q.append((yy, xx))
    return seen


def components(mask):
    H, W = mask.shape
    lab = np.zeros((H, W), np.int32); n = 0; sizes = []
    for y0, x0 in zip(*np.where(mask)):
        if lab[y0, x0]: continue
        n += 1; lab[y0, x0] = n; q = deque([(y0, x0)]); s = 0
        while q:
            y, x = q.popleft(); s += 1
            for dy, dx in N4:
                yy, xx = y + dy, x + dx
                if 0 <= yy < H and 0 <= xx < W and mask[yy, xx] and not lab[yy, xx]:
                    lab[yy, xx] = n; q.append((yy, xx))
        sizes.append(s)
    return lab, sizes


def dilate(mask, r):
    out = mask.copy()
    for _ in range(r):
        m = out.copy()
        m[1:] |= out[:-1]; m[:-1] |= out[1:]; m[:, 1:] |= out[:, :-1]; m[:, :-1] |= out[:, 1:]
        out = m
    return out


def ellipse_mask(shape, cx, cy, rx, ry, rot=0.0):
    H, W = shape
    yy, xx = np.mgrid[0:H, 0:W]
    c, s = np.cos(np.radians(rot)), np.sin(np.radians(rot))
    dx, dy = xx - cx, yy - cy
    u, v = dx * c + dy * s, -dx * s + dy * c
    return (u / rx) ** 2 + (v / ry) ** 2 <= 1


def fit_ellipse(mask):
    ys, xs = np.where(mask)
    cx, cy = xs.mean(), ys.mean()
    cov = np.cov(np.vstack([xs - cx, ys - cy]))
    vals, vecs = np.linalg.eigh(cov)
    rx, ry = 2 * np.sqrt(vals[1]), 2 * np.sqrt(vals[0])   # elipse llena: semieje = 2σ
    ang = np.degrees(np.arctan2(vecs[1, 1], vecs[0, 1]))
    if ang > 90: ang -= 180
    if ang < -90: ang += 180
    if abs(ang) > 45: rx, ry, ang = ry, rx, ang - 90 * np.sign(ang)  # ry = semieje vertical
    return dict(cx=round(cx, 1), cy=round(cy, 1), rx=round(rx, 1), ry=round(ry, 1), rot=round(ang, 1))


def convex_fill(mask):
    ys, xs = np.where(mask)
    pts = sorted(set(zip(xs.tolist(), ys.tolist())))
    def cross(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lower, upper = [], []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0: lower.pop()
        lower.append(p)
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0: upper.pop()
        upper.append(p)
    hull = lower[:-1] + upper[:-1]
    im = Image.new('1', (mask.shape[1], mask.shape[0]), 0)
    ImageDraw.Draw(im).polygon(hull, fill=1, outline=1)
    return np.array(im, bool)


def fill_holes(mask):
    H, W = mask.shape
    border = np.zeros((H, W), bool); border[0, :] = border[-1, :] = border[:, 0] = border[:, -1] = True
    outside = flood(border, ~mask)
    return ~outside


medidas = {}
for name, cfg in POSES.items():
    x0, y0, x1, y1 = cfg['recorte']
    a = lamina[y0:y1, x0:x1].copy()
    H, W, _ = a.shape
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1)
    lum = 0.3 * r + 0.59 * g + 0.11 * b
    yy, xx = np.mgrid[0:H, 0:W]

    # 1) Fondo: blanco + halo verde pálido + sombra del piso, conectados al borde; huecos encerrados verde pálido.
    light = (mn > 150) & (mx - mn < 48)
    border = np.zeros((H, W), bool); border[0, :] = border[-1, :] = border[:, 0] = border[:, -1] = True
    bg = flood(border, light)
    lab, sizes = components(light & ~bg)
    for k, s in enumerate(sizes, 1):
        m = lab == k
        if (g[m] - r[m]).mean() >= 8 and np.median(mn[m]) < 235: bg |= m  # hueco con color de halo (no guante ni logo)
    for bx in cfg.get('quitar', []):
        X0, Y0, X1, Y1 = bx; box = (xx >= X0) & (xx < X1) & (yy >= Y0) & (yy < Y1)
        bg |= box & light
    for bx in cfg.get('borrar', []):  # accesorios sueltos que no son parte de SOMA (pila de monedas)
        X0, Y0, X1, Y1 = bx; bg |= (xx >= X0) & (xx < X1) & (yy >= Y0) & (yy < Y1)
    yellow = (r > 190) & (g > 150) & (b < 140) & (r - b > 70)
    for bx in cfg.get('destellos', []):  # destellos amarillos alrededor del personaje (con su borde claro)
        X0, Y0, X1, Y1 = bx; box = (xx >= X0) & (xx < X1) & (yy >= Y0) & (yy < Y1)
        bg |= box & dilate(yellow & box, 1) & ~((r < 90) & (g < 90))
    lab, sizes = components(~bg)
    main = 1 + int(np.argmax(sizes))
    alpha = lab == main
    alpha = fill_holes(alpha) & ~(bg & ~fill_holes(alpha))  # cierra agujeros de 1 px sin rellenar los huecos de fondo
    alpha &= ~bg

    # 2) Moneda: círculo dorado de arriba. Se separa para animarla (cabecea al saltar).
    gold = (r > 170) & (g > 120) & (b < 120) & (r - b > 90) & alpha
    cy0, cy1 = cfg['moneda_y']
    cx0, cx1 = cfg['moneda_x']
    coin_px = gold & (yy >= cy0) & (yy < cy1) & (xx >= cx0) & (xx < cx1)
    gy, gx = np.where(coin_px)
    ccx = (gx.min() + gx.max()) / 2
    crad = (gx.max() - gx.min()) / 2 + cfg.get('moneda_borde', 2.5)
    ccy = gy.min() - cfg.get('moneda_borde', 2.5) + crad
    in_coin = ellipse_mask((H, W), ccx, ccy, crad, crad) & alpha
    # La parte visible de la moneda termina en el borde delantero del aro: por columna, la moneda es lo que
    # queda arriba del primer píxel verde (aro) bajo el centro de la moneda.
    coin_mask = np.zeros((H, W), bool)
    rim_front = []  # borde delantero del aro bajo la moneda: [x, y] por columna (recorte de la moneda al animarla)
    for x in range(int(ccx - crad), int(ccx + crad) + 1):
        col = in_coin[:, x]
        ys = np.where(col)[0]
        if not len(ys): continue
        green = (g[:, x] > r[:, x] + 25) & (lum[:, x] > 40)
        stop = next((y for y in range(int(ccy), H) if green[y] and not coin_px[y, x]), int(ccy + crad))
        coin_mask[ys.min():stop, x] = col[ys.min():stop]
        rim_front.append([x, int(stop)])
    coin_mask &= alpha
    # Halo claro del borde (mezcla con el fondo blanco): lo claro conectado al exterior de la moneda sobra;
    # los brillos interiores, encerrados por la tinta, se quedan.
    lightc = (mn > 140) & coin_mask
    edge = coin_mask & ~(~dilate(~coin_mask, 1))
    coin_mask &= ~flood(edge & lightc, lightc)
    # Borde trasero del aro (oculto tras la moneda): se interpola desde las columnas vecinas.
    def top_body(x):
        ys = np.where(alpha[:, x] & ~coin_mask[:, x] & (g[:, x] > r[:, x] + 10))[0]
        return ys.min() if len(ys) else None
    xl, xr = int(ccx - crad) - 3, int(ccx + crad) + 3
    yl, yr = top_body(max(0, xl)), top_body(min(W - 1, xr))
    body = a.copy()
    body_alpha = alpha.copy()
    for y, x in zip(*np.where(coin_mask)):
        back = yl + (yr - yl) * (x - xl) / (xr - xl)
        if y >= back + cfg.get('abertura_dy', 4): body[y, x] = OPENING
        else: body_alpha[y, x] = False

    # 3) Cara: la geometría se midió a mano sobre la lámina (poses.json → rostro). Aquí solo se borra:
    # ojos, cejas, boca y marcas extra (guiño, hoyuelo), con margen, sin tocar el contorno ni el oro.
    R = cfg['rostro']
    inner = alpha.copy()
    for _ in range(7): inner = ~dilate(~inner, 1)
    zone = np.zeros((H, W), bool)
    for e in R['ojos']:
        zone |= ellipse_mask((H, W), e['cx'], e['cy'], e['rx'] + 5.5, e['ry'] + 5.5, e['rot'])
    for x0_, y0_, xm, ym, x1_, y1_, gr in R['cejas']:
        for t in np.linspace(0, 1, 60):  # curva cuadrática que pasa por los tres puntos
            cx_ = 2 * xm - (x0_ + x1_) / 2; cy_ = 2 * ym - (y0_ + y1_) / 2
            px = (1 - t) ** 2 * x0_ + 2 * (1 - t) * t * cx_ + t ** 2 * x1_
            py = (1 - t) ** 2 * y0_ + 2 * (1 - t) * t * cy_ + t ** 2 * y1_
            zone |= ellipse_mask((H, W), px, py, gr / 2 + 4, gr / 2 + 4)
    bo = R['boca']; mxc = (bo['i'][0] + bo['d'][0]) / 2
    my0 = min(bo['i'][1], bo['d'][1]); my1 = bo['abajo'][1]
    zone |= ellipse_mask((H, W), mxc, (my0 + my1) / 2, (bo['d'][0] - bo['i'][0]) / 2 + 6, (my1 - my0) / 2 + 6,
                         np.degrees(np.arctan2(bo['d'][1] - bo['i'][1], bo['d'][0] - bo['i'][0])))
    for cx_, cy_, rx_, ry_ in R.get('borrar', []):
        zone |= ellipse_mask((H, W), cx_, cy_, rx_, ry_)
    goldband = (r > 150) & (g > 105) & (b < 110) & (r - b > 70)
    body[zone & alpha & inner & ~goldband] = BODY

    # Escala y apoyo: la moneda mide lo mismo en todas las poses; el apoyo es el píxel más bajo.
    ys, xs = np.where(alpha)
    medidas[name] = dict(
        size=[W, H], moneda=dict(cx=round(ccx, 1), cy=round(ccy, 1), r=round(crad, 1)),
        piso=int(ys.max()), centro=round(float(ccx), 1), aro=rim_front,
        caja=[int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
        rostro=R,
        **{k: v for k, v in cfg.items() if k in ('expresion_lamina', 'mirada', 'notas')},
    )

    Image.fromarray(np.dstack([body.astype(np.uint8), (body_alpha * 255).astype(np.uint8)]), 'RGBA').save(os.path.join(WORK, f'{name}-cuerpo.png'))
    Image.fromarray(np.dstack([a.astype(np.uint8), (coin_mask * 255).astype(np.uint8)]), 'RGBA').save(os.path.join(WORK, f'{name}-moneda.png'))
    # Diagnóstico: original | recorte limpio sobre gris con las medidas
    dia = Image.new('RGB', (W * 2 + 10, H), (120, 120, 120))
    dia.paste(Image.fromarray(a.astype(np.uint8)), (0, 0))
    bodyim = Image.fromarray(np.dstack([body.astype(np.uint8), (body_alpha * 255).astype(np.uint8)]), 'RGBA')
    coinim = Image.fromarray(np.dstack([a.astype(np.uint8), (coin_mask * 255).astype(np.uint8)]), 'RGBA')
    dia.paste(bodyim, (W + 10, 0), bodyim); dia.paste(coinim, (W + 10, -6), coinim)
    d = ImageDraw.Draw(dia)
    for e in R['ojos']:
        d.ellipse([W + 10 + e['cx'] - e['rx'], e['cy'] - e['ry'], W + 10 + e['cx'] + e['rx'], e['cy'] + e['ry']], outline=(255, 0, 255))
    for c in R['cejas']: d.line([W + 10 + c[0], c[1], W + 10 + c[2], c[3], W + 10 + c[4], c[5]], fill=(255, 128, 0), width=2)
    d.line([W + 10 + bo['i'][0], bo['i'][1], W + 10 + bo['abajo'][0], bo['abajo'][1], W + 10 + bo['d'][0], bo['d'][1]], fill=(255, 255, 0), width=2)
    dia.save(os.path.join(WORK, f'{name}-diag.png'))
    print(name, 'moneda', medidas[name]['moneda'], 'piso', medidas[name]['piso'])

json.dump(medidas, open(os.path.join(WORK, 'medidas.json'), 'w', encoding='utf8'), indent=1, ensure_ascii=False)
