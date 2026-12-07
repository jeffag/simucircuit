import { defineConfig } from 'vitest/config';

// Configuration Vite volontairement minimale : aucune dépendance d'exécution,
// chemins relatifs pour que le dossier html/ puisse être servi depuis n'importe où.
// La construction va dans html/ (même nom que /var/www/simucircuit/html sur le serveur CIEL) et est versionnée.
export default defineConfig({
  base: './',
  build: { outDir: 'html', emptyOutDir: true },
  server: { port: 5173, open: true },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
