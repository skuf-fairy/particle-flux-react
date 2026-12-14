import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  resolve: { alias: [{ find: /^particle-flux-react$/, replacement: fileURLToPath(new URL('../dist/index.js', import.meta.url)) }] },
  optimizeDeps: { include: ['particle-flux'] },
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
  build: { outDir: '../.artifacts/client-sandbox', emptyOutDir: true },
});
