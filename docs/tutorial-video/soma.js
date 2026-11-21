// SOMA — mascota oficial (estilo cartoon 2D de la lámina de marca), dibujada en SVG por partes animables.
// somaSVG(id) devuelve el SVG; poseSoma(root, estado) mueve boca, ojos, brazos y moneda.
(function () {
  const INK = '#0E2616', G = '#1D5A33', GL = '#2E7D49', GD = '#123F23', GOLD = '#E6B53C', GOLDL = '#F6D36A', GOLDD = '#B98A22';
  const W = '#FFFFFF', WS = '#D5DDD8', MOUTH = '#7A1620', TONGUE = '#EF6A5A';
  const SW = 6; // grosor del contorno

  // Guantes dibujados con la muñeca en (0,0) y la mano hacia arriba (-y).
  const cuff = `<rect x="-25" y="-10" width="50" height="20" rx="9" fill="${W}" stroke="${INK}" stroke-width="${SW - 1}"/>
    <path d="M-20 -2 H20" stroke="${WS}" stroke-width="4" stroke-linecap="round"/>`;
  const GLOVES = {
    open: `${cuff}
      <path d="M-27 -8 C-32 -30 -30 -48 -22 -58 L-24 -92 C-24 -104 -8 -104 -8 -92 L-7 -66 L-5 -100 C-4 -112 12 -112 12 -100 L11 -66 L15 -94 C16 -105 31 -104 30 -92 L26 -62 L33 -82 C37 -92 50 -88 47 -77 L38 -44 C34 -20 26 -8 24 -8 Z"
        fill="${W}" stroke="${INK}" stroke-width="${SW - 1}" stroke-linejoin="round"/>
      <path d="M-27 -30 C-40 -34 -50 -46 -44 -54 C-38 -60 -28 -52 -22 -44" fill="${W}" stroke="${INK}" stroke-width="${SW - 1}" stroke-linejoin="round" stroke-linecap="round"/>
      <path d="M-7 -66 L-6 -56 M11 -66 L10 -56 M26 -60 L24 -52" stroke="${WS}" stroke-width="4" stroke-linecap="round"/>`,
    thumb: `${cuff}
      <rect x="-30" y="-62" width="62" height="56" rx="20" fill="${W}" stroke="${INK}" stroke-width="${SW - 1}"/>
      <path d="M2 -48 H30 M2 -34 H30 M2 -20 H28" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      <path d="M-18 -58 C-22 -80 -20 -104 -6 -106 C8 -108 10 -90 6 -60" fill="${W}" stroke="${INK}" stroke-width="${SW - 1}" stroke-linejoin="round"/>
      <path d="M-12 -70 C-12 -82 -10 -92 -4 -96" stroke="${WS}" stroke-width="4" stroke-linecap="round" fill="none"/>`,
    point: `${cuff}
      <rect x="-30" y="-58" width="60" height="52" rx="20" fill="${W}" stroke="${INK}" stroke-width="${SW - 1}"/>
      <path d="M-4 -40 H28 M-4 -26 H26" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      <path d="M-14 -54 L-14 -96 C-14 -108 4 -108 4 -96 L4 -54" fill="${W}" stroke="${INK}" stroke-width="${SW - 1}" stroke-linejoin="round"/>
      <path d="M-30 -30 C-40 -36 -40 -48 -28 -50" fill="${W}" stroke="${INK}" stroke-width="${SW - 1}" stroke-linecap="round"/>
      <path d="M-8 -64 L-8 -88" stroke="${WS}" stroke-width="4" stroke-linecap="round"/>`,
    fist: `${cuff}
      <rect x="-30" y="-58" width="60" height="52" rx="22" fill="${W}" stroke="${INK}" stroke-width="${SW - 1}"/>
      <path d="M-14 -44 H24 M-14 -30 H24" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
      <path d="M-30 -36 C-42 -44 -38 -58 -24 -56" fill="${W}" stroke="${INK}" stroke-width="${SW - 1}" stroke-linecap="round"/>`,
  };

  const arm = (id) => `<g id="${id}">
      <path class="armOut" d="" stroke="${INK}" stroke-width="34" stroke-linecap="round" fill="none"/>
      <path class="armIn" d="" stroke="${G}" stroke-width="22" stroke-linecap="round" fill="none"/>
      <g class="glove">${Object.entries(GLOVES).map(([k, v]) => `<g data-g="${k}">${v}</g>`).join('')}</g>
    </g>`;

  const shoe = (x, dir) => `<g transform="translate(${x} 0) scale(${dir} 1)">
      <path d="M-26 520 C-28 500 -10 492 8 494 C30 496 40 510 56 522 C70 530 74 548 66 556 L-34 556 C-42 548 -40 530 -26 520 Z" fill="${G}" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>
      <path d="M30 520 C50 522 70 532 70 548 L36 548 Z" fill="${W}" stroke="${INK}" stroke-width="${SW - 1}" stroke-linejoin="round"/>
      <path d="M-38 546 L72 546 C74 556 70 568 60 568 L-34 568 C-44 568 -46 556 -38 546 Z" fill="${W}" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>
      <path d="M-4 504 L16 512 M-8 514 L12 522" stroke="${W}" stroke-width="5" stroke-linecap="round"/>
      <path d="M-24 532 C-14 524 0 524 10 534" stroke="${GOLD}" stroke-width="6" stroke-linecap="round" fill="none"/>
    </g>`;

  window.somaSVG = (id) => `
<svg id="${id}" viewBox="-60 -10 640 640" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <clipPath id="${id}-body"><ellipse cx="250" cy="300" rx="150" ry="146"/></clipPath>
    <clipPath id="${id}-mouth"><path class="mouthClip" d=""/></clipPath>
    <clipPath id="${id}-coin"><rect x="150" y="0" width="200" height="161"/></clipPath>
  </defs>
  <ellipse cx="250" cy="590" rx="150" ry="16" fill="rgba(14,38,22,.16)"/>
  <!-- piernas y zapatillas -->
  <g id="${id}-legs">
    <path d="M212 420 L206 506 M290 420 L296 506" stroke="${INK}" stroke-width="38" stroke-linecap="round"/>
    <path d="M212 420 L206 506 M290 420 L296 506" stroke="${G}" stroke-width="26" stroke-linecap="round"/>
    <path d="M200 470 L198 500 M302 470 L304 500" stroke="${GOLD}" stroke-width="6" stroke-linecap="round"/>
    ${shoe(196, -1)}${shoe(304, 1)}
  </g>
  ${arm(id + '-armB')}
  <!-- cuerpo -->
  <g id="${id}-body">
    <ellipse cx="250" cy="300" rx="150" ry="146" fill="${G}"/>
    <g clip-path="url(#${id}-body)">
      <path d="M250 150 C380 160 420 300 380 420 C350 470 300 470 250 450 C330 420 380 330 330 200 Z" fill="${GD}" opacity=".75"/>
      <ellipse cx="190" cy="215" rx="70" ry="44" fill="${GL}" opacity=".55" transform="rotate(-28 190 215)"/>
      <path d="M86 396 C160 430 262 424 342 362 C382 330 402 300 416 266" stroke="${GOLD}" stroke-width="28" fill="none" stroke-linecap="butt"/>
      <path d="M86 411 C160 445 264 438 346 376 C386 344 406 314 420 280" stroke="${GOLDD}" stroke-width="5" fill="none" opacity=".7"/>
    </g>
    <ellipse cx="250" cy="300" rx="150" ry="146" fill="none" stroke="${INK}" stroke-width="${SW + 1}"/>
    <!-- aro, abertura y moneda -->
    <path d="M150 158 L152 182 C160 200 340 200 348 182 L350 158 Z" fill="${G}" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>
    <ellipse cx="250" cy="158" rx="100" ry="24" fill="${GL}" stroke="${INK}" stroke-width="${SW}"/>
    <ellipse cx="250" cy="160" rx="76" ry="15" fill="${INK}"/>
    <g id="${id}-coin" clip-path="url(#${id}-coin)">
      <g class="coinIn">
        <circle cx="262" cy="132" r="54" fill="${GOLD}" stroke="${INK}" stroke-width="${SW}"/>
        <circle cx="262" cy="132" r="39" fill="${GOLDL}" stroke="${GOLDD}" stroke-width="4"/>
        <path d="M236 108 C243 94 257 89 269 91" stroke="#FFF6D6" stroke-width="6" stroke-linecap="round" fill="none"/>
      </g>
    </g>
    <path d="M174 166 C200 176 300 176 326 166" stroke="${GL}" stroke-width="6" fill="none" stroke-linecap="round"/>
  </g>
  <!-- cara -->
  <g id="${id}-face"><g transform="translate(0 22)">
    <path class="brow" d="M150 196 C166 178 196 176 214 186" stroke="${INK}" stroke-width="10" fill="none" stroke-linecap="round"/>
    <path class="brow" d="M282 182 C302 172 330 178 344 196" stroke="${INK}" stroke-width="10" fill="none" stroke-linecap="round"/>
    <g class="eyes">
      <ellipse cx="190" cy="250" rx="40" ry="48" fill="${W}" stroke="${INK}" stroke-width="${SW}"/>
      <ellipse cx="306" cy="246" rx="40" ry="48" fill="${W}" stroke="${INK}" stroke-width="${SW}"/>
      <g class="pupils">
        <ellipse cx="200" cy="256" rx="24" ry="31" fill="${INK}"/><ellipse cx="314" cy="252" rx="24" ry="31" fill="${INK}"/>
        <circle cx="208" cy="240" r="8" fill="${W}"/><circle cx="322" cy="236" r="8" fill="${W}"/>
        <circle cx="194" cy="270" r="4" fill="${W}"/><circle cx="308" cy="266" r="4" fill="${W}"/>
      </g>
      <g class="lids" opacity="0">
        <ellipse cx="190" cy="250" rx="45" ry="53" fill="${G}"/>
        <ellipse cx="306" cy="246" rx="45" ry="53" fill="${G}"/>
        <path d="M154 252 C172 268 208 268 226 252 M270 248 C288 264 324 264 342 248" stroke="${INK}" stroke-width="8" fill="none" stroke-linecap="round"/>
      </g>
    </g>
    <g class="mouth">
      <path class="mouthShape" d="" fill="${MOUTH}"/>
      <g clip-path="url(#${id}-mouth)">
        <rect x="180" y="306" width="140" height="17" fill="${W}"/>
        <ellipse class="tongue" cx="252" cy="372" rx="36" ry="20" fill="${TONGUE}"/>
      </g>
      <path class="mouthLine" d="" fill="none" stroke="${INK}" stroke-width="${SW}" stroke-linejoin="round"/>
    </g>
  </g></g>
  ${arm(id + '-armF')}
</svg>`;

  // estado: { mouth 0..1, blink 0..1 (1 = abiertos), lookX, lookY, armF:{x,y,rot,glove,sx,sy}, armB:{...}, coinY, coinRot, bob }
  function setArm(g, sx, sy, a) {
    const ex = a.x, ey = a.y;
    const mx = (sx + ex) / 2 + (a.bend || 0), my = (sy + ey) / 2 + Math.abs(a.bend || 0) * .3;
    const d = `M${sx} ${sy} Q${mx} ${my} ${ex} ${ey}`;
    g.querySelector('.armOut').setAttribute('d', d); g.querySelector('.armIn').setAttribute('d', d);
    const gl = g.querySelector('.glove');
    gl.setAttribute('transform', `translate(${ex} ${ey}) rotate(${a.rot}) scale(${(a.flip ? -1 : 1) * 1.32} 1.32)`);
    for (const c of gl.children) c.style.display = c.dataset.g === a.glove ? '' : 'none';
  }
  window.poseSoma = function (svg, s) {
    const id = svg.id, q = (sel) => svg.querySelector(sel);
    const o = Math.max(0, Math.min(1, s.mouth));
    // Boca abierta en "D": la parte inferior baja con la voz; en reposo queda una sonrisa abierta pequeña.
    const top = 308, bottom = 330 + 52 * o, w = 52 + 8 * o;
    const d = `M${250 - w} ${top - 2} Q250 ${top + 10} ${250 + w} ${top - 2} C${250 + w - 2} ${bottom - 12} ${262} ${bottom} 250 ${bottom} C${238} ${bottom} ${250 - w + 2} ${bottom - 12} ${250 - w} ${top - 2} Z`;
    q('.mouthShape').setAttribute('d', d); q('.mouthLine').setAttribute('d', d); q(`#${id}-mouth path`).setAttribute('d', d);
    q('.tongue').setAttribute('cy', bottom - 6); q('.tongue').setAttribute('ry', 10 + 12 * o);
    q('.lids').setAttribute('opacity', s.blink < .5 ? 1 : 0);
    q('.pupils').setAttribute('transform', `translate(${s.lookX || 0} ${s.lookY || 0})`);
    for (const b of svg.querySelectorAll('.brow')) b.setAttribute('transform', `translate(0 ${-(s.brow || 0)})`);
    q('.coinIn').setAttribute('transform', `translate(0 ${s.coinY || 0}) rotate(${s.coinRot || 0} 262 132)`);
    setArm(q(`#${id}-armF`), 112, 330, s.armF);
    setArm(q(`#${id}-armB`), 390, 330, s.armB);
  };

  // Poses base (coordenadas del lienzo 500×620).
  window.SOMA_POSES = {
    idle: { armF: { x: 86, y: 430, rot: 200, glove: 'fist', bend: -18 }, armB: { x: 414, y: 430, rot: 160, glove: 'fist', bend: 18, flip: true } },
    wave: { armF: { x: 86, y: 430, rot: 200, glove: 'fist', bend: -18 }, armB: { x: 452, y: 210, rot: 18, glove: 'open', bend: 22, flip: true } },
    thumb: { armF: { x: 62, y: 300, rot: -8, glove: 'thumb', bend: -16 }, armB: { x: 414, y: 430, rot: 160, glove: 'fist', bend: 18, flip: true } },
    point: { armF: { x: 86, y: 430, rot: 200, glove: 'fist', bend: -18 }, armB: { x: 440, y: 268, rot: 48, glove: 'point', bend: 10, flip: true } },
  };
})();
