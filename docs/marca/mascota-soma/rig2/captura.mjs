// Captura una página a PNG con Chrome sin ventana (página completa). Uso: node captura.mjs URL salida.png [ancho] [alto]
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const [URL, OUT, Wd = '1500', Hd = '1000'] = process.argv.slice(2);
const PORT = Number(process.env.PORT || 9556), CHROME = process.env.CHROME || '/usr/bin/google-chrome-stable';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/soma-captura-${PORT}`, '--no-first-run',
  '--disable-extensions', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore' });
let list;
for (let i = 0; i < 40 && !list; i++) { await sleep(300); list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => null); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const cdp = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, (m) => (m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id: i, method, params })); });
try {
  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: +Wd, height: +Hd, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: URL });
  await sleep(3500);
  const { data } = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(OUT, Buffer.from(data, 'base64'));
  // Rectángulos de cada figura (.cell) para recortar caras después: OUT.json
  const r = await cdp('Runtime.evaluate', { expression: "JSON.stringify([...document.querySelectorAll('.cell')].map((c) => { const b = c.getBoundingClientRect(); return [b.left + scrollX, b.top + scrollY, b.width, b.height]; }))", returnByValue: true });
  writeFileSync(OUT + '.json', r.result.value);
  console.log('captura', OUT);
} catch (e) { console.error('ERROR', e.message); process.exitCode = 1; }
finally { ws.close(); chrome.kill(); }
