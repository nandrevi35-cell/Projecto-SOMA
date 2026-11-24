// Captura las pantallas reales de SOMA (frontend local + backend simulado) con Edge sin ventana,
// a tamaño de celular. Uso: node --experimental-websocket capture.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = join(import.meta.dirname, 'shots');
mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:3100';
// Navegador sin ventana: CHROME=ruta lo fija; si no, Edge en Windows y Chrome en Linux/macOS.
const EDGE = process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : '/usr/bin/google-chrome-stable');
const RECTS = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${join(import.meta.dirname, 'edge-profile')}`,
  '--no-first-run', '--disable-extensions', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
let version;
for (let i = 0; i < 40 && !version; i++) { await sleep(500); version = await fetch('http://127.0.0.1:9333/json/list').then((r) => r.json()).catch(() => null); }
const page = version.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const cdp = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, (m) => (m.error ? reject(new Error(method + ': ' + m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'js error'); return r.result.value; };

await cdp('Page.enable'); await cdp('Runtime.enable');
await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });

const HIDE = `(() => { const s = document.createElement('style'); s.textContent = 'nextjs-portal,[data-nextjs-toast],#__next-build-watcher{display:none!important} *{caret-color:transparent!important}'; document.head.appendChild(s); })()`;
async function go(path) { await cdp('Page.navigate', { url: BASE + path }); await sleep(3500); await js(HIDE); await sleep(300); }
async function fill(selector, value) {
  await js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('no ' + ${JSON.stringify(selector)});
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('blur', { bubbles: true })); })()`);
  await sleep(250);
}
async function click(text) {
  await js(`(() => { const b = [...document.querySelectorAll('button,a')].find((x) => x.textContent.replace(/\\s+/g,' ').trim().includes(${JSON.stringify(text)}) && !x.disabled);
    if (!b) throw new Error('sin botón ' + ${JSON.stringify(text)}); b.click(); })()`);
  await sleep(1800);
}
async function shot(name, full = false) {
  await js('window.scrollTo(0,0); document.activeElement && document.activeElement.blur && document.activeElement.blur()'); await sleep(300);
  let params = { format: 'png' };
  if (full) {
    const h = await js('Math.ceil(document.documentElement.scrollHeight)');
    params = { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 390, height: Math.max(h, 844), scale: 1 } };
  }
  const els = await js(`[...document.querySelectorAll('button,a,input,label,h1,ul,li,p')].map((e) => { const r = e.getBoundingClientRect();
    return { tag: e.tagName, text: (e.textContent || e.placeholder || e.name || '').replace(/\s+/g, ' ').trim().slice(0, 60), name: e.name || '', x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) }; }).filter((e) => e.w > 0 && e.h > 0)`);
  RECTS[name] = els;
  const { data } = await cdp('Page.captureScreenshot', params);
  writeFileSync(join(OUT, name + '.png'), Buffer.from(data, 'base64'));
  console.log('shot', name, full ? '(full)' : '');
}

try {
  if (!process.env.ONLY) {
  await go('/'); await shot('home', true);
  await go('/login'); await shot('login', true);
  await go('/activar'); await shot('act1');
  await fill('input[inputmode="numeric"], input[name="cedula"], input', '1700000001'); await shot('act1b');
  await js(`document.querySelector('form') && document.querySelector('form').requestSubmit()`); await sleep(2000); await shot('act2');
  await fill('input', '482913'); await shot('act2b');
  await js(`document.querySelector('form').requestSubmit()`); await sleep(1500); await shot('act3');
  const pw = 'MiAhorro2026';
  await js(`(() => { const ins = [...document.querySelectorAll('input')]; window.__pw = ins.length; })()`);
  await fill('input:nth-of-type(1)', ''); // no-op de calentamiento
  await js(`(() => { const ins = [...document.querySelectorAll('input[type=password], input[type=text]')];
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(ins[0], '${pw}'); ins[0].dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(400); await shot('act3a');
  await js(`(() => { const ins = [...document.querySelectorAll('input[type=password], input[type=text]')];
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(ins[1], '${pw}'); ins[1].dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(400); await shot('act3b');
  await js(`document.querySelector('form').requestSubmit()`); await sleep(2000); await shot('act4');
  await go('/login?cedula=1700000001'); await shot('login2', true);

  }
  await go('/registro'); await shot('reg0', true);
  await fill('input[name="first_name"]', 'María');
  await fill('input[name="middle_name"]', 'José');
  await fill('input[name="last_name"]', 'Torres');
  await fill('input[name="second_last_name"]', 'Vera');
  const pick = async (index, text) => {
    await js(`(() => { const lab = [...document.querySelectorAll('label')].find((l) => l.textContent.includes('Fecha de Nacimiento'));
      const trig = lab.nextElementSibling.querySelectorAll(':scope > * > button')[${index}]; trig.click(); })()`); await sleep(500);
    if (text === '1990') await shot('reg-date');
    await js(`(() => { const lab = [...document.querySelectorAll('label')].find((l) => l.textContent.includes('Fecha de Nacimiento'));
      const opt = [...lab.nextElementSibling.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(text)}); if (!opt) throw new Error('sin opción ' + ${JSON.stringify(text)}); opt.click(); })()`); await sleep(400);
  };
  await pick(0, '14'); await pick(1, 'May'); await pick(2, '1990');
  await fill('input[name="cedula"]', '1700000019');
  await fill('input[name="password"]', 'MiAhorro2026');
  await fill('input[name="passwordConfirm"]', 'MiAhorro2026');
  await fill('input[name="telefono"]', '0991234547');
  await fill('input[name="email"]', 'maria.torres@correo.com');
  await shot('reg1', true);
  await click('Crear Mi Cuenta'); await sleep(1500); await shot('reg2');
  await fetch('http://localhost:3999/__verify'); await sleep(4500); await shot('reg3');
} catch (e) { console.error('ERROR', e.message); }
finally { writeFileSync(join(OUT, process.env.ONLY ? 'rects-reg.json' : 'rects.json'), JSON.stringify(RECTS, null, 1)); ws.close(); edge.kill(); }
