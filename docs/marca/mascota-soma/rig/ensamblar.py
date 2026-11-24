# Paso 4 del rig: arma soma-poses.js con, por pose, el cuerpo calcado (sin cara, con el degradado de la
# vasija), la moneda aparte y las medidas de la cara a escala. Uso: python -I ensamblar.py
import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, 'work')
S = 5
PAL = json.load(open(os.path.join(WORK, 'paleta.json')))
SNAP = list(PAL.values()) + ['#FF00FF']
SNAP_RGB = [tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) for h in SNAP]
BODY = {PAL['verdeOscuro'], PAL['verde'], PAL['verdeMedio']}
medidas = json.load(open(os.path.join(WORK, 'medidas.json'), encoding='utf8'))


def snap(h):
    c = tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
    k = min(range(len(SNAP_RGB)), key=lambda i: sum((c[j] - SNAP_RGB[i][j]) ** 2 for j in range(3)))
    return SNAP[k]


def paths(svg_file, drop_body):
    s = open(svg_file, encoding='utf8').read()
    out = []
    for p in re.findall(r'<path[^>]*/>', s):
        col = snap(re.search(r'fill="(#[0-9A-Fa-f]{6})"', p).group(1))
        if col == '#FF00FF' or (drop_body and col in BODY): continue
        d = re.search(r' d="([^"]*)"', p).group(1)
        t = re.search(r'transform="translate\(([-\d.]+),([-\d.]+)\)"', p)
        tx, ty = (round(float(t.group(1)), 1), round(float(t.group(2)), 1)) if t else (0, 0)
        out.append([col, tx, ty, d])
    return out


def scale(v):
    if isinstance(v, (int, float)): return round(v * S, 1)
    if isinstance(v, list): return [scale(x) for x in v]
    if isinstance(v, dict): return {k: (x if k in ('expresion', 'rot') else scale(x)) for k, x in v.items()}
    return v


data = {}
for name, m in medidas.items():
    sil = re.findall(r'<path[^>]*/>', open(os.path.join(WORK, f'{name}-silueta.svg'), encoding='utf8').read())
    # La silueta binaria trae el contorno del personaje (no del fondo): el trazo con más área útil es el primero.
    sd = re.search(r' d="([^"]*)"', sil[0]).group(1)
    st = re.search(r'transform="translate\(([-\d.]+),([-\d.]+)\)"', sil[0])
    data[name] = dict(
        w=m['size'][0] * S, h=m['size'][1] * S,
        silueta=[round(float(st.group(1)), 1) if st else 0, round(float(st.group(2)), 1) if st else 0, sd],
        cuerpo=paths(os.path.join(WORK, f'{name}-cuerpo-plano.svg'), True),
        moneda=paths(os.path.join(WORK, f'{name}-moneda-plano.svg'), False),
        caja=scale(m['caja']), piso=scale(m['piso']), centro=scale(m['centro']), monedaGeo=scale(m['moneda']),
        aro=scale(m['aro']), rostro=scale(m['rostro']),
    )
    data[name]['rostro']['expresion'] = m['rostro']['expresion']
    print(name, 'cuerpo', len(data[name]['cuerpo']), 'moneda', len(data[name]['moneda']))

js = '// Generado por ensamblar.py a partir de la lámina oficial. No editar a mano.\nwindow.SOMA_POSES_DATA = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n'
open(os.path.join(HERE, 'soma-poses.js'), 'w', encoding='utf8').write(js)
print('soma-poses.js', len(js) // 1024, 'KB')
