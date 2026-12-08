#!/usr/bin/env node
// Convierte la salida de measure.mjs (--out) en una tabla Markdown. Con --compare, una fila
// por ruta con base → cambio. Ver docs/rendimiento.md.
//
//   node scripts/perf/report.mjs resultado.json [--metrics lcp,fcp,tbt,js,total,idle]

import { readFileSync } from 'node:fs';

const [file, ...rest] = process.argv.slice(2);
if (!file) { console.error('Uso: report.mjs resultado.json [--metrics lcp,tbt,js]'); process.exit(2); }
const metricsArg = rest[rest.indexOf('--metrics') + 1];
const wanted = (rest.includes('--metrics') ? metricsArg : 'lcp,fcp,tbt,cls,js,total,api,idle').split(',');
const data = JSON.parse(readFileSync(file, 'utf8'));

const COLS = {
  ttfb: ['TTFB ms', (r) => Math.round(r.ttfb)],
  fcp: ['FCP ms', (r) => Math.round(r.fcp)],
  lcp: ['LCP ms', (r) => Math.round(r.lcp)],
  tbt: ['TBT ms', (r) => Math.round(r.tbt)],
  cls: ['CLS', (r) => r.cls.toFixed(3)],
  js: ['JS KB', (r) => Math.round((r.kinds.js?.bytes || 0) / 1024)],
  total: ['Total KB', (r) => Math.round(r.bytes / 1024)],
  api: ['/api', (r) => r.apiCount],
  idle: ['Reposo ms/10 s', (r) => r.idleTaskMs],
};
const cols = wanted.filter((k) => COLS[k]);
const compare = Boolean(data.compare);
console.log(`Perfil ${data.profile}${data.warm ? ' (visita repetida)' : ''}, ${data.runs} corridas (mediana)${compare ? ', base → cambio' : ''}. ${data.date.slice(0, 10)}.\n`);
console.log(`| Ruta | ${cols.map((k) => COLS[k][0]).join(' | ')} |`);
console.log(`| --- | ${cols.map(() => '---:').join(' | ')} |`);
for (const r of data.results) {
  const cells = cols.map((k) => {
    const a = COLS[k][1](r);
    if (!compare || !r.compare) return String(a);
    const b = COLS[k][1](r.compare);
    return String(a) === String(b) ? String(a) : `${a} → **${b}**`;
  });
  console.log(`| \`${r.path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, ':id')}\` | ${cells.join(' | ')} |`);
}
