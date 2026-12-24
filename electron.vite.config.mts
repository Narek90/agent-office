import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {
    build: { rolldownOptions: { input: { index: resolve('src/main/index.ts') } } },
  },
  preload: {
    build: { rolldownOptions: { input: { index: resolve('src/preload/index.ts') } } },
  },
  renderer: {
    root: 'src/ui',
    plugins: [react()],
    build: {
      outDir: resolve('out/renderer'),
      // The CSP forbids data: fonts, so every asset stays a separate file.
      assetsInlineLimit: 0,
      rolldownOptions: { input: { index: resolve('src/ui/index.html') } },
    },
  },
});
