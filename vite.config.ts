import { defineConfig } from 'vitest/config';

// Configuration Vite volontairement minimale : aucune dépendance d'exécution,
// chemins relatifs pour que le dossier dist/ puisse être servi depuis n'importe où.
export default defineConfig({
  base: './',
  server: { port: 5173, open: true },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
