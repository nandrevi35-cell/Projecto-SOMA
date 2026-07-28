import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

// Runner de tests del frontend (antes no había ninguno). Enfocado en las funciones
// puras de dinero (financialUtils, memberFinance): son las que, si divergen del backend,
// muestran multas/saldos equivocados al miembro. No renderiza componentes.
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    environment: 'node',
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
});
