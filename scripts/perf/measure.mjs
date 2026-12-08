#!/usr/bin/env node
// Mide el rendimiento de carga de las rutas de SOMA con Chrome sin cabeza (protocolo DevTools,
// sin dependencias: Node ≥22 trae WebSocket). Ver docs/rendimiento.md.
//
//   node scripts/perf/measure.mjs --base http://localhost:3200 --routes scripts/perf/routes.json \
//        --profile mobile --runs 5 [--warm] [--only publico] [--out resultado.json]
//
// Perfiles: «mobile» = 375×812, CPU 4× más lenta, red 4G lenta (150 ms RTT, 1,6 Mb/s);
// «desktop» = 1440×900, sin freno de CPU, 40 ms RTT, 10 Mb/s.
// Cada corrida abre un contexto de navegador nuevo (caché vacía). Con --warm la ruta se
// carga dos veces en el mismo contexto y se mide la segunda (visita repetida: caché HTTP y
// service worker, lo que vive un socio que abre la app instalada todos los días).
//
// Rutas con sesión: cada grupo de routes.json puede pedir `"login": "admin" | "member"`.
// Las credenciales salen de variables de entorno (PERF_ADMIN_USER/PERF_ADMIN_PASS,
// PERF_MEMBER_CEDULA/PERF_MEMBER_PASS) y SOLO se usan contra un servidor local: el script se
// niega a iniciar sesión fuera de localhost.

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = parseArgs(process.argv.slice(2));
const BASE = (args.base || 'http://localhost:3200').replace(/\/$/, '');
// --compare URL: segundo servidor (el cambio). Cada corrida mide base y cambio alternados,
// así el ruido de la máquina cae igual sobre los dos.
const COMPARE = args.compare ? String(args.compare).replace(/\/$/, '') : null;
const RUNS = Number(args.runs || 3);
const PROFILE = args.profile || 'mobile';
const WARM = Boolean(args.warm);
const CHROME = args.chrome || process.env.CHROME_BIN || 'google-chrome-stable';
const SETTLE_MS = Number(args.settle || 3000);
const IDLE_MS = Number(args.idle ?? 10000);
const MAX_WAIT_MS = Number(args['max-wait'] || 12000);

