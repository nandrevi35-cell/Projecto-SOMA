# Paso 1: recorta a SOMA de la lámina de referencia y quita el fondo (blanco, círculo verde claro y destellos).
# Uso: python -I preparar_referencia.py   (entrada: referencia-lamina.webp, salida: ref-soma-limpio.png)
from PIL import Image
import numpy as np
from collections import deque

im = Image.open('referencia-lamina.webp').convert('RGB')
a = np.array(im.crop((20, 0, 460, 462))).astype(int)  # pose del pulgar arriba con la tableta
H, W, _ = a.shape
r, g, b = a[..., 0], a[..., 1], a[..., 2]
mx, mn = a.max(-1), a.min(-1)
light = (mn > 200) & (mx - mn < 40)
yellow = (r > 200) & (g > 170) & (b < 120)

def flood(start_mask, allowed):
    seen = np.zeros((H, W), bool); q = deque(zip(*np.where(start_mask)))
    while q:
        y, x = q.popleft()
        if seen[y, x] or not allowed[y, x]: continue
        seen[y, x] = True
        for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= yy < H and 0 <= xx < W and not seen[yy, xx]: q.append((yy, xx))
    return seen

border = np.zeros((H, W), bool); border[0, :] = border[-1, :] = border[:, 0] = border[:, -1] = True
bg = flood(border, light)
spark = np.zeros((H, W), bool); spark[60:240, 20:190] = yellow[60:240, 20:190]
fg = ~(bg | spark)

# Solo la pieza principal (descarta restos sueltos de los destellos).
lab = np.zeros((H, W), int); n = 0; sizes = {}
for y0, x0 in zip(*np.where(fg)):
    if lab[y0, x0]: continue
    n += 1; q = deque([(y0, x0)]); lab[y0, x0] = n; s = 0
    while q:
        y, x = q.popleft(); s += 1
        for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= yy < H and 0 <= xx < W and fg[yy, xx] and not lab[yy, xx]:
                lab[yy, xx] = n; q.append((yy, xx))
    sizes[n] = s
main = max(sizes, key=sizes.get)
alpha = np.where(lab == main, 255, 0).astype(np.uint8)
ys, xs = np.where(alpha > 0); pad = 6
out = Image.fromarray(np.dstack([a.astype(np.uint8), alpha]), 'RGBA')
out = out.crop((xs.min() - pad, ys.min() - pad, xs.max() + pad + 1, ys.max() + pad + 1))
out.save('ref-soma-limpio.png')
print('recorte', out.size)
