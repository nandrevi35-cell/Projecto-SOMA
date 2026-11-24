# Paso 4b del muñeco: arma soma-piezas.js con las piezas calcadas (guantes, teléfono, tableta, zapatillas,
# tapa y moneda), la cara medida de la pose pulgar y la escala de cada pieza (todas a la medida de la moneda
# de la pose pulgar). Uso: python -I ensamblar_piezas.py   (después de calcar.mjs)
import json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.path.join(HERE, 'work')
S = 5
PAL = json.load(open(os.path.join(WORK, 'paleta.json')))
SNAP = list(PAL.values()) + ['#FF00FF']
SNAP_RGB = [tuple(int(h[i:i + 2], 16) for i in (1, 3, 5)) for h in SNAP]
BODY = {PAL['verdeOscuro'], PAL['verde'], PAL['verdeMedio']}
medidas = json.load(open(os.path.join(WORK, 'medidas.json'), encoding='utf8'))
piezas = json.load(open(os.path.join(WORK, 'piezas.json'), encoding='utf8'))


def snap(h):
    c = tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
    k = min(range(len(SNAP_RGB)), key=lambda i: sum((c[j] - SNAP_RGB[i][j]) ** 2 for j in range(3)))
    return SNAP[k]


def paths(svg_file, drop_body=False):
    out = []
    for p in re.findall(r'<path[^>]*/>', open(svg_file, encoding='utf8').read()):
        col = snap(re.search(r'fill="(#[0-9A-Fa-f]{6})"', p).group(1))
        if col == '#FF00FF' or (drop_body and col in BODY): continue
        d = re.search(r' d="([^"]*)"', p).group(1)
        t = re.search(r'transform="translate\(([-\d.]+),([-\d.]+)\)"', p)
        out.append([col, round(float(t.group(1)), 1) if t else 0, round(float(t.group(2)), 1) if t else 0, d])
    return out


def area(d):
    n = [float(v) for v in re.findall(r'-?\d+(?:\.\d+)?', d)]
    xs, ys = n[0::2], n[1::2]
    return (max(xs) - min(xs)) * (max(ys) - min(ys))


def pulir(name, ps):
    # Limpieza del calco: fuera las motas sueltas (brillos y tinta de pocos píxeles) que ensucian los bordes, y
    # las piernas en un solo verde (el calco las dejaba "camufladas" con tres tonos).
    out = []
    for col, tx, ty, d in ps:
        a = area(d)
        if name in ('cuerpo', 'tapa') and col in (PAL['pantalla'],): continue
        if name in ('cuerpo', 'tapa', 'piernas') and col in (PAL['brillo'], PAL['brilloClaro'], PAL['tinta'], PAL['gris'], PAL['laptop'], PAL['oliva']) and a < 10000: continue
        if name == 'piernas':
            if col in (PAL['verdeOscuro'], PAL['verde'], PAL['verdeMedio']):
                if a < 4000: continue
                col = PAL['verde']
            elif col in (PAL['oro'], PAL['oroOscuro']) and a < 3000: continue
        out.append([col, tx, ty, d])
    return out


R_PULGAR = medidas['pulgar']['moneda']['r']
data = {}
for name, p in piezas.items():
    esc = R_PULGAR / medidas[p['pose']]['moneda']['r']      # todo a la escala de la pose pulgar
    ox, oy = p['origen']
    rec = dict(w=p['tam'][0] * S, h=p['tam'][1] * S, escala=round(esc, 4), origen=[ox * S, oy * S],
               paths=paths(os.path.join(WORK, f'pieza-{name}-plano.svg'), drop_body=(name in ('tapa', 'cuerpo'))))
    if name == 'moneda':   # sin el halo del borde (grises y pardos; la moneda de la lámina es solo oro y tinta)
        rec['paths'] = [q for q in rec['paths'] if q[0] not in (PAL['blanco'], PAL['sombraGuante'], PAL['brilloClaro'], PAL['gris'],
                                                               PAL['brillo'], PAL['bocaBorde'], PAL['oliva'])]
    rec['paths'] = pulir(name, rec['paths'])
    if name in ('tapa', 'cuerpo'):
        sil = re.findall(r'<path[^>]*/>', open(os.path.join(WORK, f'pieza-{name}-silueta.svg'), encoding='utf8').read())[0]
        st = re.search(r'transform="translate\(([-\d.]+),([-\d.]+)\)"', sil)
        rec['silueta'] = [round(float(st.group(1)), 1) if st else 0, round(float(st.group(2)), 1) if st else 0, re.search(r' d="([^"]*)"', sil).group(1)]
    for k, dst in (('muneca', 'ancla'), ('tobillo', 'ancla')):
        if k in p: rec[dst] = [(p[k][0] - ox) * S, (p[k][1] - oy) * S]
    if 'hacia_codo' in p: rec['dir'] = p['hacia_codo']
    data[name] = rec
    print(name, 'trazos', len(rec['paths']), 'escala', rec['escala'])

m = medidas['pulgar']
sc = lambda v: [round(x * S, 1) for x in v] if isinstance(v, list) else round(v * S, 1)
rostro = json.loads(json.dumps(m['rostro']))
def scale_all(v):
    if isinstance(v, (int, float)): return round(v * S, 1)
    if isinstance(v, list): return [scale_all(x) for x in v]
    if isinstance(v, dict): return {k: (x if k in ('expresion', 'rot') else scale_all(x)) for k, x in v.items()}
    return v
rostro = scale_all(rostro); rostro['expresion'] = 'normal'
cuerpo = dict(rostro=rostro, moneda={k: round(v * S, 1) for k, v in m['moneda'].items()}, aro=[[x * S, y * S] for x, y in m['aro']])
js = ('// Generado por ensamblar_piezas.py a partir de la lámina oficial. No editar a mano.\n'
      'window.SOMA_PIEZAS = ' + json.dumps(dict(piezas=data, cuerpo=cuerpo), ensure_ascii=False, separators=(',', ':')) + ';\n')
open(os.path.join(HERE, 'soma-piezas.js'), 'w', encoding='utf8').write(js)
print('soma-piezas.js', len(js) // 1024, 'KB')
