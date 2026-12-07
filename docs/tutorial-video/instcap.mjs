// Captura las ilustraciones del video "Instala SOMA" (instalar.html) a shots/il-<variante>.png y la
// posición de cada [data-hl] (para los resaltados) en shots/rects-il.json. Uso: node instcap.mjs
// (después de capture.mjs con ONLY=instalar: las ilustraciones usan esas capturas de fondo)
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const OUT = join(import.meta.dirname, 'shots');
mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:3100';
// Navegador sin ventana: CHROME=ruta lo fija; si no, Edge en Windows y Chrome en Linux/macOS.
const EDGE = process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : '/usr/bin/google-chrome-stable');
const RECTS = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=9335', `--user-data-dir=${join(import.meta.dirname, 'edge-profile')}`,
  '--no-first-run', '--disable-extensions', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
let version;
for (let i = 0; i < 40 && !version; i++) { await sleep(500); version = await fetch('http://127.0.0.1:9335/json/list').then((r) => r.json()).catch(() => null); }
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
  const url = pathToFileURL(join(import.meta.dirname, 'instalar.html')).href + '?v=';
  const rects = {};
  for (const v of ['chromeLogin', 'chromePrompt', 'chromeMenu', 'safariPage', 'safariShare', 'iosAdd', 'homeAndroid', 'homeIos', 'appOpen']) {
    await cdp('Page.navigate', { url: url + v }); await sleep(1200);
    rects['il-' + v] = await js(`Object.fromEntries([...document.querySelectorAll('[data-hl]')].map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.hl, [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]]; }))`);
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(OUT, 'il-' + v + '.png'), Buffer.from(data, 'base64'));
  }
  writeFileSync(join(OUT, 'rects-il.json'), JSON.stringify(rects));
  console.log(JSON.stringify(rects));
} catch (e) { console.error('ERROR', e.message); }
finally { ws.close(); edge.kill(); }