const PROFILES = {
  mobile: {
    width: 375, height: 812, dpr: 2, mobile: true, cpu: 4,
    net: { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
    ua: 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  },
  desktop: {
    width: 1440, height: 900, dpr: 1, mobile: false, cpu: 1,
    net: { latency: 40, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 },
    ua: null,
  },
};

// Se inyecta antes de que cargue la página: junta LCP, CLS, tareas largas y FCP.
const OBSERVER = `(() => {
  const p = window.__perf = { lcp: 0, lcpEl: '', cls: 0, longTasks: [], fcp: 0 };
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) { p.lcp = e.startTime; p.lcpEl = (e.element && (e.element.tagName + (e.element.className && typeof e.element.className === 'string' ? '.' + e.element.className.split(' ').slice(0,2).join('.') : ''))) || e.url || ''; } }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) p.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) p.longTasks.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') p.fcp = e.startTime; }).observe({ type: 'paint', buffered: true }); } catch {}
})();`;

main().catch((e) => { console.error(e); process.exit(1); });

async function main() {
  const routesFile = JSON.parse(readFileSync(args.routes || new URL('./routes.json', import.meta.url), 'utf8'));
  const groups = routesFile.groups.filter((g) => !args.only || args.only.split(',').includes(g.name));
  const profile = PROFILES[PROFILE];
  if (!profile) throw new Error(`Perfil desconocido: ${PROFILE}`);

  const userDir = mkdtempSync(join(tmpdir(), 'soma-perf-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-background-networking', '--disable-component-update', '--mute-audio',
  ], { stdio: 'ignore' });
  try {
    const wsUrl = await waitForBrowser(port);
    const browser = await connect(wsUrl);
    const results = [];
    for (const group of groups) {
      const session = group.login ? await login(group.login, BASE) : null;
      // Un solo ingreso: la sesión es única por cuenta (un segundo ingreso cerraría el primero),
      // y los dos servidores locales comparten el mismo backend.
      const compareSession = session;
      for (const route of group.routes) {
        const path = expand(typeof route === 'string' ? route : route.path);
        const runs = [];
        const compareRuns = [];
        for (let i = 0; i < RUNS; i++) {
          runs.push(await measure(browser, profile, BASE, path, session));
          if (COMPARE) compareRuns.push(await measure(browser, profile, COMPARE, path, compareSession));
        }
        const summary = summarize(path, group.name, runs);
        summary.budgetKB = typeof route === 'object' ? route.budgetKB ?? null : null;
        results.push(summary);
        printRow(summary, COMPARE ? 'base  ' : '');
        if (COMPARE) {
          const other = summarize(path, group.name, compareRuns);
          summary.compare = other;
          printRow(other, 'cambio');
        }
      }
    }
    if (args.out) writeFileSync(args.out, JSON.stringify({ base: BASE, compare: COMPARE, profile: PROFILE, warm: WARM, runs: RUNS, date: new Date().toISOString(), results }, null, 2));
    browser.close();
  } finally {
    chrome.kill('SIGKILL');
    try { rmSync(userDir, { recursive: true, force: true }); } catch { /* Chrome puede tardar en soltar archivos. */ }
  }
}

async function measure(browser, profile, base, path, session) {
  const { browserContextId } = await browser.send('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const page = browser.session(sessionId);
  try {
    await page.send('Page.enable');
    await page.send('Network.enable');
    await page.send('Runtime.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { width: profile.width, height: profile.height, deviceScaleFactor: profile.dpr, mobile: profile.mobile });
    if (profile.ua) await page.send('Emulation.setUserAgentOverride', { userAgent: profile.ua });
    if (profile.mobile) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: OBSERVER });
    if (session) {
      const host = new URL(base).hostname;
      await page.send('Network.setCookie', { name: 'soma_session', value: session.cookie, domain: host, path: '/', httpOnly: true });
      if (session.storedUser) {
        await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('soma_user', ${JSON.stringify(JSON.stringify(session.storedUser))})}catch{}` });
      }
    }
    const url = base + path;
    if (WARM) {
      await page.send('Network.emulateNetworkConditions', { offline: false, ...profile.net });
      await load(page, url);
      await sleep(1500);
    }
    await page.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
    await page.send('Network.emulateNetworkConditions', { offline: false, ...profile.net });
    const net = trackNetwork(page);
    const t0 = Date.now();
    await load(page, url);
    await net.quiet(SETTLE_MS, MAX_WAIT_MS);
    const loadMs = Date.now() - t0;
    const { result } = await page.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => { const n = performance.getEntriesByType('navigation')[0] || {}; const p = window.__perf || {};
        const fcp = p.fcp || 0; const tbt = (p.longTasks||[]).filter(([s]) => s >= fcp).reduce((a,[,d]) => a + Math.max(0, d - 50), 0);
        return { ttfb: n.responseStart || 0, fcp, lcp: p.lcp || 0, lcpEl: p.lcpEl || '', cls: p.cls || 0, tbt, longTasks: (p.longTasks||[]).length,
          domContentLoaded: n.domContentLoadedEventEnd || 0, finalUrl: location.pathname, sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller) }; })()`,
    });
    net.stop();
    // CPU en reposo: cuánto trabaja el hilo principal en IDLE_MS sin que nadie toque nada
    // (relojes, polling, re-render). Con la CPU frenada, es tiempo que una interacción esperaría.
    if (!IDLE_MS) return { ...result.value, loadMs, idleTaskMs: 0, idleScriptMs: 0, ...net.totals() };
    await page.send('Performance.enable');
    const busy = async () => Object.fromEntries((await page.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const before = await busy();
    await sleep(IDLE_MS);
    const after = await busy();
    const idleTaskMs = Math.round((after.TaskDuration - before.TaskDuration) * 1000);
    const idleScriptMs = Math.round((after.ScriptDuration - before.ScriptDuration) * 1000);
    return { ...result.value, loadMs, idleTaskMs, idleScriptMs, ...net.totals() };
  } finally {
    await browser.send('Target.closeTarget', { targetId }).catch(() => {});
    await browser.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}

function trackNetwork(page) {
  const reqs = new Map();
  let last = Date.now();
  let inflight = 0;
  const off = [
    page.on('Network.requestWillBeSent', (e) => { if (!reqs.has(e.requestId)) inflight++; reqs.set(e.requestId, { url: e.request.url, type: e.type, bytes: 0, decoded: 0, fromCache: false, status: 0 }); last = Date.now(); }),
    page.on('Network.responseReceived', (e) => { const r = reqs.get(e.requestId); if (r) { r.type = e.type; r.status = e.response.status; r.fromCache = e.response.fromDiskCache || e.response.fromServiceWorker || e.response.fromPrefetchCache; r.mime = e.response.mimeType; } }),
    page.on('Network.dataReceived', (e) => { const r = reqs.get(e.requestId); if (r) r.decoded += e.dataLength; }),
    page.on('Network.loadingFinished', (e) => { const r = reqs.get(e.requestId); if (r) { r.bytes = e.encodedDataLength; inflight = Math.max(0, inflight - 1); } last = Date.now(); }),
    page.on('Network.loadingFailed', (e) => { inflight = Math.max(0, inflight - 1); last = Date.now(); reqs.get(e.requestId) && (reqs.get(e.requestId).failed = true); }),
  ];
  return {
    async quiet(ms, max) { const start = Date.now(); while (Date.now() - start < max) { if (inflight <= 0 && Date.now() - last >= ms) return; await sleep(200); } },
    stop() { off.forEach((f) => f()); },
    totals() {
      const by = {};
      let bytes = 0; let count = 0; let decodedJs = 0; let apiCount = 0;
      const api = [];
      for (const r of reqs.values()) {
        if (r.url.startsWith('data:')) continue;
        count++; bytes += r.bytes;
        const kind = kindOf(r);
        by[kind] = by[kind] || { count: 0, bytes: 0 };
        by[kind].count++; by[kind].bytes += r.bytes;
        if (kind === 'js') decodedJs += r.decoded;
        if (kind === 'api') { apiCount++; api.push({ path: new URL(r.url).pathname, bytes: r.bytes, decoded: r.decoded }); }
      }
      return { requests: count, bytes, byKind: by, decodedJs, apiCount, api };
    },
  };
}

function kindOf(r) {
  const u = r.url;
  if (r.type === 'Document') return 'html';
  if (u.includes('/api/')) return 'api';
  if (r.type === 'Script' || /\.m?js(\?|$)/.test(u)) return 'js';
  if (r.type === 'Stylesheet' || /\.css(\?|$)/.test(u)) return 'css';
  if (r.type === 'Font' || /\.(woff2?|ttf|otf)(\?|$)/.test(u)) return 'font';
  if (r.type === 'Image' || /\.(png|jpe?g|webp|avif|svg|gif|ico)(\?|$)/.test(u)) return 'img';
  if (r.type === 'Media') return 'media';
  return 'other';
}

async function load(page, url) {
  const loaded = page.once('Page.loadEventFired', 30000);
  await page.send('Page.navigate', { url });
  await loaded.catch(() => {});
}

async function login(kind, base) {
  const host = new URL(base).hostname;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(host) && !host.endsWith('.localhost')) {
    throw new Error('Solo se inicia sesión contra un servidor local. En producción se miden solo las páginas públicas.');
  }
  const identifier = kind === 'admin' ? process.env.PERF_ADMIN_USER : process.env.PERF_MEMBER_CEDULA;
  const password = kind === 'admin' ? process.env.PERF_ADMIN_PASS : process.env.PERF_MEMBER_PASS;
  if (!identifier || !password) throw new Error(`Faltan las credenciales de prueba para «${kind}» (ver docs/rendimiento.md)`);
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier, password }) });
  const body = await res.json().catch(() => ({}));
  const raw = res.headers.getSetCookie().find((c) => c.startsWith('soma_session='));
  if (!res.ok || !raw) throw new Error(`No se pudo iniciar sesión como ${kind}: ${res.status}`);
  const cookie = decodeURIComponent(raw.split(';')[0].slice('soma_session='.length));
  return { cookie: encodeURIComponent(cookie), storedUser: body.user || null };
}

