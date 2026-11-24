// Paso 3 del rig: calca con VTracer (binding de Node) los PNG aplanados → work/*.svg.
// Necesita: npm i @neplex/vectorizer  (en esta carpeta o en una superior). Uso: node calcar.mjs
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { vectorize, ColorMode, Hierarchical, PathSimplifyMode } from '@neplex/vectorizer';

const WORK = join(import.meta.dirname, 'work');
// Mismos parámetros que build_soma.py (pulgar oficial).
const color = { colorMode: ColorMode.Color, hierarchical: Hierarchical.Cutout, mode: PathSimplifyMode.Spline, filterSpeckle: 18,
  colorPrecision: 8, layerDifference: 2, cornerThreshold: 110, lengthThreshold: 10, maxIterations: 10, spliceThreshold: 45, pathPrecision: 1 };
const binary = { ...color, colorMode: ColorMode.Binary, filterSpeckle: 40 };
for (const f of readdirSync(WORK).filter((f) => f.endsWith('-plano.png') || f.endsWith('-silueta.png'))) {
  const svg = await vectorize(readFileSync(join(WORK, f)), f.endsWith('-silueta.png') ? binary : color);
  writeFileSync(join(WORK, f.replace('.png', '.svg')), svg);
  console.log('calcado', f, Math.round(svg.length / 1024), 'KB');
}
