import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const distDir = path.join(projectRoot, 'dist');

await build({
  entryPoints: [path.join(projectRoot, 'src', 'main.ts')],
  outfile: path.join(distDir, 'main.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  target: 'node22'
});

await build({
  entryPoints: [path.join(projectRoot, 'src', 'preload.ts')],
  outfile: path.join(distDir, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  target: 'node22'
});