function summarize(path, group, runs) {
  const med = (k) => median(runs.map((r) => r[k]));
  const kinds = {};
  for (const k of ['html', 'js', 'css', 'font', 'img', 'api', 'media', 'other']) {
    const vals = runs.map((r) => r.byKind[k]?.bytes || 0);
    const counts = runs.map((r) => r.byKind[k]?.count || 0);
    if (vals.some(Boolean)) kinds[k] = { bytes: median(vals), count: median(counts) };
  }
  return {
    group, path, finalUrl: runs[0].finalUrl, runs: runs.length,
    ttfb: med('ttfb'), fcp: med('fcp'), lcp: med('lcp'), lcpEl: runs[runs.length - 1].lcpEl,
    cls: Number(median(runs.map((r) => r.cls)).toFixed(3)), tbt: med('tbt'),
    requests: med('requests'), idleTaskMs: med('idleTaskMs'), idleScriptMs: med('idleScriptMs'), bytes: med('bytes'), decodedJs: med('decodedJs'), apiCount: med('apiCount'),
    kinds, api: runs[runs.length - 1].api, sw: runs[runs.length - 1].sw,
    spread: { lcpMin: Math.min(...runs.map((r) => r.lcp)), lcpMax: Math.max(...runs.map((r) => r.lcp)) },
  };
}

