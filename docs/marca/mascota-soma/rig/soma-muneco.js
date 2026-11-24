// SOMA como muñeco por piezas: UN solo diseño (la vasija redonda de la lámina, siempre la misma, con su única
// moneda) y, encima, brazos y piernas articulados con los guantes, zapatillas y accesorios calcados de la lámina.
// Los gestos mueven los brazos de forma continua; la cara es la del rig (SomaRig.cara).
//
//   const m = SomaMuneco.mount(elemento);
//   m.render(SomaMotion.state(t, { cues: [{ t: 0, pose: 'saludo', expr: 'feliz' }], speech, talk }));
//
// "pose" en los cues es el nombre de un gesto de SomaMuneco.GESTOS. Unidades: píxeles de la lámina (pose pulgar)
// × 5; el origen del muñeco (0, 0) son sus pies en el piso, como en el rig de poses.
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const INK = '#082016', ARM = '#155A36', ARM_L = '#1E6E44';
  const S = 5;
  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const f1 = (n) => Math.round(n * 10) / 10;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
  let uid = 0;

  // ── Forma de la vasija (px de la lámina, pose pulgar): la misma de preparar_cuerpo.py; aquí da el degradado. ──
  const VASIJA = { cx: 225, cy: 205, a: 139, top: 115, bot: 141, nTop: 2.4, nBot: 2.1 };
  function vasijaPath(v = VASIJA, k = S) {
    const pts = [];
    for (let i = 0; i < 120; i++) {
      const th = 2 * Math.PI * i / 120, c = Math.cos(th), s = Math.sin(th), n = s < 0 ? v.nTop : v.nBot;
      pts.push([f1((v.cx + (v.a - 2.5) * Math.sign(c) * Math.abs(c) ** (2 / n)) * k), f1((v.cy + ((s < 0 ? v.top : v.bot) - 2.5) * Math.sign(s) * Math.abs(s) ** (2 / n)) * k)]);
    }
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[(i - 1 + pts.length) % pts.length], p1 = pts[i], p2 = pts[(i + 1) % pts.length], p3 = pts[(i + 2) % pts.length];
      d += ` C${f1(p1[0] + (p2[0] - p0[0]) / 6)} ${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)} ${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]} ${p2[1]}`;
    }
    return d + ' Z';
  }

  // Articulaciones (px de la lámina, pose pulgar). Las piernas y zapatillas son las del dibujo, fijas.
  const HOMBRO = { izq: [104, 258], der: [346, 258] };
  const PISO = 452;

  // ── Gestos: por brazo, codo y muñeca (px de la lámina), la mano (pieza), su giro, si el brazo va delante o
  // detrás del cuerpo, y "oculto" cuando la mano va pegada al cuerpo (como en la lámina: el brazo no se ve). ──
  const cinturaIzq = { codo: [48, 262], muneca: [84, 298], mano: 'puno_izq', rot: 0, z: 'delante' };
  const cinturaDer = { codo: [402, 262], muneca: [366, 300], mano: 'puno_der', rot: 0, z: 'delante' };
  const pulgarIzq = { codo: [86, 280], muneca: [86, 280], mano: 'pulgar_arriba', rot: 0, z: 'delante', oculto: true };
  const GESTOS = {
    reposo: { izq: cinturaIzq, der: cinturaDer },
    pulgar: { izq: pulgarIzq, der: cinturaDer },
    tableta: { izq: pulgarIzq, der: { codo: [372, 372], muneca: [372, 372], mano: 'tableta', rot: 0, z: 'delante', oculto: true } },
    saludo: { izq: cinturaIzq, der: { codo: [410, 236], muneca: [398, 178], mano: 'palma', flip: true, rot: 0, z: 'atras', ola: true } },
    telefono: { izq: { codo: [124, 262], muneca: [124, 262], mano: 'telefono', rot: -3, z: 'delante', oculto: true },
      der: { codo: [360, 318], muneca: [306, 300], mano: 'senalar', rot: 0, z: 'delante', apunta: true } },
    escuchar: { izq: { codo: [124, 262], muneca: [124, 262], mano: 'telefono', rot: -3, z: 'delante', oculto: true }, der: cinturaDer },
    ok: { izq: cinturaIzq, der: { codo: [402, 262], muneca: [374, 212], mano: 'ok', rot: 0, z: 'atras' } },
    moneda: { izq: { codo: [50, 234], muneca: [72, 174], mano: 'palma', rot: 0, z: 'atras', moneda: true }, der: cinturaDer },
    celebrar: { izq: { codo: [48, 230], muneca: [62, 170], mano: 'palma', rot: -6, z: 'atras' },
      der: { codo: [402, 230], muneca: [388, 170], mano: 'palma', flip: true, rot: 6, z: 'atras' } },
  };

  // ── Construcción ─────────────────────────────────────────────────────────────────────────────
  function piece(parent, P, name, extraClass) {
    const pc = P.piezas[name];
    const g = el('g', { class: extraClass || null }, parent);
    for (const [c, tx, ty, d] of pc.paths) el('path', { d, fill: c, transform: tx || ty ? `translate(${tx} ${ty})` : null }, g);
    return g;
  }

  function mount(container, P = window.SOMA_PIEZAS) {
    const id = 'sm' + (++uid);
    const svg = el('svg', { viewBox: '-1150 -2150 2300 2330', overflow: 'visible' });
    svg.style.width = '100%'; svg.style.height = '100%'; svg.style.overflow = 'visible';
    const defs = el('defs', {}, svg);
    const shadow = el('ellipse', { cx: 0, cy: 6, rx: 560, ry: 70, fill: 'rgba(14,38,22,.18)' }, svg);
    const place = el('g', {}, svg);
    const k = window.SomaRig.COIN_R / P.cuerpo.moneda.r;
    const root = el('g', { transform: `scale(${(k).toFixed(4)}) translate(${-VASIJA.cx * S} ${-PISO * S})` }, place);

    // Degradado de la vasija en coordenadas del muñeco (lo usan el cuerpo, la tapa y los párpados).
    const bx0 = (VASIJA.cx - VASIJA.a) * S, by0 = (VASIJA.cy - VASIJA.top - 20) * S, bw = 2 * VASIJA.a * S, bh = (VASIJA.top + VASIJA.bot + 20) * S;
    const gradient = (gid, ox = 0, oy = 0) => {
      const g = el('radialGradient', { id: gid, gradientUnits: 'userSpaceOnUse', cx: .38, cy: .26, r: .78,
        gradientTransform: `translate(${bx0 - ox} ${by0 - oy}) scale(${bw} ${bh})` }, defs);
      [['0', '#2A7A49'], ['.38', '#1D6B40'], ['.68', '#145632'], ['1', '#0B3B22']].forEach(([o, c]) => el('stop', { offset: o, 'stop-color': c }, g));
      return `url(#${gid})`;
    };
    const fillBody = gradient(id + 'g');

    const back = el('g', {}, root);        // brazos detrás del cuerpo
    const legs = el('g', {}, root);
    const body = el('g', {}, root);
    const front = el('g', {}, root);       // brazos y accesorios delante

    // Piernas y zapatillas del dibujo (pose pulgar), en su lugar.
    const pl = P.piezas.piernas;
    piece(el('g', { transform: `translate(${pl.origen[0]} ${pl.origen[1]})` }, legs), P, 'piernas');

    // Cuerpo y aro del dibujo (pose pulgar): su verde se pinta con el degradado de la vasija; lo que tapaban el
    // guante y la tableta ya viene reconstruido (preparar_cuerpo.py).
    const cu = P.piezas.cuerpo, [sx0, sy0, sd0] = cu.silueta;
    el('path', { d: sd0, transform: `translate(${sx0} ${sy0})`, fill: gradient(id + 'b', sx0, sy0) }, body);
    for (const [c, tx, ty, d] of cu.paths) el('path', { d, fill: c, transform: tx || ty ? `translate(${tx} ${ty})` : null }, body);
    // Contorno limpio y grueso, como en la lámina: la misma forma de la vasija, solo debajo del aro.
    const oclip = el('clipPath', { id: id + 'o' }, defs); el('rect', { x: -2000, y: 108 * S, width: 6000, height: 6000 }, oclip);
    el('path', { d: vasijaPath(), fill: 'none', stroke: INK, 'stroke-width': 30, 'stroke-linejoin': 'round', 'clip-path': `url(#${id}o)` }, body);
    const aro = P.cuerpo.aro, mg = P.cuerpo.moneda;
    const pts = [[aro[0][0] - 80, -4000], [aro[0][0] - 80, aro[0][1]], ...aro.map(([x, y]) => [x - 2.5, y]), [aro[aro.length - 1][0] + 80, aro[aro.length - 1][1]], [aro[aro.length - 1][0] + 80, -4000]];
    const cclip = el('clipPath', { id: id + 'c' }, defs); el('polygon', { points: pts.map((p) => p.join(',')).join(' ') }, cclip);
    const coinWrap = el('g', { 'clip-path': `url(#${id}c)` }, body);
    const coin = el('g', {}, coinWrap);
    const mp = P.piezas.moneda;
    piece(el('g', { transform: `translate(${mp.origen[0]} ${mp.origen[1]})` }, coin), P, 'moneda');

    const face = window.SomaRig.cara.construir(body, defs, id, P.cuerpo.rostro, fillBody);
    const faceObj = { ...face };

    // Brazos: un tubo y una mano por lado, en el grupo de atrás o de adelante según el gesto.
    const arms = {};
    for (const side of ['izq', 'der']) {
      const make = (layer) => {
        const g = el('g', {}, layer);
        const out = el('path', { fill: 'none', stroke: INK, 'stroke-width': 136, 'stroke-linecap': 'round' }, g);
        const inn = el('path', { fill: 'none', stroke: ARM, 'stroke-width': 104, 'stroke-linecap': 'round' }, g);
        const hl = el('path', { fill: 'none', stroke: ARM_L, 'stroke-width': 26, 'stroke-linecap': 'round', opacity: .75 }, g);
        const hand = el('g', {}, g);
        const hands = {};
        for (const n of ['puno_izq', 'puno_der', 'pulgar_arriba', 'palma', 'ok', 'senalar', 'telefono', 'tableta']) {
          hands[n] = el('g', { style: 'display:none' }, hand); piece(hands[n], P, n);
        }
        const held = el('g', { style: 'display:none' }, hand);         // moneda en la mano (la misma de la tapa)
        piece(el('g', { transform: `translate(${-mp.w / 2} ${-mp.h / 2})` }, held), P, 'moneda');
        return { g, out, inn, hl, hand, hands, held };
      };
      arms[side] = { atras: make(back), delante: make(front) };
    }

    function drawArm(side, a, extra) {
      const A = arms[side];
      const layer = a.z === 'delante' ? A.delante : A.atras, other = a.z === 'delante' ? A.atras : A.delante;
      other.g.style.display = 'none'; layer.g.style.display = '';
      const sh = HOMBRO[side].map((v) => v * S), el_ = a.codo.map((v) => v * S), wr = a.muneca.map((v) => v * S);
      const c = [2 * el_[0] - (sh[0] + wr[0]) / 2, 2 * el_[1] - (sh[1] + wr[1]) / 2];
      const d = `M${f1(sh[0])} ${f1(sh[1])} Q${f1(c[0])} ${f1(c[1])} ${f1(wr[0])} ${f1(wr[1])}`;
      layer.out.setAttribute('d', d); layer.inn.setAttribute('d', d);
      for (const n of [layer.out, layer.inn, layer.hl]) n.style.display = a.oculto ? 'none' : '';
      const hc = [lerp(sh[0], c[0], .5) - 14, lerp(sh[1], c[1], .5) - 14];
      layer.hl.setAttribute('d', `M${f1(sh[0] - 10)} ${f1(sh[1] - 12)} Q${f1(hc[0])} ${f1(hc[1])} ${f1(lerp(c[0], wr[0], .5) - 12)} ${f1(lerp(c[1], wr[1], .5) - 12)}`);
      for (const n in layer.hands) layer.hands[n].style.display = n === a.mano ? '' : 'none';
      const pc = P.piezas[a.mano];
      const s = pc.escala * (a.escala || 1) * (extra.pop || 1);
      layer.hand.setAttribute('transform', `translate(${f1(wr[0])} ${f1(wr[1])}) rotate(${f1(a.rot || 0)}) scale(${(a.flip ? -s : s).toFixed(4)} ${s.toFixed(4)}) translate(${-pc.ancla[0]} ${-pc.ancla[1]})`);
      layer.held.style.display = a.moneda ? '' : 'none';
      if (a.moneda) {
        // Sobre la palma, en el lugar de la moneda de la lámina (pose moneda).
        const px = pc.ancla[0] + 16 * S * (a.flip ? -1 : 1), py = pc.ancla[1] - 100 * S;
        layer.held.setAttribute('transform', `translate(${f1(px)} ${f1(py)}) scale(${(1 / pc.escala).toFixed(4)}) rotate(${f1(extra.coinRot || 0)})`);
      }
    }

    function mixArm(a, b, w) {
      if (!b) return a;
      const swap = w >= .5;
      return {
        codo: [lerp(a.codo[0], b.codo[0], w), lerp(a.codo[1], b.codo[1], w)],
        muneca: [lerp(a.muneca[0], b.muneca[0], w), lerp(a.muneca[1], b.muneca[1], w)],
        rot: lerp(a.rot || 0, b.rot || 0, w), mano: swap ? b.mano : a.mano, flip: swap ? b.flip : a.flip,
        z: swap ? b.z : a.z, moneda: swap ? b.moneda : a.moneda, ola: swap ? b.ola : a.ola, apunta: swap ? b.apunta : a.apunta,
        oculto: swap ? b.oculto : a.oculto,
      };
    }

    container.appendChild(svg);
    return {
      svg,
      render(st) {
        place.setAttribute('transform', `translate(${f1(st.x || 0)} ${f1(st.y || 0)}) rotate(${f1((st.rot || 0) * 100) / 100}) scale(${(st.sx || 1).toFixed(4)} ${(st.sy || 1).toFixed(4)})`);
        shadow.setAttribute('rx', f1(560 * (st.shadow ?? 1))); shadow.setAttribute('ry', f1(70 * (st.shadow ?? 1)));
        const t = st.t || 0, from = GESTOS[st.from] || GESTOS.reposo, to = GESTOS[st.to || st.a] || GESTOS.reposo;
        const w = st.from && st.from !== (st.to || st.a) ? ease(st.blend ?? 1) : 1;
        const beat = st.beat || 0;
        for (const side of ['izq', 'der']) {
          const a = mixArm(from[side], to[side], w);
          const arm = { ...a, codo: [...a.codo], muneca: [...a.muneca] };
          // Movimiento propio de cada gesto (saludo que se agita, dedo que apunta, mano que acompaña la voz).
          const sway = Math.sin(t * 2 * Math.PI / 3.3 + (side === 'izq' ? 0 : 1.3));
          arm.muneca[1] += 3 * sway; arm.codo[1] += 2 * sway;
          if (arm.ola) arm.rot += 16 * Math.sin(t * 9) * w;
          if (arm.apunta) { arm.muneca[0] -= 6 * Math.max(0, Math.sin(t * 4)); }
          if (arm.mano === 'pulgar_arriba') arm.muneca[1] -= 5 * Math.abs(Math.sin(t * 3));
          if (beat && !['telefono', 'tableta'].includes(arm.mano)) { arm.muneca[1] -= 14 * beat; arm.rot += (side === 'izq' ? -8 : 8) * beat; }
          // Al cambiar de mano, la nueva aparece con un pequeño rebote (tapa el cambio de pieza).
          const pop = w > .5 && w < 1 ? 1 + .18 * Math.sin(Math.PI * (w - .5) / .5) * (1 - w) * 2 : 1;
          drawArm(side, arm, { pop, coinRot: 6 * Math.sin(t * 2.2) });
        }
        coin.setAttribute('transform', `translate(0 ${f1(st.coinDy || 0)}) rotate(${f1(st.coinRot || 0)} ${mg.cx} ${mg.cy + mg.r})`);
        window.SomaRig.cara.dibujar(faceObj, st.face, P.cuerpo.rostro);
      },
    };
  }

  window.SomaMuneco = { mount, GESTOS, VASIJA };
})();
