import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const workspaceRoot = process.cwd();
const electronBinaryPath = path.join(workspaceRoot, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function runInstallElectron() {
  const command = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const env = {
    ...process.env,
    ELECTRON_MIRROR: process.env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/'
  };

  await new Promise((resolve, reject) => {
    const child = spawn(command, ['install-electron', '--no'], {
      cwd: workspaceRoot,
      stdio: 'inherit',
      env
    });

    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`install-electron exited with code ${code}`));
    });

    child.on('error', reject);
  });
}

if (!(await exists(electronBinaryPath))) {
  console.log('[postinstall] Electron binary missing, downloading with install-electron...');
  await runInstallElectron();
}