function printRow(s, label = '') {
  const kb = (b) => (b / 1024).toFixed(0);
  console.log([
    label ? `${label} ${s.path}`.padEnd(48) : s.path.padEnd(42), `TTFB ${s.ttfb.toFixed(0).padStart(5)}`, `FCP ${s.fcp.toFixed(0).padStart(5)}`,
    `LCP ${s.lcp.toFixed(0).padStart(5)}`, `CLS ${s.cls.toFixed(3)}`, `TBT ${s.tbt.toFixed(0).padStart(4)}`,
    `req ${String(s.requests).padStart(3)}`, `total ${kb(s.bytes).padStart(4)}KB`, `JS ${kb(s.kinds.js?.bytes || 0).padStart(4)}KB (${kb(s.decodedJs)} sin comprimir)`,
    `api ${s.apiCount}`, `reposo ${s.idleTaskMs}ms/${IDLE_MS / 1000}s`, s.finalUrl !== s.path.split('?')[0] ? `→ ${s.finalUrl}` : '',
  ].join('  '));
}

function expand(p) { return p.replace(/\$\{(\w+)\}/g, (_, k) => { if (!process.env[k]) throw new Error(`Falta la variable ${k} para la ruta ${p}`); return process.env[k]; }); }
function median(xs) { const a = [...xs].sort((x, y) => x - y); const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function parseArgs(argv) { const o = {}; for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith('--')) { const k = argv[i].slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; o[k] = v; } } return o; }

async function waitForBrowser(port) {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/version`); if (r.ok) return (await r.json()).webSocketDebuggerUrl; } catch { /* todavía arrancando */ }
    await sleep(100);
  }
  throw new Error('Chrome no arrancó');
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const listeners = new Set();
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && pending.has(msg.id)) { const { res, rej } = pending.get(msg.id); pending.delete(msg.id); msg.error ? rej(new Error(msg.error.message)) : res(msg.result); return; }
      for (const l of listeners) l(msg);
    };
    ws.onerror = reject;
    const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
    const on = (sessionId) => (method, fn) => { const l = (m) => { if (m.method === method && m.sessionId === sessionId) fn(m.params); }; listeners.add(l); return () => listeners.delete(l); };
    const api = {
      send: (m, p) => send(m, p),
      close: () => ws.close(),
      session: (sid) => {
        const sOn = on(sid);
        return {
          send: (m, p) => send(m, p, sid),
          on: sOn,
          once: (method, timeout) => new Promise((res, rej) => { const t = setTimeout(() => { off(); rej(new Error(`timeout ${method}`)); }, timeout); const off = sOn(method, (p) => { clearTimeout(t); off(); res(p); }); }),
        };
      },
    };
    ws.onopen = () => resolve(api);
  });
}
