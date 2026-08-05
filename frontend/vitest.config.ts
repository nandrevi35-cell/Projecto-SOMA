import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

// Runner de tests del frontend. Cubre las funciones puras de dinero (financialUtils,
// memberFinance, paymentAllocation) -- las que si divergen del backend muestran
// multas/saldos equivocados -- y, con RTL, componentes que declaren
// `// @vitest-environment jsdom` en su cabecera. El entorno default es `node` (rápido);
// solo los tests de componente pagan el costo de jsdom, por archivo.
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    // globals: true habilita el afterEach global que React Testing Library usa para
    // limpiar el DOM entre tests (sin esto, cada render se acumula y rompe getByRole).
    // Los tests existentes igual importan explícito desde 'vitest', sigue funcionando.
    globals: true,
    environment: 'node',
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    setupFiles: ['./vitest.setup.ts'],
  },
});
