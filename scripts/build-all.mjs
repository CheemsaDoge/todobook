import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(__dirname, '..');

function runStep(label, command, args, cwd) {
  return new Promise((resolve, reject) => {
    console.log(`[build] ${label}`);

    const child = spawn(command, args, {
      cwd,
      stdio: 'inherit',
      env: process.env
    });

    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`${label} failed with code ${code ?? 'unknown'}`));
    });
  });
}

await runStep(
  'core',
  process.execPath,
  [path.join(workspaceRoot, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'],
  path.join(workspaceRoot, 'packages', 'core')
);

await runStep(
  'ui:typecheck',
  process.execPath,
  [path.join(workspaceRoot, 'node_modules', 'typescript', 'bin', 'tsc'), '-b'],
  path.join(workspaceRoot, 'apps', 'ui')
);

await runStep(
  'ui:build',
  process.execPath,
  [path.join(workspaceRoot, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'],
  path.join(workspaceRoot, 'apps', 'ui')
);

await runStep(
  'desktop-shell',
  process.execPath,
  [path.join(workspaceRoot, 'apps', 'desktop-shell', 'scripts', 'build.mjs')],
  workspaceRoot
);
