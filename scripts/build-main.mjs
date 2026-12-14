// Bundle the Electron main and preload processes with esbuild.
import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: false,
  minify: true,
  legalComments: 'none',
  logLevel: 'info',
};

await build({
  ...common,
  entryPoints: ['src/main/main.ts'],
  outfile: 'out/main/main.js',
  external: ['electron', 'pdfjs-dist', 'exceljs', 'electron-updater', 'electron-log', 'lib-fints'],
});

await build({
  ...common,
  entryPoints: ['src/preload/preload.ts'],
  outfile: 'out/preload/preload.js',
  external: ['electron'],
});
