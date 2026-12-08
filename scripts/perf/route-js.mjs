#!/usr/bin/env node
// JavaScript inicial de cada página, leído del build de Next (sin navegador ni servidor).
// Ver docs/rendimiento.md.
//
//   node scripts/perf/route-js.mjs [--next frontend/.next] [--budgets scripts/perf/budgets.json]
//        [--json salida.json] [--check]
//
// Suma los archivos que el navegador descarga para pintar la página: los del arranque
// (`rootMainFiles`) más los de cada layout y de la página (`entryJSFiles` del manifiesto de
// componentes cliente). No cuenta lo que se carga después a pedido (next/dynamic, import()),
// que es justamente lo que conviene sacar del camino inicial.
// Con --check sale con error si una página pasa su presupuesto (KB comprimidos con gzip).

import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const here = fileURLToPath(new URL('.', import.meta.url));
const NEXT = args.next || join(here, '../../frontend/.next');
const BUDGETS = args.budgets || join(here, 'budgets.json');

if (!existsSync(join(NEXT, 'build-manifest.json'))) {
  console.error(`No hay build en ${NEXT}: corre antes \`npm run build\` en frontend/.`);
  process.exit(2);
}

const buildManifest = JSON.parse(readFileSync(join(NEXT, 'build-manifest.json'), 'utf8'));
const root = buildManifest.rootMainFiles || [];
const sizeCache = new Map();
function sizes(file) {
  if (!sizeCache.has(file)) {
    const buf = readFileSync(join(NEXT, file));
    sizeCache.set(file, { raw: buf.length, gz: gzipSync(buf, { level: 9 }).length });
  }
  return sizeCache.get(file);
}

const manifests = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name === 'page_client-reference-manifest.js') manifests.push(full);
  }
})(join(NEXT, 'server/app'));

const rows = [];
for (const file of manifests) {
  globalThis.__RSC_MANIFEST = {};
  // El manifiesto es un script que asigna globalThis.__RSC_MANIFEST[ruta].
  new Function(readFileSync(file, 'utf8'))();
  const [key, manifest] = Object.entries(globalThis.__RSC_MANIFEST)[0];
  const route = routeFrom(relative(join(NEXT, 'server/app'), file));
  if (route.startsWith('/_')) continue;
  const files = new Set(root);
  for (const [entry, chunks] of Object.entries(manifest.entryJSFiles || {})) {
    if (entry.includes('global-error')) continue;
    for (const c of chunks) files.add(c);
  }
  let raw = 0; let gz = 0;
  for (const f of files) { const s = sizes(f); raw += s.raw; gz += s.gz; }
  rows.push({ route, key, files: files.size, rawKB: kb(raw), gzKB: kb(gz) });
}
rows.sort((a, b) => b.gzKB - a.gzKB);

const budgets = existsSync(BUDGETS) ? JSON.parse(readFileSync(BUDGETS, 'utf8')).routes || {} : {};
const failures = [];
console.log('KB gzip  KB sin comprimir  archivos  presupuesto  ruta');
for (const r of rows) {
  const budget = budgets[r.route];
  const over = budget != null && r.gzKB > budget;
  if (over) failures.push(r);
  console.log(`${String(r.gzKB).padStart(7)}  ${String(r.rawKB).padStart(16)}  ${String(r.files).padStart(8)}  ${String(budget ?? '—').padStart(11)}  ${r.route}${over ? '  ← PASA EL PRESUPUESTO' : ''}`);
}
if (args.json) writeFileSync(args.json, JSON.stringify(rows, null, 2));
const missing = Object.keys(budgets).filter((r) => !rows.some((x) => x.route === r));
if (missing.length) console.log(`\nPresupuestos sin página en el build (¿ruta renombrada?): ${missing.join(', ')}`);
if (args.check && failures.length) {
  console.error(`\n${failures.length} página(s) pasan su presupuesto de JavaScript inicial. Si el aumento es a propósito, súbelo en scripts/perf/budgets.json y explica por qué en el PR.`);
  process.exit(1);
}

function routeFrom(rel) {
  const parts = rel.split(sep).slice(0, -1).filter((p) => !(p.startsWith('(') && p.endsWith(')')));
  return '/' + parts.join('/');
}
function kb(bytes) { return Math.round(bytes / 1024); }
