import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, context } from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const workspaceRoot = path.resolve(projectRoot, '..', '..');
const distDir = path.join(projectRoot, 'dist');
const mainEntry = path.join(projectRoot, 'src', 'main.ts');
const preloadEntry = path.join(projectRoot, 'src', 'preload.ts');
const require = createRequire(import.meta.url);
const electronBinary = require('electron');
const rendererUrl = process.env.TODOBOOK_RENDERER_URL ?? 'http://127.0.0.1:5173';

let child = null;
let started = false;

async function waitForRenderer(url, timeoutMs = 15000) {
  const startedAt = Date.now();
  console.log(`[shell-dev] waiting for renderer: ${url}`);

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url, { method: 'GET' });
      if (response.ok) {
        return;
      }
    } catch {
      // Wait for the renderer dev server to become reachable.
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`Renderer dev server did not become ready at ${url} within ${timeoutMs}ms`);
}

async function restartElectron() {
  await waitForRenderer(rendererUrl);
  console.log('[shell-dev] renderer ready, restarting electron');

  if (started && child) {
    console.log(`[shell-dev] stopping previous electron pid=${child.pid ?? 'unknown'}`);
    child.kill();
  }

  started = true;
  child = spawn(
    electronBinary,
    [path.join(distDir, 'main.cjs')],
    {
      cwd: workspaceRoot,
      stdio: 'inherit',
      env: {
        ...process.env,
        TODOBOOK_RENDERER_URL: rendererUrl
      }
    }
  );

  console.log(`[shell-dev] electron spawned pid=${child.pid ?? 'unknown'}`);
  child.on('error', (error) => {
    console.error(`[shell-dev] electron spawn error: ${error.message}`);
  });
  child.on('exit', (code, signal) => {
    console.log(`[shell-dev] electron exited code=${code ?? 'null'} signal=${signal ?? 'null'}`);
  });
}

await build({
  entryPoints: [preloadEntry],
  outfile: path.join(distDir, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  target: 'node22',
  logLevel: 'silent'
});

await build({
  entryPoints: [mainEntry],
  outfile: path.join(distDir, 'main.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  target: 'node22',
  logLevel: 'silent'
});

const preloadWatcher = await context({
  entryPoints: [preloadEntry],
  outfile: path.join(distDir, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  target: 'node22'
});

await preloadWatcher.watch();

const mainWatcher = await context({
  entryPoints: [mainEntry],
  outfile: path.join(distDir, 'main.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  sourcemap: true,
  external: ['electron'],
  target: 'node22',
  plugins: [
    {
      name: 'restart-electron',
      setup(buildApi) {
        buildApi.onEnd(async (result) => {
          if (result.errors.length === 0) {
            await restartElectron();
          }
        });
      }
    }
  ]
});

await mainWatcher.watch();

await restartElectron();

process.on('SIGINT', async () => {
  child?.kill();
  await Promise.all([preloadWatcher.dispose(), mainWatcher.dispose()]);
  process.exit(0);
});
