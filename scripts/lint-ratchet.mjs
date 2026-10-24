#!/usr/bin/env node
// Trinquete de lint: la deuda existente se tolera, pero no puede crecer.
//
// Corre ESLint (sin --fix) en el paquete del directorio actual, cuenta los problemas por
// regla y los compara con `lint-baseline.json` de ese paquete. Falla si CUALQUIER regla
// tiene más problemas que en la línea base; si alguna bajó, avisa para fijar la mejora con
// `--update`. Por regla y no por total, para que arreglar 5 `any` no permita sumar 5
// problemas de otro tipo.
//
// prettier/prettier se ignora: el backend nunca se formateó entero (~14 500 avisos de puro
// formato) y cualquier edición los movería. Formatear el backend es una tarea aparte.
//
// Uso (desde backend/ o frontend/):
//   node ../scripts/lint-ratchet.mjs            # comprobar (CI)
//   node ../scripts/lint-ratchet.mjs --update   # fijar la nueva línea base tras mejorar
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const IGNORED = new Set(['prettier/prettier']);
const cwd = process.cwd();
const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
const targets = pkg.name === 'backend' ? ['{src,apps,libs,test}/**/*.ts'] : ['.'];
const baselinePath = join(cwd, 'lint-baseline.json');

let output;
try {
  output = execFileSync(process.execPath, [join(cwd, 'node_modules/eslint/bin/eslint.js'), '--format', 'json', ...targets], {
    cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'],
  });
} catch (error) {
  // ESLint sale con 1 cuando hay errores de lint: es lo esperado, el JSON viene igual.
  if (error.status !== 1 || !error.stdout) throw error;
  output = error.stdout;
}

const counts = {};
for (const file of JSON.parse(output)) {
  for (const message of file.messages) {
    const rule = message.ruleId || 'fatal-parse-error';
    if (IGNORED.has(rule)) continue;
    counts[rule] = (counts[rule] || 0) + 1;
  }
}
const sorted = Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
const total = Object.values(sorted).reduce((sum, n) => sum + n, 0);

if (process.argv.includes('--update') || !existsSync(baselinePath)) {
  writeFileSync(baselinePath, JSON.stringify(sorted, null, 2) + '\n');
  console.log(`lint-baseline.json actualizado (${total} problemas, sin contar ${[...IGNORED].join(', ')}).`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
const worse = [];
const better = [];
for (const rule of new Set([...Object.keys(baseline), ...Object.keys(sorted)])) {
  const before = baseline[rule] || 0;
  const now = sorted[rule] || 0;
  if (now > before) worse.push(`  ${rule}: ${before} -> ${now} (+${now - before})`);
  else if (now < before) better.push(`  ${rule}: ${before} -> ${now}`);
}

if (worse.length) {
  console.error(`El lint empeoró respecto de lint-baseline.json:\n${worse.join('\n')}\n` +
    `Corrige los problemas nuevos (npx eslint <archivo> los muestra con su línea).`);
  process.exit(1);
}
console.log(`Lint sin problemas nuevos (${total} heredados).`);
if (better.length) {
  console.log(`Mejoró — fija la nueva línea base con \`node ../scripts/lint-ratchet.mjs --update\`:\n${better.join('\n')}`);
}
