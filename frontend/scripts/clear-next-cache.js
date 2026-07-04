// Borra el contenido de .next/cache sin intentar remover el directorio
// (Nixpacks monta .next/cache como Docker cache volume — rm -rf falla sobre el mount point)
const { execSync } = require('child_process');
const path = require('path');
const cacheDir = path.join(process.cwd(), '.next', 'cache');
try {
  execSync(`find "${cacheDir}" -mindepth 1 -delete`, { stdio: 'pipe' });
  console.log('Cache limpiado.');
} catch (_) {
  console.log('Cache no existe o no fue posible limpiar, continuando...');
}
