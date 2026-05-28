import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(__dirname, '..');
const uiDir = path.join(workspaceRoot, 'apps', 'ui');
const shellDir = path.join(workspaceRoot, 'apps', 'desktop-shell');
let shuttingDown = false;
let exitCode = 0;

function prefixStream(stream, label, target) {
  if (!stream) {
    return;
  }

  const reader = readline.createInterface({ input: stream });
  reader.on('line', (line) => {
    target.write(`[${label}] ${line}\n`);
  });
}

function spawnWorkspaceDev(label, cwd) {
  const npmExecPath = process.env.npm_execpath;
  const child = npmExecPath
    ? spawn(process.execPath, [npmExecPath, 'run', 'dev'], {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: process.env
      })
    : process.platform === 'win32'
      ? spawn('cmd.exe', ['/d', '/s', '/c', 'npm run dev'], {
          cwd,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: process.env
        })
      : spawn('npm', ['run', 'dev'], {
          cwd,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: process.env
        });

  prefixStream(child.stdout, label, process.stdout);
  prefixStream(child.stderr, label, process.stderr);
  return child;
}

function shutdown(children) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
}

async function cleanupWindowsDevProcesses() {
  if (process.platform !== 'win32') {
    return;
  }

  const cleanupScript = path.join(__dirname, 'dev-cleanup.ps1');

  await new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', cleanupScript, '-WorkspaceRoot', workspaceRoot], {
      cwd: workspaceRoot,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    prefixStream(child.stdout, 'dev-clean', process.stdout);
    prefixStream(child.stderr, 'dev-clean', process.stderr);

    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`cleanup failed with code ${code ?? 'unknown'}`));
    });
  });
}

await cleanupWindowsDevProcesses();

const ui = spawnWorkspaceDev('ui', uiDir);
const shell = spawnWorkspaceDev('shell', shellDir);
const children = [ui, shell];

for (const child of children) {
  child.on('exit', (code, signal) => {
    if (!shuttingDown && (code ?? 0) !== 0) {
      exitCode = code ?? 1;
      shutdown(children);
      return;
    }

    if (!shuttingDown && signal) {
      exitCode = 1;
      shutdown(children);
    }
  });
}

process.on('SIGINT', () => shutdown(children));
process.on('SIGTERM', () => shutdown(children));

await Promise.all(
  children.map(
    (child) =>
      new Promise((resolve) => {
        child.on('exit', () => resolve());
      })
  )
);

process.exit(exitCode);
