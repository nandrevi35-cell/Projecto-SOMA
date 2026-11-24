// SOMA v2: anima las figuras de la lámina v2 tal como están dibujadas. Cada pose es la imagen de la lámina
// con la cara en capas aparte (cejas, ojos, boca) sobre la piel rellenada; en reposo se ve exactamente el
// dibujo. Encima: parpadeo, habla con visemas, cejas, gestos, saltos entre poses, efectos (corazones, foco,
// signo de pregunta, destellos) y caras de la lámina trasplantadas a cualquier pose.
//
//   <script src="soma2-datos.js"></script>          (preparar.py)
//   <script src="../rig/soma-rig.js"></script>      (SomaMotion: el movimiento, compartido con el rig anterior)
//   <script src="soma2.js"></script>
//   const rig = SomaRig2.mount(elemento);  await rig.ready;
//   rig.render(SomaMotion.state(t, { cues: [{ t: 0, pose: 'senalar', expr: 'sorpresa' }], speech }));
//
// El origen es el punto de apoyo (centro de los pies); SOMA de pie mide 1850 unidades (como el rig anterior).
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const VIEW = [-1150, -2150, 2300, 2330];
  const f2 = (n) => Math.round(n * 100) / 100;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const el = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };

  // Caras de la lámina por nombre de expresión (cue.expr). 'propia' (o nada) = la cara dibujada en esa pose.
  const CARAS = {
    feliz: 'cara_feliz', risa: 'cara_risa', sorpresa: 'cara_sorpresa', enojo: 'cara_enojo', travieso: 'cara_travieso',
    guino: 'heroe', contento: 'senalar', pensando: 'pensar', enamorado: 'amor', idea: 'idea', celebra: 'celebrar',
  };
  const ALIAS = { normal: 'propia', atento: 'propia', estrellas: 'risa', orgullo: 'guino' };
  const POSES = ['heroe', 'celebrar', 'senalar', 'pensar', 'cool', 'amor', 'idea', 'frente', 'lado', 'espalda'];
  const INK = '#031a0e';

  // Las expresiones de SomaMotion se normalizan: la boca en reposo es la de la lámina (1), sin forzar párpados.
  if (window.SomaMotion) {
    const base = { eyes: 'abiertos', mouth: 1, smile: .6, browUp: 0, squint: 0, pupil: 1 };
    for (const k of new Set([...Object.keys(window.SomaMotion.EXPR), ...Object.keys(CARAS), ...Object.keys(ALIAS), 'propia'])) {
      window.SomaMotion.EXPR[k] = { ...base, look: k === 'pensando' ? [.5, -.6] : undefined };
    }
  }

  // data: URI → blob: URL (una sola decodificación por imagen aunque se use en varias poses).
  const blobs = new Map();
  function url(data) {
    if (blobs.has(data)) return blobs.get(data);
    const [head, b64] = data.split(','), bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const u = URL.createObjectURL(new Blob([u8], { type: head.slice(5, head.indexOf(';')) }));
    blobs.set(data, u);
    return u;
  }
  const decodes = [];
  function image(parent, data, x, y, w, h) {
    const href = url(data);
    if (!decodes.some((d) => d.href === href)) { const im = new Image(); im.src = href; decodes.push({ href, p: im.decode().catch(() => {}) }); }
    return el('image', { href, x, y, width: w, height: h, preserveAspectRatio: 'none' }, parent);
  }

  // Semejanza que lleva los ojos de la cara `src` a los ojos de la pose `dst` (px de cada figura).
  function align(src, dst) {
    const s1 = src.rasgos.ojo_i, s2 = src.rasgos.ojo_d, d1 = dst.rasgos.ojo_i, d2 = dst.rasgos.ojo_d;
    const sv = [s2.cx - s1.cx, s2.cy - s1.cy], dv = [d2.cx - d1.cx, d2.cy - d1.cy];
    const k = Math.hypot(...dv) / Math.hypot(...sv);
    const a = Math.atan2(dv[1], dv[0]) - Math.atan2(sv[1], sv[0]);
    const sm = [(s1.cx + s2.cx) / 2, (s1.cy + s2.cy) / 2], dm = [(d1.cx + d2.cx) / 2, (d1.cy + d2.cy) / 2];
    return `translate(${f2(dm[0])} ${f2(dm[1])}) rotate(${f2(a * 180 / Math.PI)}) scale(${f2(k * 1000) / 1000}) translate(${f2(-sm[0])} ${f2(-sm[1])})`;
  }
  const isLine = (m) => (m.bot - m.top) / (m.right - m.left) < .42;

  // Bocas para hablar: las que ya están dibujadas en la lámina, una por sonido (como una carta de bocas de
  // animación 2D). [figura de origen, escala extra]. Se colocan con el centro del labio de arriba en el de la
  // boca de la cara, al tamaño de esa cara (distancia entre ojos).
  const BOCAS = {
    R: ['cool', .78],            // r, l, n, d, t…: apenas abierta (la de dientes, más chica)
    I: ['cool', 1],              // i, e cerrada: dientes, estirada
    E: ['senalar', 1],           // e: abierta mediana
    A: ['cara_feliz', .95],      // a: bien abierta
    A2: ['cara_risa', .92],      // a con acento o en exclamación: muy abierta
    O: ['cara_sorpresa', 1],     // o: redonda
    U: ['cara_sorpresa', .74],   // u: redonda y chica
  };
  const VIS2BOCA = { M: 'M', F: 'M', R: 'R', C: 'R', I: 'I', E: 'E', A: 'A', O: 'O', U: 'U' };
  const eyeDist = (F) => F.rasgos.ojo_i && F.rasgos.ojo_d
    ? Math.hypot(F.rasgos.ojo_d.cx - F.rasgos.ojo_i.cx, F.rasgos.ojo_d.cy - F.rasgos.ojo_i.cy)
    : (F.rasgos.boca.right - F.rasgos.boca.left) / .87;
  function chartT(src, srcF, dst, dstF, extra) {
    const k = eyeDist(dstF) / eyeDist(srcF) * extra;
    return `translate(${f2((dst.left + dst.right) / 2)} ${f2(dst.top + (dst.bot - dst.top) * .08)}) scale(${f2(k * 1000) / 1000}) translate(${f2(-(src.left + src.right) / 2)} ${f2(-src.top)})`;
  }

  let uid = 0;
  function buildFeature(parent, rol, g, T, defs) {
    const outer = el('g', { transform: T }, parent);
    const [x0, y0, x1, y1] = g.caja;
    const f = { rol, g, outer };
    if (rol.startsWith('ojo') && !g.cerrado) {
      // Párpados: el de arriba baja y el de abajo sube hasta encontrarse al 62 % del alto del ojo; lo que
      // tapan deja ver la piel rellenada de debajo. Donde se juntan queda la línea del ojo cerrado.
      const id = 'pp' + (++uid), cp = el('clipPath', { id, clipPathUnits: 'userSpaceOnUse' }, defs);
      f.clip = el('path', { d: `M${x0 - 4} ${y0 - 4}H${x1 + 4}V${y1 + 4}H${x0 - 4}Z` }, cp);
      const wrap = el('g', { 'clip-path': `url(#${id})` }, outer);
      f.anim = el('g', {}, wrap);
      f.lid = el('path', { fill: 'none', stroke: INK, 'stroke-linecap': 'round', opacity: 0 }, outer);
    } else f.anim = el('g', {}, outer);
    image(f.anim, g.img, x0, y0, x1 - x0, y1 - y0);
    return f;
  }

  function buildFaceSet(parent, src, T, D, defs) {
    const set = { g: el('g', { style: 'display:none' }, parent), feats: [] };
    for (const rol of ['ceja_i', 'ceja_d', 'ojo_i', 'ojo_d', 'boca']) if (src.rasgos[rol]) set.feats.push(buildFeature(set.g, rol, src.rasgos[rol], T, defs));
    const m = src.rasgos.boca;
    if (m) {
      const wrap = el('g', { transform: T }, set.g);
      // m, b, p y entre palabras: labios juntos sonriendo, un trazo de tinta afilado en las puntas (como la boca
      // cerrada de "amor"), nítido a cualquier tamaño.
      const w = m.right - m.left, cx = (m.left + m.right) / 2, y = m.top + (m.bot - m.top) * .3;
      const half = w * .4, d = w * .1, th = w * .13;
      const line = el('path', { fill: INK, d: `M${f2(cx - half)} ${f2(y)} Q${f2(cx)} ${f2(y + 2 * d + th)} ${f2(cx + half)} ${f2(y)} Q${f2(cx)} ${f2(y + 2 * d - th * .7)} ${f2(cx - half)} ${f2(y)}Z` }, wrap);
      line.style.display = 'none';
      set.chart = { M: { outer: line, vector: true } };
      for (const [k, [fig, extra]] of Object.entries(BOCAS)) {
        const F = D[fig], b = F.rasgos.boca;
        const f = buildFeature(wrap, 'boca', b, chartT(b, F, m, src, extra), defs);
        f.outer.style.display = 'none';
        set.chart[k] = f;
      }
    }
    return set;
  }

  function buildPose(svg, defs, name, P, D) {
    const outer = el('g', { 'data-pose': name, style: 'display:none' }, svg.querySelector('.place'));
    const g = el('g', { transform: `scale(${P.u}) translate(${f2(-P.centro)} ${f2(-P.piso)})` }, outer);
    image(g, P.cuerpo, 0, 0, P.w, P.h);
    const efectos = {};
    for (const [n, e] of Object.entries(P.efectos)) {
      const eg = el('g', {}, g);
      image(eg, e.img, e.x, e.y, e.w, e.h);
      efectos[n] = { g: eg, cx: e.x + e.w / 2, cy: e.y + e.h / 2, e };
    }
    const faces = {};
    if (P.rasgos.boca) faces.propia = buildFaceSet(g, P, null, D, defs);
    if (P.rasgos.ojo_i && P.rasgos.ojo_d) {
      for (const [expr, srcName] of Object.entries(CARAS)) {
        if (srcName === name || !D[srcName]) continue;
        faces[expr] = buildFaceSet(g, D[srcName], align(D[srcName], P), D, defs);
      }
    }
    return { name, P, outer, efectos, faces, shown: null };
  }

  // ── Dibujo por cuadro ──────────────────────────────────────────────────────────────────────
  function drawFeature(f, face, opts = {}) {
    const g = f.g, w = g.right - g.left, h = g.bot - g.top;
    const lk = face.look || [0, 0];
    const dx = lk[0] * w * .06, dy = lk[1] * h * .05;   // la cara entera mira un poquito hacia donde mira
    if (f.rol.startsWith('ojo')) {
      const b = g.cerrado ? 0 : clamp(face.blink || 0);
      f.anim.setAttribute('transform', `translate(${f2(dx)} ${f2(dy)})`);
      if (f.clip) {
        // Borde de cada párpado: un arco (convexo hacia arriba mientras baja, apenas caído al cerrarse).
        const meet = g.top + h * .62, yt = lerp(g.top - 4, meet, b) + dy, yb = lerp(g.bot + 4, meet + h * .02, b) + dy;
        const cx = (g.left + g.right) / 2 + dx, xa = g.left - 5 + dx, xb = g.right + 5 + dx;
        const e = h * (1.1 * b * (1 - b)) - h * .07 * b * b, e2 = h * .7 * b * (1 - b);          // cuánto bajan las puntas respecto del centro
        const arc = (y, k) => `${f2(xa)} ${f2(y + k)} Q${f2(cx)} ${f2(y - k)} ${f2(xb)} ${f2(y + k)}`;
        f.clip.setAttribute('d', `M${arc(yt, e)} L${f2(xb)} ${f2(yb - e2)} Q${f2(cx)} ${f2(yb + e2)} ${f2(xa)} ${f2(yb - e2)}Z`);
        // Línea del párpado sobre el corte, del ancho del ojo a esa altura.
        const cy = (g.top + g.bot) / 2 + dy, half = w / 2 * Math.sqrt(Math.max(0, 1 - ((yt - cy) / (h / 2 + 2)) ** 2)) * .96;
        const k = e * (half / (xb - cx)) ** 2;                         // el mismo arco del corte, en ese tramo
        f.lid.setAttribute('d', `M${f2(cx - half)} ${f2(yt + k)} Q${f2(cx)} ${f2(yt - k)} ${f2(cx + half)} ${f2(yt + k)}`);
        f.lid.setAttribute('stroke-width', f2(w * (.07 + .05 * b)));
        f.lid.setAttribute('opacity', f2(clamp(b / .12)));
      }
    } else if (f.rol.startsWith('ceja')) {
      const up = (face.browUp || 0) * h * .9 - (face.blink || 0) * h * .25;
      f.anim.setAttribute('transform', `translate(${f2(dx)} ${f2(dy - up)})`);
    } else {
      const m = opts.mouth ?? 1, mw = opts.mouthW ?? 1, cx = (g.left + g.right) / 2;
      const sy = clamp(m, .12, 1.15), sx = clamp(mw, .55, 1.25);
      f.anim.setAttribute('transform', `translate(${f2(dx + cx * (1 - sx))} ${f2(dy + g.top * (1 - sy))}) scale(${f2(sx * 1000) / 1000} ${f2(sy * 1000) / 1000})`);
    }
  }

  function drawFaceSet(set, face) {
    // Hablando: la boca de la carta que corresponde al sonido; callada: la boca dibujada de la cara.
    const talking = set.chart && (face.talk ?? 0) > .5;
    let key = null;
    if (talking) {
      // Con palabras (speech) viene el sonido; solo con el volumen, la apertura elige la boca.
      const m = face.mouth ?? 1;
      key = face.vis ? VIS2BOCA[face.vis] || 'M' : m < .3 ? 'M' : m < .55 ? 'R' : m < .8 ? 'E' : 'A';
      if (key === 'A' && (face.stress || face.excl)) key = 'A2';
      if ((face.vol ?? 1) < .07) key = 'M';                       // la voz calla (pausa, p, t, c): labios juntos
    }
    for (const f of set.feats) {
      if (f.rol === 'boca') { f.outer.style.display = talking ? 'none' : ''; drawFeature(f, face, { mouth: 1, mouthW: 1 }); }
      else drawFeature(f, face);
    }
    if (set.chart) for (const [k, f] of Object.entries(set.chart)) {
      if (k !== key) { if (f.outer.style.display !== 'none') f.outer.style.display = 'none'; continue; }
      f.outer.style.display = '';
      if (!f.vector) drawFeature(f, face, { mouth: 1, mouthW: 1 });
    }
  }

  function drawEffects(p, t) {
    for (const [n, e] of Object.entries(p.efectos)) {
      let tr = '', op = 1;
      const ph = (n.length * 1.7) % 6.28;
      if (n === 'pregunta') tr = `translate(0 ${f2(-3 * Math.sin(t * 2.4))}) rotate(${f2(7 * Math.sin(t * 1.7 + 1))} ${e.cx} ${e.cy + e.e.h / 2})`;
      else if (n.startsWith('corazon')) {
        const beat = Math.pow(Math.max(0, Math.sin(t * 5.2 + ph)), 6);
        const k = 1 + .14 * beat;
        tr = `translate(${f2(1.5 * Math.sin(t * 1.3 + ph))} ${f2(-4 * Math.sin(t * 1.1 + ph) - 2)}) translate(${e.cx} ${e.cy}) scale(${f2(k * 1000) / 1000}) translate(${-e.cx} ${-e.cy})`;
      } else if (n === 'foco') {
        const k = 1 + .05 * Math.sin(t * 3.1) + .04 * Math.max(0, Math.sin(t * 11.3)) * (Math.sin(t * .9) > .6 ? 1 : 0);
        tr = `rotate(${f2(4 * Math.sin(t * 1.6))} ${e.cx} ${e.e.y + e.e.h}) translate(${e.cx} ${e.cy}) scale(${f2(k * 1000) / 1000}) translate(${-e.cx} ${-e.cy})`;
      } else {
        // destellos y chispas: titilan
        const k = 1 + .16 * Math.sin(t * 4.3 + ph);
        op = .72 + .28 * Math.sin(t * 4.3 + ph);
        tr = `translate(${e.cx} ${e.cy}) scale(${f2(k * 1000) / 1000}) translate(${-e.cx} ${-e.cy})`;
      }
      e.g.setAttribute('transform', tr); e.g.setAttribute('opacity', f2(op));
    }
  }

  // Movimiento propio de cada pose (además de respirar y balancearse): celebrar rebota, amor se mece, etc.
  function idle(name, t) {
    if (name === 'celebrar') { const h = Math.abs(Math.sin(Math.PI * t * 1.5)); return `translate(0 ${f2(-80 * h)}) rotate(${f2(3 * Math.sin(t * 4.7))})`; }
    if (name === 'amor') return `rotate(${f2(2.4 * Math.sin(t * 1.5))})`;
    if (name === 'pensar') return `rotate(${f2(-1.2 + 1.6 * Math.sin(t * .9))})`;
    if (name === 'idea') return `translate(0 ${f2(-14 * Math.abs(Math.sin(t * 2.3)))})`;
    if (name === 'cool') return `rotate(${f2(1.6 * Math.sin(t * 1.2))})`;
    return '';
  }

  function faceKey(p, face) {
    let k = (face && face.expr) || 'propia';
    k = ALIAS[k] || k;
    if (CARAS[k] === p.name) k = 'propia';
    return p.faces[k] ? k : 'propia';
  }

  window.SomaRig2 = {
    CARAS, POSES,
    mount(container, data = window.SOMA2_DATOS) {
      const svg = el('svg', { viewBox: VIEW.join(' '), xmlns: NS, overflow: 'visible' });
      svg.style.width = '100%'; svg.style.height = '100%'; svg.style.overflow = 'visible';
      const defs = el('defs', {}, svg);
      const shadow = el('ellipse', { cx: 0, cy: 4, rx: 560, ry: 64, fill: 'rgba(14,38,22,.16)' }, svg);
      el('g', { class: 'place' }, svg);
      container.appendChild(svg);
      const poses = {};
      for (const name of POSES) if (data[name]) poses[name] = buildPose(svg, defs, name, data[name], data);
      let shown = [];
      return {
        svg, poses,
        ready: Promise.all(decodes.map((d) => d.p)),
        render(s) {
          svg.querySelector('.place').setAttribute('transform',
            `translate(${f2(s.x || 0)} ${f2(s.y || 0)}) rotate(${f2(s.rot || 0)}) scale(${(s.sx || 1).toFixed(4)} ${(s.sy || 1).toFixed(4)})`);
          const sh = s.sinSombra ? 0 : s.shadow ?? 1;
          shadow.setAttribute('rx', f2(560 * sh)); shadow.setAttribute('ry', f2(64 * sh)); shadow.setAttribute('opacity', f2(clamp(sh)));
          const vis = [[s.a, 1 - (s.b ? s.mix : 0), s.face], [s.b, s.b ? s.mix : 0, s.faceB || s.face]];
          for (const n of shown) if (n !== s.a && n !== s.b && poses[n]) poses[n].outer.style.display = 'none';
          shown = [];
          for (const [n, op, face] of vis) {
            const p = poses[n];
            if (!p) continue;
            if (op <= .001) { p.outer.style.display = 'none'; continue; }
            p.outer.style.display = ''; p.outer.setAttribute('opacity', op.toFixed(3)); shown.push(n);
            p.outer.setAttribute('transform', s.t != null ? idle(n, s.t) : '');
            const key = faceKey(p, face);
            if (p.shown !== key) {
              for (const k in p.faces) p.faces[k].g.style.display = k === key ? '' : 'none';
              p.shown = key;
            }
            if (p.faces[key]) drawFaceSet(p.faces[key], face || {});
            if (s.t != null) drawEffects(p, s.t); else for (const e of Object.values(p.efectos)) { e.g.removeAttribute('transform'); e.g.removeAttribute('opacity'); }
          }
        },
      };
    },
  };
})();
