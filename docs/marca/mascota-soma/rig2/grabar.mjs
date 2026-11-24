// Graba la demo animada (demo.html?modo=reel) cuadro a cuadro con Chrome sin ventana y la codifica con ffmpeg.
// Uso: node grabar.mjs [salida.mp4]   (necesita el servidor estático: python3 -m http.server 8765 --directory docs)
// Variables: URL, FPS (30), CHROME (ruta del navegador), PORT (9555).
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const OUT = process.argv[2] || join(import.meta.dirname, 'work', 'soma-demo.mp4');
const URL = process.env.URL || 'http://127.0.0.1:8765/marca/mascota-soma/rig2/demo.html?modo=reel';
const FPS = Number(process.env.FPS || 30), PORT = Number(process.env.PORT || 9555);
const CHROME = process.env.CHROME || '/usr/bin/google-chrome-stable';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/soma-grabar-${PORT}`, '--no-first-run',
  '--disable-extensions', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore' });
let list;
for (let i = 0; i < 40 && !list; i++) { await sleep(300); list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => null); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const cdp = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, (m) => (m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'js'); return r.result.value; };
try {
  await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1080, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: URL });
  await sleep(1500);
  await js('window.ready');
  const total = await js('window.TOTAL');
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', OUT], { stdio: ['pipe', 'inherit', 'inherit'] });
  const frames = Math.ceil(total * FPS), t0 = Date.now();
  for (let n = 0; n < frames; n++) {
    await js(`render(${n / FPS})`);
    const { data } = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 93, optimizeForSpeed: true });
    if (!ff.stdin.write(Buffer.from(data, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
  }
  ff.stdin.end(); await new Promise((r) => ff.on('close', r));
  console.log(`listo: ${frames} cuadros en ${Math.round((Date.now() - t0) / 1000)} s → ${OUT}`);
} catch (e) { console.error('ERROR', e.message); process.exitCode = 1; }
finally { ws.close(); chrome.kill(); }
