// Renderiza stage.html cuadro a cuadro con Edge sin ventana y lo codifica con ffmpeg junto a la narración.
// Prueba: VIDEO=registro TEST="3,25,40" node --experimental-websocket render.mjs   → test-<video>-<t>.jpg
// Completo: VIDEO=activar node --experimental-websocket render.mjs    → video-only.mp4 (o SEG)
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = import.meta.dirname;
const VIDEO = process.env.VIDEO || 'activar';   // activar | registro
const tl = JSON.parse(readFileSync(join(DIR, `timeline-${VIDEO}.json`), 'utf8'));
writeFileSync(join(DIR, `timeline-${VIDEO}.js`), 'window.TIMELINE = ' + JSON.stringify(tl) + ';');
const PORT = Number(process.env.PORT || 9334);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// CHROME=ruta lo fija; si no, Chrome en su ruta habitual de Windows o de Linux.
const EDGE = process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome-stable');
const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(DIR, 'edge-render-' + PORT)}`, '--no-first-run',
  '--disable-extensions', '--hide-scrollbars', '--allow-file-access-from-files', '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore' });
let list;
for (let i = 0; i < 40 && !list; i++) { await sleep(500); list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => null); }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const cdp = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, (m) => (m.error ? rej(new Error(method + ': ' + m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async (expr) => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'js'); return r.result.value; };

await cdp('Page.enable');
await cdp('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: 1, mobile: false });
await cdp('Page.navigate', { url: pathToFileURL(join(DIR, 'stage.html')).href + '?v=' + VIDEO });
await sleep(1500);
console.log('precargadas', await js('preload()'));

try {
  if (process.env.TEST) {
    for (const t of process.env.TEST.split(',').map(Number)) {
      await js(`render(${t})`); await sleep(120);
      const { data } = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
      writeFileSync(join(DIR, `test-${VIDEO}-${t}.jpg`), Buffer.from(data, 'base64'));
    }
  } else {
    const fps = tl.fps, frames = Math.ceil(tl.total * fps);
    const from = Number(process.env.START || 0), to = Math.min(frames, Number(process.env.END || frames));
    const out = join(DIR, process.env.SEG || 'video-only.mp4');
    const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-g', '60', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const t0 = Date.now(); const log = join(DIR, 'progress-' + PORT + '.txt');
    for (let n = from; n < to; n++) {
      await js(`render(${n / fps})`);
      const { data } = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 92, optimizeForSpeed: true });
      if (!ff.stdin.write(Buffer.from(data, 'base64'))) await new Promise((r) => ff.stdin.once('drain', r));
      if (n % 30 === 0) writeFileSync(log, `${n - from}/${to - from} ${Math.round((Date.now() - t0) / 1000)}s`);
    }
    ff.stdin.end();
    await new Promise((r) => ff.on('close', r));
    writeFileSync(log, `listo ${to - from}/${to - from} ${Math.round((Date.now() - t0) / 1000)}s`);
  }
} catch (e) { console.error('ERROR', e.message); }
finally { ws.close(); edge.kill(); }
