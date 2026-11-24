// SOMA animada: el cuerpo de cada pose sale calcado de la lámina oficial (soma-poses.js) y la cara se dibuja
// en vector encima, en el mismo lugar y estilo, para que pueda parpadear, mirar, hablar y cambiar de gesto.
//
//   const rig = SomaRig.mount(elemento);            // crea el SVG
//   rig.render(SomaMotion.state(t, guion));         // un cuadro (sin estado: solo depende de t)
//
// Coordenadas del rig: el origen (0, 0) es el punto de apoyo (centro de los pies en el piso); la moneda mide
// lo mismo en todas las poses, así que cambiar de pose no cambia el tamaño de SOMA.
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const INK = '#082016', WHITE = '#FAFBFA', SHADE = '#CFD8D2', PUPIL = '#0A2219';
  const MOUTH = '#4C1A0E', TONGUE = '#DC583D', TONGUE_L = '#EE7C61', STAR = '#F6C843';
  const COIN_R = 170;              // radio de la moneda (unidades del rig) en todas las poses
  const VIEW = [-1150, -2150, 2300, 2330];
  let uid = 0;

  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const f1 = (n) => Math.round(n * 10) / 10;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  // Cara en vector (ojos con párpados, cejas, boca con dientes y lengua) sobre un grupo g, con la geometría R
  // medida en la lámina. La usan las poses calcadas y el muñeco por piezas (soma-muneco.js).
  function buildFace(g, defs, id, R, fillBody) {
    const ow = R.contorno;
    const face = el('g', { class: 'face' }, g);
    const eyes = R.ojos.map((e, i) => {
      const cid = `${id}e${i}`;
      const cp = el('clipPath', { id: cid }, defs);
      el('ellipse', { cx: e.cx, cy: e.cy, rx: e.rx - ow * .35, ry: e.ry - ow * .35, transform: `rotate(${e.rot} ${e.cx} ${e.cy})` }, cp);
      const open = el('g', {}, face);
      const sclera = el('ellipse', { cx: e.cx, cy: e.cy, rx: e.rx, ry: e.ry, fill: WHITE, transform: `rotate(${e.rot} ${e.cx} ${e.cy})` }, open);
      const inner = el('g', { 'clip-path': `url(#${cid})` }, open);
      const shade = el('ellipse', { fill: SHADE, opacity: .55 }, inner);
      const pupil = el('ellipse', { fill: PUPIL }, inner);
      const hl1 = el('ellipse', { fill: '#FFFFFF' }, inner);
      const hl2 = el('ellipse', { fill: '#FFFFFF', opacity: .9 }, inner);
      const low = el('path', { fill: fillBody }, inner);
      const lid = el('path', { fill: fillBody }, inner);
      const lidLine = el('path', { fill: 'none', stroke: INK, 'stroke-width': ow * 1.1, 'stroke-linecap': 'round' }, inner);
      const lowLine = el('path', { fill: 'none', stroke: INK, 'stroke-width': ow * .8, 'stroke-linecap': 'round' }, inner);
      el('ellipse', { cx: e.cx, cy: e.cy, rx: e.rx, ry: e.ry, fill: 'none', stroke: INK, 'stroke-width': ow, transform: `rotate(${e.rot} ${e.cx} ${e.cy})` }, open);
      const closed = el('path', { fill: 'none', stroke: INK, 'stroke-width': ow * 1.35, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, face);
      const star = el('path', { fill: STAR, stroke: INK, 'stroke-width': ow * .8, 'stroke-linejoin': 'round' }, face);
      const starHl = el('path', { fill: '#FFF4C2' }, face);
      return { e, open, sclera, shade, pupil, hl1, hl2, low, lid, lidLine, lowLine, closed, star, starHl };
    });
    const brows = R.cejas.map(() => el('path', { fill: INK }, face));
    const mcid = id + 'm';
    const mclip = el('clipPath', { id: mcid }, defs);
    const mclipPath = el('path', {}, mclip);
    const mouthG = el('g', {}, face);
    const mouthFill = el('path', { fill: MOUTH }, mouthG);
    const mouthIn = el('g', { 'clip-path': `url(#${mcid})` }, mouthG);
    const teeth = el('path', { fill: 'none', stroke: WHITE, 'stroke-linecap': 'butt' }, mouthIn);
    const tongue = el('ellipse', { fill: TONGUE }, mouthIn);
    const tongueHl = el('ellipse', { fill: TONGUE_L, opacity: .8 }, mouthIn);
    const mouthLine = el('path', { fill: 'none', stroke: INK, 'stroke-width': ow * .95, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, mouthG);
    const smileLine = el('path', { fill: 'none', stroke: INK, 'stroke-width': ow * 1.1, 'stroke-linecap': 'round' }, face);
    return { eyes, brows, mouth: { mclipPath, mouthG, mouthFill, teeth, tongue, tongueHl, mouthLine, smileLine } };
  }

  // ── Construcción de una pose ────────────────────────────────────────────────────────────────
  function buildPose(svg, defs, name, P) {
    const id = 'sp' + (++uid);
    const k = COIN_R / P.monedaGeo.r;
    const outer = el('g', { 'data-pose': name, style: 'display:none' }, svg.querySelector('.place'));
    const g = el('g', { transform: `scale(${f1(k * 1000) / 1000}) translate(${-P.centro} ${-P.piso})` }, outer);

    // Degradado de la vasija en coordenadas de la pose: así los párpados (que tapan el ojo) usan el mismo color.
    const [x0, y0, x1, y1] = P.caja;
    const grad = el('radialGradient', { id: id + 'g', gradientUnits: 'userSpaceOnUse', cx: .38, cy: .26, r: .78,
      gradientTransform: `translate(${x0} ${y0}) scale(${x1 - x0} ${y1 - y0})` }, defs);
    [['0', '#2A7A49'], ['.38', '#1D6B40'], ['.68', '#145632'], ['1', '#0B3B22']].forEach(([o, c]) => el('stop', { offset: o, 'stop-color': c }, grad));
    const fillBody = `url(#${id}g)`;

    const body = el('g', {}, g);
    const [stx, sty, sd] = P.silueta;
    el('path', { d: sd, transform: `translate(${stx} ${sty})`, fill: fillBody }, body);
    for (const [c, tx, ty, d] of P.cuerpo) el('path', { d, fill: c, transform: tx || ty ? `translate(${tx} ${ty})` : null }, body);
    for (const n of body.querySelectorAll('[transform="null"]')) n.removeAttribute('transform');

    // Moneda: recortada por el borde delantero del aro, para que al bajar "entre" en la ranura.
    const aro = P.aro, mg = P.monedaGeo;
    const pts = [[aro[0][0] - 80, -4000], ...aro.map(([x, y]) => [x - 2.5, y]), [aro[aro.length - 1][0] + 80, aro[aro.length - 1][1]], [aro[aro.length - 1][0] + 80, -4000]];
    pts.splice(1, 0, [aro[0][0] - 80, aro[0][1]]);
    const cclip = el('clipPath', { id: id + 'c' }, defs);
    el('polygon', { points: pts.map((p) => p.join(',')).join(' ') }, cclip);
    const coinWrap = el('g', { 'clip-path': `url(#${id}c)` }, g);
    const coin = el('g', {}, coinWrap);
    for (const [c, tx, ty, d] of P.moneda) {
      const p = el('path', { d, fill: c }, coin);
      if (tx || ty) p.setAttribute('transform', `translate(${tx} ${ty})`);
    }

    const face = buildFace(g, defs, id, P.rostro, fillBody);
    return { name, P, outer, coin, ...face };
  }

  // ── Dibujo de la cara ───────────────────────────────────────────────────────────────────────
  const rot = (e, x, y) => {  // punto local del ojo (x, y) → coordenadas de la pose
    const a = e.rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return [f1(e.cx + x * c - y * s), f1(e.cy + x * s + y * c)];
  };
  const P2 = (p) => p.join(' ');

  function drawEye(E, f, side) {
    const { e } = E, ow = 0;
    const mode = (f.wink && f.wink === side) ? 'feliz' : f.eyes;
    const closedAmt = clamp(f.blink);
    const show = (n, on) => { n.style.display = on ? '' : 'none'; };
    if (mode === 'estrellas') {
      show(E.open, false); show(E.closed, false); show(E.star, true); show(E.starHl, true);
      const R = Math.max(e.rx, e.ry) * 1.12 * (1 - .25 * closedAmt), r = R * .46, pts = [], hl = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R;
        pts.push([f1(e.cx + rr * Math.cos(a)), f1(e.cy + rr * Math.sin(a) * (1 - .3 * closedAmt))]);
        hl.push([f1(e.cx - R * .12 + rr * .35 * Math.cos(a)), f1(e.cy - R * .16 + rr * .35 * Math.sin(a))]);
      }
      E.star.setAttribute('d', 'M' + pts.map(P2).join(' L') + ' Z');
      E.starHl.setAttribute('d', 'M' + hl.map(P2).join(' L') + ' Z');
      return;
    }
    show(E.star, false); show(E.starHl, false);
    if (mode === 'feliz' || closedAmt > .9) {
      // Ojo cerrado: arco "feliz" (∩) o línea de parpadeo (‿).
      show(E.open, false); show(E.closed, true);
      const a = rot(e, -e.rx * .92, e.ry * .12), b = rot(e, e.rx * .92, e.ry * .12);
      const c = mode === 'feliz' ? rot(e, 0, -e.ry * .78) : rot(e, 0, e.ry * .5);
      E.closed.setAttribute('d', `M${P2(a)} Q${P2(c)} ${P2(b)}`);
      return;
    }
    show(E.open, true); show(E.closed, false);
    const [pdx, pdy, prx, pry] = e.pupila, [hdx, hdy, hr] = e.brillo;
    const ps = f.pupil || 1;
    const mx = Math.max(4, e.rx - prx * ps) * .95, my = Math.max(4, e.ry - pry * ps) * .8;
    const lx = clamp(f.look[0], -1, 1), ly = clamp(f.look[1], -1, 1);
    const px = clamp(pdx + lx * mx, -mx, mx), py = clamp(pdy + ly * my, -my, my);
    const [pcx, pcy] = rot(e, px, py);
    const tr = `rotate(${e.rot} ${pcx} ${pcy})`;
    E.pupil.setAttribute('cx', pcx); E.pupil.setAttribute('cy', pcy); E.pupil.setAttribute('rx', f1(prx * ps)); E.pupil.setAttribute('ry', f1(pry * ps)); E.pupil.setAttribute('transform', tr);
    const [h1x, h1y] = rot(e, px + hdx * ps, py + hdy * ps);
    E.hl1.setAttribute('cx', h1x); E.hl1.setAttribute('cy', h1y); E.hl1.setAttribute('rx', f1(hr * ps)); E.hl1.setAttribute('ry', f1(hr * 1.25 * ps));
    const [h2x, h2y] = rot(e, px - hdx * .55 * ps + prx * .18, py + pry * .48 * ps);
    E.hl2.setAttribute('cx', h2x); E.hl2.setAttribute('cy', h2y); E.hl2.setAttribute('rx', f1(hr * .42 * ps)); E.hl2.setAttribute('ry', f1(hr * .42 * ps));
    const [sx, sy] = rot(e, 0, -e.ry * 1.02);
    E.shade.setAttribute('cx', sx); E.shade.setAttribute('cy', sy); E.shade.setAttribute('rx', f1(e.rx * 1.05)); E.shade.setAttribute('ry', f1(e.ry * .42)); E.shade.setAttribute('transform', `rotate(${e.rot} ${sx} ${sy})`);
    // Párpado superior (parpadeo) y párpado inferior (ojos sonrientes).
    // El borde del párpado es una curva que baja al centro: abierto queda por encima del ojo, cerrado a 1/4.
    const sag = e.ry * .32 * (1 - closedAmt * .4), W = e.rx * 1.4;
    const lidY = lerp(-e.ry * 1.06, e.ry * .22, closedAmt) - sag;
    const L = (pts) => pts.map((p) => P2(rot(e, p[0], p[1])));
    const lp = L([[-W, -e.ry * 1.6], [W, -e.ry * 1.6], [W, lidY], [0, lidY + sag], [-W, lidY]]);
    E.lid.setAttribute('d', `M${lp[0]} L${lp[1]} L${lp[2]} Q${lp[3]} ${lp[4]} Z`);
    const ll = L([[-W, lidY], [0, lidY + sag], [W, lidY]]);
    E.lidLine.setAttribute('d', `M${ll[0]} Q${ll[1]} ${ll[2]}`);
    E.lidLine.style.display = closedAmt > .06 ? '' : 'none';
    const sq = clamp(f.squint || 0), lowY = lerp(e.ry * 1.15, e.ry * .1, sq), rise = e.ry * .38 * sq;
    const lo = L([[-W, e.ry * 1.6], [W, e.ry * 1.6], [W, lowY], [0, lowY - rise], [-W, lowY]]);
    E.low.setAttribute('d', `M${lo[0]} L${lo[1]} L${lo[2]} Q${lo[3]} ${lo[4]} Z`);
    const lw = L([[-W, lowY], [0, lowY - rise], [W, lowY]]);
    E.lowLine.setAttribute('d', `M${lw[0]} Q${lw[1]} ${lw[2]}`);
    E.lowLine.style.display = sq > .08 ? '' : 'none';
  }

  function drawBrow(path, c, f, side, ry) {
    // c = [x0, y0, xm, ym, x1, y1, grosor]; la punta interior es la más cercana al centro de la cara.
    let [x0, y0, xm, ym, x1, y1, gr] = c;
    const up = (f.browUp || 0) + (side === 0 ? f.browL || 0 : f.browR || 0);
    const dy = -up * ry * .42, tilt = (f.browTilt || 0) * ry * .3;
    const inner = side === 0 ? 1 : 0;
    y0 += dy + (inner === 0 ? -tilt : tilt * .5); y1 += dy + (inner === 1 ? -tilt : tilt * .5); ym += dy - Math.abs(up) * ry * .05;
    const cx = 2 * xm - (x0 + x1) / 2, cy = 2 * ym - (y0 + y1) / 2;
    const top = [], bot = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16, u = 1 - t;
      const px = u * u * x0 + 2 * u * t * cx + t * t * x1, py = u * u * y0 + 2 * u * t * cy + t * t * y1;
      let dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx), dyy = 2 * u * (cy - y0) + 2 * t * (y1 - cy);
      const L = Math.hypot(dx, dyy) || 1; dx /= L; dyy /= L;
      const th = gr * (.28 + .72 * Math.pow(Math.sin(Math.PI * t), .6)) / 2;
      top.push([f1(px + dyy * th), f1(py - dx * th)]); bot.push([f1(px - dyy * th), f1(py + dx * th)]);
    }
    path.setAttribute('d', 'M' + top.map(P2).join(' L') + ' L' + bot.reverse().map(P2).join(' L') + ' Z');
  }

  function drawMouth(M, R, f) {
    const { i, d, abajo } = R.boca, ow = R.contorno;
    let ux = d[0] - i[0], uy = d[1] - i[1];
    const w0 = Math.hypot(ux, uy); ux /= w0; uy /= w0;
    const nx = -uy, ny = ux;                                  // normal hacia abajo
    const T = [(i[0] + d[0]) / 2, (i[1] + d[1]) / 2];
    const h0 = (abajo[0] - T[0]) * nx + (abajo[1] - T[1]) * ny;
    const along = (abajo[0] - T[0]) * ux + (abajo[1] - T[1]) * uy;
    const o = Math.max(0, f.mouth), w = w0 * (f.mouthW || 1) * (1 - .06 * Math.max(0, o - 1)), h = h0 * o;
    const pt = (a, b) => [f1(T[0] + ux * a + nx * b), f1(T[1] + uy * a + ny * b)];
    const lift = -(f.smile || 0) * h0 * .12;                 // comisuras hacia arriba
    const I = pt(-w / 2, lift), D = pt(w / 2, lift);
    if (o < .1) {
      M.mouthG.style.display = 'none'; M.smileLine.style.display = '';
      const sm = (f.smile == null ? .6 : f.smile);
      M.smileLine.setAttribute('d', `M${P2(I)} Q${P2(pt(along * .3, h0 * (.05 + .3 * sm) - lift))} ${P2(D)}`);
      return;
    }
    M.mouthG.style.display = ''; M.smileLine.style.display = 'none';
    const B = pt(along * Math.min(1, o), h + lift * .3);
    const topC = pt(0, Math.min(h0 * .1, h * .3));
    const c1 = pt(w / 2 - w * .02, lift + h * .85), c2 = pt(along * Math.min(1, o) + w * .3, h + lift * .3);
    const c3 = pt(along * Math.min(1, o) - w * .3, h + lift * .3), c4 = pt(-w / 2 + w * .02, lift + h * .85);
    const shape = `M${P2(I)} Q${P2(topC)} ${P2(D)} C${P2(c1)} ${P2(c2)} ${P2(B)} C${P2(c3)} ${P2(c4)} ${P2(I)} Z`;
    M.mouthFill.setAttribute('d', shape); M.mclipPath.setAttribute('d', shape); M.mouthLine.setAttribute('d', shape);
    const tt = Math.min(h0 * .27, h * .42);
    M.teeth.setAttribute('d', `M${P2(I)} Q${P2(topC)} ${P2(D)}`); M.teeth.setAttribute('stroke-width', f1(tt * 2));
    const ang = Math.atan2(uy, ux) * 180 / Math.PI;
    const tc = pt(along * Math.min(1, o) * .9, h * .86 + lift * .3);
    M.tongue.setAttribute('cx', tc[0]); M.tongue.setAttribute('cy', tc[1]); M.tongue.setAttribute('rx', f1(w * .33)); M.tongue.setAttribute('ry', f1(Math.max(4, h * .34)));
    M.tongue.setAttribute('transform', `rotate(${f1(ang)} ${tc[0]} ${tc[1]})`);
    const th = pt(along * Math.min(1, o) * .9 - w * .06, h * .76 + lift * .3);
    M.tongueHl.setAttribute('cx', th[0]); M.tongueHl.setAttribute('cy', th[1]); M.tongueHl.setAttribute('rx', f1(w * .15)); M.tongueHl.setAttribute('ry', f1(Math.max(2, h * .12)));
    M.tongueHl.setAttribute('transform', `rotate(${f1(ang)} ${th[0]} ${th[1]})`);
    M.mouthLine.setAttribute('stroke-width', ow * .95);
  }

  function drawFace(pose, f, R = pose.P.rostro) {
    pose.eyes.forEach((E, k) => drawEye(E, f, k === 0 ? 'izq' : 'der'));
    pose.brows.forEach((p, k) => drawBrow(p, R.cejas[k], f, k, R.ojos[k].ry));
    drawMouth(pose.mouth, R, f);
  }

  // ── Montaje ─────────────────────────────────────────────────────────────────────────────────
  window.SomaRig = {
    COIN_R,
    cara: { construir: buildFace, dibujar: drawFace },
    mount(container, data = window.SOMA_POSES_DATA) {
      const svg = el('svg', { viewBox: VIEW.join(' '), xmlns: NS, overflow: 'visible' });
      svg.style.width = '100%'; svg.style.height = '100%'; svg.style.overflow = 'visible';
      const defs = el('defs', {}, svg);
      const shadow = el('ellipse', { cx: 0, cy: 6, rx: 560, ry: 70, fill: 'rgba(14,38,22,.18)' }, svg);
      el('g', { class: 'place' }, svg);
      container.appendChild(svg);
      const poses = {};
      for (const name in data) poses[name] = buildPose(svg, defs, name, data[name]);
      let shown = [];
      return {
        svg, poses,
        render(s) {
          // s = { a, b, mix, x, y, sx, sy, rot, face, faceB, coinDy, coinRot, shadow }
          svg.querySelector('.place').setAttribute('transform',
            `translate(${f1(s.x || 0)} ${f1(s.y || 0)}) rotate(${f1((s.rot || 0) * 100) / 100}) scale(${(s.sx || 1).toFixed(4)} ${(s.sy || 1).toFixed(4)})`);
          shadow.setAttribute('rx', f1(560 * (s.shadow ?? 1))); shadow.setAttribute('ry', f1(70 * (s.shadow ?? 1)));
          shadow.setAttribute('opacity', clamp(s.shadow ?? 1));
          const vis = [[s.a, 1 - (s.b ? s.mix : 0), s.face], [s.b, s.b ? s.mix : 0, s.faceB || s.face]];
          for (const n of shown) if (n !== s.a && n !== s.b) poses[n].outer.style.display = 'none';
          shown = [];
          for (const [n, op, face] of vis) {
            if (!n || op <= 0.001) { if (n && poses[n]) poses[n].outer.style.display = 'none'; continue; }
            const p = poses[n];
            p.outer.style.display = ''; p.outer.setAttribute('opacity', op.toFixed(3)); shown.push(n);
            drawFace(p, face);
            const mg = p.P.monedaGeo;
            p.coin.setAttribute('transform', `translate(0 ${f1(s.coinDy || 0)}) rotate(${f1(s.coinRot || 0)} ${mg.cx} ${mg.cy + mg.r})`);
          }
        },
      };
    },
  };

  // ── Animación natural (sin estado: todo sale de t y del guion) ─────────────────────────────
  // guion = { cues: [{ t, pose, expr?, look?, x?, y?, s? }], talk?: (t) => 0..1 }
  const EXPR = {
    normal:   { eyes: 'abiertos', mouth: 1, smile: .6, browUp: 0, squint: 0, pupil: 1 },
    feliz:    { eyes: 'feliz', mouth: .78, smile: .9, browUp: .45, squint: 0, pupil: 1 },
    guino:    { eyes: 'abiertos', wink: 'der', mouth: .85, smile: .8, browUp: .2, browR: -.15, squint: .25, pupil: 1 },
    sorpresa: { eyes: 'abiertos', mouth: .8, mouthW: .62, smile: 0, browUp: 1, squint: 0, pupil: .78 },
    pensando: { eyes: 'abiertos', mouth: 0, smile: .25, browUp: .1, browR: .75, browL: -.2, squint: .15, pupil: .95, look: [.65, -.75] },
    orgullo:  { eyes: 'abiertos', mouth: .9, smile: .85, browUp: .25, squint: .45, pupil: 1 },
    estrellas:{ eyes: 'estrellas', mouth: 1.1, smile: 1, browUp: .6, squint: 0, pupil: 1 },
    atento:   { eyes: 'abiertos', mouth: .35, smile: .5, browUp: .35, squint: 0, pupil: .92 },
  };
  const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
  const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);

  function blinkAt(t) {
    // Parpadeos con ritmo humano: cada 2.4–5.6 s, a veces dobles. Cierra en 60 ms, abre en 90 ms.
    let v = 0;
    for (let n = Math.floor(t / 4) - 1; n <= Math.floor(t / 4) + 1; n++) {
      const t0 = n * 4 + hash(n) * 3.2, dbl = hash(n + .5) > .78;
      for (const tb of dbl ? [t0, t0 + .26] : [t0]) {
        const u = t - tb;
        if (u >= 0 && u < .06) v = Math.max(v, u / .06);
        else if (u >= .06 && u < .1) v = 1;
        else if (u >= .1 && u < .19) v = Math.max(v, 1 - (u - .1) / .09);
      }
    }
    return v;
  }
  function saccade(t) {
    // Mirada que se mueve sola (pequeños saltos, como una persona que escucha).
    const n = Math.floor(t / 2.1), u = t - n * 2.1, start = hash(n * 3.3) * .9;
    const tgt = (k) => [(hash(k * 7.1) - .5) * .5, (hash(k * 9.7) - .5) * .32];
    const a = tgt(n - 1), b = tgt(n), w = easeOut((u - start) / .09);
    return [lerp(a[0], b[0], w), lerp(a[1], b[1], w)];
  }
  function exprFace(name, extra) {
    const e = { ...EXPR.normal, ...(EXPR[name] || {}) };
    return { ...e, ...extra, look: (extra && extra.look) || e.look || [0, 0] };
  }
  function mixFace(a, b, w) {
    const o = { ...(w < .5 ? a : b) };
    for (const k of ['mouth', 'smile', 'browUp', 'browL', 'browR', 'browTilt', 'squint', 'pupil', 'mouthW'])
      o[k] = lerp(a[k] ?? (k === 'pupil' || k === 'mouthW' ? 1 : 0), b[k] ?? (k === 'pupil' || k === 'mouthW' ? 1 : 0), w);
    o.look = [lerp(a.look[0], b.look[0], w), lerp(a.look[1], b.look[1], w)];
    return o;
  }

  // ── Habla con visemas y gestos (guion.speech = { words: [{w, s, e}], sentences: [{s, e, kind, w: [i0, i1]}] }) ──
  // El español se escribe casi como suena: cada letra de la palabra da una forma de boca (visema), repartida
  // en el tiempo real de la palabra. open = apertura (1 = boca de la lámina), w = ancho.
  const VIS = {
    A: { open: .95, w: 1.0 }, E: { open: .6, w: 1.12 }, I: { open: .36, w: 1.2 }, O: { open: .78, w: .7 }, U: { open: .46, w: .58 },
    M: { open: 0, w: .95 }, F: { open: .14, w: 1.0 }, C: { open: .3, w: 1.0 }, R: { open: .2, w: 1.0 },
  };
  const KEY = new Set(['código', 'whatsapp', 'contraseña', 'cédula', 'nadie', 'nunca', 'mismo', 'importante', 'listo', 'verificada',
    'activa', 'secreto', 'número', 'soma', 'nuevo', 'socios', 'diez', 'seis', 'quince', 'ocho', 'tres', 'dos', 'gratis', 'ahorrar']);
  const strip = (w) => w.toLowerCase().normalize('NFD');
  function visemesOf(word) {
    const raw = strip(word), out = [];
    const t = raw.replace(/[́]/g, '´').replace(/[^a-zñ´̃]/g, '').replace(/ñ/g, 'ñ').replace(/̃/g, '');
    for (let i = 0; i < t.length; i++) {
      const c = t[i], n = t[i + 1];
      if (c === '´') { if (out.length) out[out.length - 1].stress = true; continue; }
      if (c === 'h') continue;
      if (c === 'u' && i > 0 && (t[i - 1] === 'q' || t[i - 1] === 'g') && (n === 'e' || n === 'i')) continue;   // que, gui
      if (c === 'c' && n === 'h') { out.push({ v: 'C', k: 1 }); i++; continue; }
      if (c === 'l' && n === 'l') { out.push({ v: 'I', k: 1 }); i++; continue; }
      if (c === 'r' && n === 'r') { out.push({ v: 'R', k: 1.3 }); i++; continue; }
      if (c === 'y' && (i === t.length - 1 || !'aeiou'.includes(n || ''))) { out.push({ v: 'I', k: 1.4, vowel: true }); continue; }
      const v = 'aeiou'.includes(c) ? c.toUpperCase() : 'mbpv'.includes(c) ? 'M' : c === 'f' ? 'F' : c === 'r' ? 'R' : 'C';
      out.push({ v, k: 'AEIOU'.includes(v) ? 1.6 : 1, vowel: 'aeiou'.includes(c) });
    }
    if (!out.length) out.push({ v: 'C', k: 1 });
    return out;
  }
  const speechCache = new WeakMap();
  function prepSpeech(sp) {
    if (speechCache.has(sp)) return speechCache.get(sp);
    const words = sp.words.map((x, i) => {
      const vs = visemesOf(x.w), tot = vs.reduce((a, b) => a + b.k, 0);
      let acc = 0;
      // La boca se adelanta ~45 ms a la voz (así se percibe sincronizada).
      let keys = vs.map((v) => { const c = x.s - .045 + (x.e - x.s) * (acc + v.k / 2) / tot; acc += v.k; return { t: c, ...VIS[v.v], vis: v.v, stress: v.stress }; });
      let s = x.s, e = x.e, stressT = null;
      // Con el centro de cada sílaba medido en el audio (x.n, scenes.py), cada vocal cae en su sílaba real y las
      // consonantes justo antes o después: así las palabras largas no se desfasan.
      const groups = [];
      vs.forEach((v, k) => { if (v.vowel) { if (groups.length && groups[groups.length - 1].end === k - 1) groups[groups.length - 1].end = k; else groups.push({ start: k, end: k }); } });
      if (x.n && groups.length && groups.length === x.n.length) {
        const tt = new Array(vs.length);
        groups.forEach((g, gi) => {
          const T = x.n[gi], prevT = gi ? x.n[gi - 1] : T - .35;
          for (let q = g.start; q <= g.end; q++) tt[q] = T - .02 + .055 * (q - g.start);
          const c0 = gi ? groups[gi - 1].end + 1 : 0, nc = g.start - c0;     // consonantes de ataque
          const step = Math.min(.075, (T - prevT - .05) / (nc + 1));
          for (let q = c0; q < g.start; q++) tt[q] = T - step * (g.start - q);
        });
        const last = groups[groups.length - 1];
        for (let q = last.end + 1; q < vs.length; q++) tt[q] = x.n[x.n.length - 1] + .075 * (q - last.end);
        keys = vs.map((v, k) => ({ t: tt[k] - .04, ...VIS[v.v], vis: v.v, stress: v.stress }));
        s = keys[0].t; e = keys[keys.length - 1].t + .07;
        // Sílaba tónica: la de la tilde; si no hay, la penúltima (palabra terminada en vocal, n o s) o la última.
        let si = groups.findIndex((g) => vs.slice(g.start, g.end + 1).some((v) => v.stress));
        if (si < 0) si = /[aeiouns]$/.test(strip(x.w).replace(/[^a-z]/g, '')) ? Math.max(0, groups.length - 2) : groups.length - 1;
        stressT = x.n[si];
      }
      return { ...x, s, e, stressT, i, keys, plain: strip(x.w).replace(/[^a-zñ́̃]/g, '').normalize('NFC') };
    });
    // Palabras con énfasis: clave, con tilde o largas; como mucho dos por oración y separadas.
    const sents = sp.sentences.map((st) => {
      const ws = words.slice(st.w[0], st.w[1]);
      const score = (x) => (KEY.has(x.plain) ? 3 : 0) + (/[áéíóú]/.test(x.w.toLowerCase()) ? 1 : 0) + (x.plain.length >= 8 ? 1 : 0) + (/\d/.test(x.w) ? 2 : 0);
      const ranked = ws.filter((x) => score(x) > 0).sort((a, b) => score(b) - score(a) || a.s - b.s);
      const emph = [];
      for (const x of ranked) { if (emph.length < 2 && emph.every((y) => Math.abs(y.s - x.s) > .9)) emph.push(x); }
      return { ...st, emph: emph.sort((a, b) => a.s - b.s) };
    });
    const r = { words, sents };
    speechCache.set(sp, r);
    return r;
  }
  const bump = (u, d) => (u < 0 || u > d) ? 0 : Math.sin(Math.PI * u / d);   // 0 → 1 → 0 en d segundos
  function speechAt(t, sp) {
    const { words, sents } = prepSpeech(sp);
    let si = -1;
    for (let k = 0; k < sents.length; k++) if (t >= sents[k].s - .6 && t <= sents[k].e + .9) { si = k; if (t <= sents[k].e + .05) break; }
    const out = { talking: 0, after: 1, beat: 0, open: null, vis: 'M', stress: false, excl: false, zoom: 0, w: 1, brow: 0, rot: 0, sy: 0, hop: 0, look: null, blink: 0, tilt: 0, smile: 0, pupil: 1 };
    if (si < 0) return out;
    const st = sents[si];
    const inside = t >= st.s - .05 && t <= st.e + .05;
    // Forma de boca: interpolación suave entre visemas de la palabra; entre palabras, casi cerrada.
    let wi = -1;
    for (let k = st.w[0]; k < st.w[1]; k++) if (t >= words[k].keys[0].t - .06 && t <= words[k].e + .02) { wi = k; break; }
    if (inside) {
      out.talking = 1; out.after = 0;
      if (wi >= 0) {
        const ks = words[wi].keys;
        let j = 0; while (j + 1 < ks.length && ks[j + 1].t <= t) j++;
        const a = ks[j], b = ks[j + 1] || { ...a, t: a.t + .08 };
        const u = t < a.t ? 0 : ease((t - a.t) / Math.max(.02, b.t - a.t));
        const st0 = t < a.t ? { open: .18, w: 1 } : a;
        out.open = lerp(t < a.t ? st0.open : a.open, b.open, t < a.t ? ease((t - (a.t - .06)) / .06) : u);
        out.w = lerp(a.w, b.w, u);
        if (a.stress) out.open *= 1.15;
        // Para bocas dibujadas (rig2): el sonido que suena ahora (cambia a mitad de camino al siguiente).
        const cur = t < a.t - .03 ? { vis: 'M' } : u < .5 ? a : b;
        out.vis = cur.vis; out.stress = !!cur.stress;
      } else { out.open = .16; out.w = 1; out.vis = 'M'; }
      out.excl = st.kind === '!';
      // Cada palabra marca el ritmo: un golpecito del cuerpo (se encoge y gira apenas) y las cejas acompañan.
      for (let k = st.w[0]; k < st.w[1]; k++) {
        const p = bump(t - words[k].s + .03, .24);
        if (!p) continue;
        out.sy -= .012 * p; out.rot += (k % 2 ? .9 : -.9) * p; out.brow += .12 * p;
      }
      // Inicio de oración: mira a cámara y sube un poco las cejas.
      out.brow += .3 * bump(t - st.s + .25, .7);
      if (t - st.s < 1.3) out.look = [0, 0];
      // Énfasis: asiente con la cabeza, cejas arriba, rebote corto.
      st.emph.forEach((x, k) => {
        // El gesto cae en la sílaba tónica (no al empezar la palabra) y dura lo mismo en palabras largas y cortas.
        const u = t - ((x.stressT ?? x.s + .1) - .2), d = .42;
        const p = bump(u, d);
        out.brow += .5 * p; out.rot += (k % 2 ? -2.6 : 2.6) * p; out.beat = Math.max(out.beat, p); out.zoom = Math.max(out.zoom, .018 * p); out.sy -= .022 * bump(u, d * .55); out.sy += .014 * bump(u - d * .45, d * .55);
        if (st.kind === '!' && k === 0) out.hop += 26 * bump(u, .32);
      });
      // Preguntas: ladea la cabeza y abre los ojos al final.
      if (st.kind === '?') { const p = clamp((t - (st.s + (st.e - st.s) * .45)) / .3); out.tilt = 4.5 * ease(p); out.brow += .45 * ease(p); out.pupil = 1 + .06 * ease(p); }
      if (st.kind === '!') out.smile = .25;
    } else if (t < st.s) {
      // Justo antes de hablar: si viene de otra frase, la boca sigue casi cerrada; si no, se prepara despacio.
      const prev = sents[si - 1], fromPrev = prev && st.s - prev.e < 1.3;
      out.after = fromPrev ? 0 : clamp((st.s - t - .08) / .35);
      out.talking = 1 - out.after; out.open = .13; out.w = 1;
      out.brow += .3 * bump(t - st.s + .25, .7);
    } else if (t > st.e) {
      // Pausa después de la oración: boca casi cerrada (si sigue otra frase pronto) o vuelve despacio al reposo;
      // parpadea al soltar la frase y deja la mirada ir un momento.
      const u = t - st.e, next = sents[si + 1];
      const soon = next && next.s - st.e < 1.3;
      out.after = soon ? 0 : clamp((u - .15) / .5);
      out.talking = 1 - out.after; out.open = .13; out.w = 1;
      out.blink = u > .08 && u < .26 ? 1 - Math.abs(u - .17) / .09 : 0;
      out.rot += -1.4 * bump(u, .45);           // asiente al terminar
      if (u > .25 && u < .75) out.look = [(si % 2 ? -.35 : .35), .18];
      out.tilt = (st.kind === '?' ? 4.5 : 0) * clamp(1 - u / .4);
    }
    return out;
  }

  window.SomaMotion = {
    EXPR,
    prepSpeech,      // (para revisar la sincronía: palabras con sus visemas y tiempos)
    state(t, guion) {
      const cues = guion.cues;
      let ci = 0;
      while (ci + 1 < cues.length && cues[ci + 1].t <= t) ci++;
      const cur = cues[ci], prev = ci > 0 ? cues[ci - 1] : null;
      const tau = t - cur.t;
      const place = (c) => ({ x: c.x ?? 0, y: c.y ?? 0, s: c.s ?? 1 });
      const pc = place(cur), pp = prev ? place(prev) : pc;
      const poseChange = prev && prev.pose !== cur.pose;

      // Cambio de pose: anticipación (se agacha), salto con estiramiento, cambio en el aire, aterrizaje con rebote.
      let sy = 1, hop = 0, mix = 1, a = cur.pose, b = null, blinkT = 0;  // hop: altura del salto (unidades del rig)
      if (poseChange && tau < .7) {
        const big = cur.hop ?? 1;
        if (tau < .1) sy = lerp(1, .9, easeOut(tau / .1));
        else if (tau < .2) sy = lerp(.9, 1.07, easeOut((tau - .1) / .1));
        else { const u = tau - .2; sy = 1 + .07 * Math.exp(-6 * u) * Math.cos(14 * u); }
        sy = 1 + (sy - 1) * big;
        if (tau > .1 && tau < .38) hop = Math.sin(Math.PI * (tau - .1) / .28) * 120 * big;
        a = prev.pose; b = cur.pose; mix = clamp((tau - .14) / .035);  // cambio en el punto más bajo, casi al corte
        if (mix >= 1) { a = cur.pose; b = null; }
        blinkT = tau > .08 && tau < .3 ? 1 - Math.abs(tau - .19) / .11 : 0;
      }
      // Traslado entre lugares del escenario (si el cue cambia x/y/s): suave, con el salto encima.
      const mv = prev ? ease(tau / (cur.move ?? .7)) : 1;
      const x = lerp(pp.x, pc.x, mv), y = lerp(pp.y, pc.y, mv), sc = lerp(pp.s, pc.s, mv);

      // Habla: con guion.speech la boca forma cada sonido y el cuerpo gesticula; si no, sigue el volumen.
      const sp = guion.speech ? speechAt(t, guion.speech) : null;
      const talk = guion.talk ? clamp(guion.talk(t)) : 0;
      let speaking = 0;
      if (guion.talk) for (let k = 0; k < 8; k++) speaking = Math.max(speaking, clamp(guion.talk(t - k * .04)));
      speaking = clamp(speaking * 3);
      const talkSlow = guion.talk ? clamp((guion.talk(t - .12) + guion.talk(t - .2)) / 2) : 0;

      // Respiración y balanceo de reposo.
      const breath = Math.sin(2 * Math.PI * t / 3.3);
      sy *= 1 + .011 * breath + (sp ? .008 * talk : .02 * talk) + (sp ? sp.sy : 0);
      const sx = 1 + (1 - sy) * .75;
      if (sp) hop += sp.hop;
      let rotDeg = 1.1 * Math.sin(2 * Math.PI * t / 5.7 + .3) + (sp ? sp.rot + sp.tilt + .8 * (talk - talkSlow) : 2.2 * (talk - talkSlow)) + (cur.lean ?? 0) * ease(tau / .5);

      // Cara.
      const DATA = window.SOMA_POSES_DATA || {};
      const prevFace = prev ? exprFace(prev.expr || (DATA[prev.pose] || {}).rostro?.expresion, prev) : null;
      const curFace = exprFace(cur.expr || (DATA[cur.pose] || {}).rostro?.expresion, cur);
      let face = prevFace ? mixFace(prevFace, curFace, ease(tau / .25)) : curFace;
      face = { ...face };
      const rest = face.mouth;
      if (sp && sp.talking > 0) {
        // Visema × volumen: la forma viene de la palabra, la intensidad de la voz; al terminar, vuelve al reposo.
        const said = Math.min(1.05, sp.open * (.72 + .45 * talk));
        face.mouth = lerp(said, rest, sp.after);
        face.mouthW = lerp((face.mouthW ?? 1) * sp.w, face.mouthW ?? 1, sp.after);
        face.smile = Math.max(face.smile ?? 0, .45 + sp.smile);
      } else if (!sp && (face.eyes !== 'feliz' && face.mouth > 0 || speaking > 0)) {
        const vowel = .82 + .18 * Math.sin(t * 23.0) * Math.sin(t * 7.3);
        face.mouth = lerp(rest, .16 + 1.08 * talk, speaking);
        face.mouthW = lerp(face.mouthW ?? 1, (face.mouthW ?? 1) * (1.04 - .14 * talk) * (speaking ? vowel / .9 : 1), speaking);
      }
      // Para el rig de bocas dibujadas: cuánto está hablando y qué sonido suena.
      face.talk = sp ? sp.talking * (1 - sp.after) : speaking;
      face.vol = guion.talk ? Math.max(talk, clamp(guion.talk(t + .04))) : 1;   // volumen (un poco adelantado, como la boca)
      if (sp) { face.vis = sp.vis; face.stress = sp.stress; face.excl = sp.excl; }
      face.browUp = (face.browUp || 0) + (sp ? sp.brow : .35 * Math.max(0, talk - talkSlow) * speaking);
      if (sp) face.pupil = (face.pupil ?? 1) * sp.pupil;
      const own = sp && sp.look ? sp.look : face.look, sac = saccade(t);
      const calm = sp ? sp.talking : speaking;
      face.look = [own[0] + sac[0] * (1 - .6 * calm), own[1] + sac[1] * (1 - .6 * calm)];
      // Mientras habla parpadea la mitad de las veces (y siempre al soltar cada frase, ver speechAt).
      const blinkFree = sp && sp.talking && Math.floor(t / 4) % 2 ? 0 : blinkAt(t);
      face.blink = Math.max(blinkFree, blinkT, sp ? sp.blink : 0);
      if (face.eyes === 'feliz') face.blink = 0;
      const faceB = b ? face : null;

      // La moneda reacciona con retraso al salto (inercia) y se mece un poco.
      const syLag = (() => { const u = tau - .06; if (!poseChange || u < 0 || u > .7) return 1 + .011 * Math.sin(2 * Math.PI * (t - .06) / 3.3);
        if (u < .1) return lerp(1, .9, easeOut(u / .1)); if (u < .2) return lerp(.9, 1.07, easeOut((u - .1) / .1)); const w = u - .2; return 1 + .07 * Math.exp(-6 * w) * Math.cos(14 * w); })();
      const coinDy = clamp(-(syLag - 1) * 520 * -1, -40, 60) + hop * .1;
      const coinRot = 3.5 * Math.sin(2 * Math.PI * t / 2.6) + 30 * (sx - 1) + 3 * (talk - talkSlow);

      // Para el muñeco por piezas: gesto de origen y destino con un avance suave (los brazos se mueven, no se cortan),
      // el tiempo y el golpe de énfasis de la voz (la mano libre acompaña).
      const blend = prev ? ease(tau / (cur.blend ?? .45)) : 1;
      const zoom = 1 + (sp ? sp.zoom : 0);
      return { a, b, mix, x, y: y - hop * sc, sx: sx * sc * zoom, sy: sy * sc * zoom, rot: rotDeg, face, faceB, coinDy, coinRot,
        shadow: 1 - hop / 400, t, from: prev ? prev.pose : cur.pose, to: cur.pose, blend, beat: sp ? sp.beat : 0 };
    },
  };
})();
