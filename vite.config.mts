import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// file:// pages cannot load module scripts marked crossorigin
const noCrossorigin = (): Plugin => ({
  name: 'no-crossorigin',
  transformIndexHtml: (html) => html.replace(/ crossorigin/g, ''),
});

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react(), noCrossorigin()],
  build: {
    outDir: '../../out/renderer',
    emptyOutDir: true,
    target: 'chrome140',
    chunkSizeWarningLimit: 2000,
    modulePreload: false,
  },
  test: {
    root: '.',
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
} as any);
