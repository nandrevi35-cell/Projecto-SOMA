#!/usr/bin/env node
// Tiempo y tamaño de las llamadas a /api que hacen las pantallas, contra un servidor LOCAL
// (frontend de producción + backend local). Ver docs/rendimiento.md.
//
//   node scripts/perf/api-timing.mjs --base http://localhost:3200 [--runs 5] [--out api.json]
//
// Cada llamada se repite --runs veces en serie (mediana) y, aparte, se mide la ráfaga que
// dispara una pantalla (todas a la vez, como el navegador). Usa las mismas variables de
// entorno que measure.mjs (PERF_ADMIN_*, PERF_MEMBER_*, PERF_GROUP_SLUG…).

import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const BASE = (args.base || 'http://localhost:3200').replace(/\/$/, '');
const RUNS = Number(args.runs || 5);
const host = new URL(BASE).hostname;
if (!['localhost', '127.0.0.1'].includes(host)) throw new Error('Solo contra un servidor local.');

const env = (k) => { if (!process.env[k]) throw new Error(`Falta ${k}`); return process.env[k]; };

async function login(identifier, password) {
  const res = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier, password }) });
  const raw = res.headers.getSetCookie().find((c) => c.startsWith('soma_session='));
  const body = await res.json();
  if (!raw) throw new Error(`Ingreso fallido: ${res.status}`);
  return { cookie: raw.split(';')[0], user: body.user };
}

async function hit(cookie, path) {
  const t = performance.now();
  const res = await fetch(BASE + path, { headers: { cookie } });
  const buf = Buffer.from(await res.arrayBuffer());
  return { ms: performance.now() - t, status: res.status, bytes: buf.length, gz: gzipSync(buf).length };
}

async function screen(name, cookie, paths) {
  const rows = [];
  for (const path of paths) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await hit(cookie, path));
    const ms = median(runs.map((r) => r.ms));
    rows.push({ path, ms: Math.round(ms), status: runs[0].status, kb: Math.round(runs[0].bytes / 1024), gzKb: Math.round(runs[0].gz / 1024) });
  }
  const bursts = [];
  for (let i = 0; i < RUNS; i++) {
    const t = performance.now();
    await Promise.all(paths.map((p) => hit(cookie, p)));
    bursts.push(performance.now() - t);
  }
  const burst = Math.round(median(bursts));
  console.log(`\n${name} — ráfaga de ${paths.length} llamadas: ${burst} ms`);
  for (const r of rows) console.log(`  ${String(r.ms).padStart(5)} ms  ${String(r.kb).padStart(5)} KB (${String(r.gzKb).padStart(4)} gzip)  ${r.status}  ${r.path}`);
  return { name, burst, rows };
}

const median = (xs) => { const a = [...xs].sort((x, y) => x - y); const m = Math.floor(a.length / 2); return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

const out = [];
const slug = env('PERF_GROUP_SLUG');
const admin = await login(env('PERF_ADMIN_USER'), env('PERF_ADMIN_PASS'));
const group = await (await fetch(`${BASE}/api/admin/groups/${slug}`, { headers: { cookie: admin.cookie } })).json();
const year = Number(group.cycle_year);
const today = new Date();
const lastMonth = year < today.getFullYear() ? 12 : year > today.getFullYear() ? 1 : today.getMonth() + 1;
const months = Array.from({ length: lastMonth }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
out.push(await screen('Admin: abrir el grupo', admin.cookie, [
  `/api/admin/groups/${slug}`, `/api/admin/groups/${slug}/fees`,
  `/api/admin/loans/group/${group.id}`, `/api/admin/loans/liquidity/${group.id}`, `/api/admin/loan-requests/group/${group.id}`,
]));
out.push(await screen(`Admin: Reportes (métricas de ${months.length} meses)`, admin.cookie, months.map((m) => `/api/admin/charges/group/${group.id}/metrics/${m}`)));
out.push(await screen('Admin: Revisar Pagos', admin.cookie, ['/api/admin/receipt-review']));
if (process.env.PERF_PERSONAL_USER) out.push(await screen('Admin: gestión personal', admin.cookie, [`/api/admin/personal/${process.env.PERF_PERSONAL_USER}`]));

const member = await login(env('PERF_MEMBER_CEDULA'), env('PERF_MEMBER_PASS'));
out.push(await screen('Socio: Inicio', member.cookie, [
  `/api/user/groups/details/${slug}/summary?userId=${member.user.id}`, `/api/user/groups/${slug}/loan-requests`,
  `/api/user/groups/${slug}/loan-suggestions`, `/api/user/groups/${slug}/closeout`, `/api/user/groups/${slug}/failed-months`,
]));
out.push(await screen('Socio: Grupo', member.cookie, [`/api/user/groups/${slug}/member-view`]));
if (args.out) writeFileSync(args.out, JSON.stringify(out, null, 2));
