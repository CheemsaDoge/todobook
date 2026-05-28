import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(__dirname, '..');
const appName = 'TodoBook';
const rootPackage = JSON.parse(await fs.readFile(path.join(workspaceRoot, 'package.json'), 'utf8'));
const sqlJsPackage = JSON.parse(await fs.readFile(path.join(workspaceRoot, 'node_modules', 'sql.js', 'package.json'), 'utf8'));
const arch = process.arch === 'x64' ? 'x64' : process.arch;
const releaseName = `${appName}-${rootPackage.version}-win32-${arch}-portable`;
const releaseRoot = path.join(workspaceRoot, 'release');
const packageDir = path.join(releaseRoot, releaseName);
const appDir = path.join(packageDir, 'resources', 'app');
const zipPath = path.join(releaseRoot, `${releaseName}.zip`);
const latestManifestPath = path.join(releaseRoot, 'latest.json');
const updateBaseUrl = process.env.TODOBOOK_UPDATE_BASE_URL?.trim() ?? '';
const updateManifestUrl =
  process.env.TODOBOOK_UPDATE_MANIFEST_URL?.trim() ??
  (updateBaseUrl ? new URL('latest.json', updateBaseUrl.endsWith('/') ? updateBaseUrl : `${updateBaseUrl}/`).toString() : '');

function runStep(label, command, args, cwd = workspaceRoot) {
  return new Promise((resolve, reject) => {
    console.log(`[release] ${label}`);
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

async function assertFile(filePath, label) {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) {
      throw new Error(`${label} is not a file: ${filePath}`);
    }
  } catch (error) {
    throw new Error(`${label} not found: ${filePath}`, { cause: error });
  }
}

async function copyDir(source, target) {
  await fs.cp(source, target, { recursive: true, force: true });
}

async function writeJson(filePath, data) {
  await fs.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

async function writeReleaseReadme() {
  const content = [
    `${appName} ${rootPackage.version} portable release`,
    '',
    'Run:',
    `  ${appName}.exe`,
    '',
    'Notes:',
    '- This is a portable Electron runtime package. No npm install is required.',
    '- Local data is stored under the current Windows user profile by Electron userData.',
    '- If Windows SmartScreen warns about an unknown publisher, choose Run anyway only if this package came from a trusted source.',
    '- Auto-update requires an update manifest URL. Set it in the manager window or package with TODOBOOK_UPDATE_MANIFEST_URL.',
    '',
    'Included runtime assets:',
    '- Electron runtime',
    '- TodoBook compiled main/preload scripts',
    '- TodoBook compiled renderer assets',
    '- sql.js wasm runtime required by the local SQLite snapshot store',
    ''
  ].join('\r\n');

  await fs.writeFile(path.join(packageDir, 'README.txt'), content, 'utf8');
}

async function writeLauncher() {
  const launcher = [
    '@echo off',
    'setlocal',
    'cd /d "%~dp0"',
    `"${appName}.exe"`,
    ''
  ].join('\r\n');

  await fs.writeFile(path.join(packageDir, `Start-${appName}.cmd`), launcher, 'utf8');
}

async function createZip() {
  await fs.rm(zipPath, { force: true });
  const command = process.platform === 'win32' ? 'powershell.exe' : 'pwsh';
  const archiveCommand = [
    '$ErrorActionPreference = "Stop";',
    `$source = ${JSON.stringify(packageDir)};`,
    `$destination = ${JSON.stringify(zipPath)};`,
    'Compress-Archive -LiteralPath $source -DestinationPath $destination -Force'
  ].join(' ');

  await runStep('zip', command, ['-NoProfile', '-Command', archiveCommand]);
}

async function hashFile(filePath) {
  const hash = createHash('sha256');
  hash.update(await fs.readFile(filePath));
  return hash.digest('hex');
}

async function writeLatestManifest() {
  const sha256 = await hashFile(zipPath);
  const downloadUrl = updateBaseUrl
    ? new URL(`${releaseName}.zip`, updateBaseUrl.endsWith('/') ? updateBaseUrl : `${updateBaseUrl}/`).toString()
    : `${releaseName}.zip`;
  await writeJson(latestManifestPath, {
    version: rootPackage.version,
    publishedAt: new Date().toISOString(),
    downloadUrl,
    sha256,
    notes: ''
  });
}

await assertFile(path.join(workspaceRoot, 'node_modules', 'electron', 'dist', 'electron.exe'), 'Electron runtime');
await assertFile(path.join(workspaceRoot, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'), 'sql.js wasm');
await runStep('build', process.execPath, [path.join(workspaceRoot, 'scripts', 'build-all.mjs')]);

await fs.rm(packageDir, { recursive: true, force: true });
await fs.mkdir(releaseRoot, { recursive: true });
await copyDir(path.join(workspaceRoot, 'node_modules', 'electron', 'dist'), packageDir);
await fs.rm(path.join(packageDir, 'resources', 'default_app.asar'), { force: true });
await fs.rm(path.join(packageDir, 'resources', 'app'), { recursive: true, force: true });

await copyDir(path.join(workspaceRoot, 'apps', 'desktop-shell', 'dist'), path.join(appDir, 'apps', 'desktop-shell', 'dist'));
await copyDir(path.join(workspaceRoot, 'apps', 'desktop-shell', 'assets'), path.join(appDir, 'apps', 'desktop-shell', 'assets'));
await copyDir(path.join(workspaceRoot, 'apps', 'ui', 'dist'), path.join(appDir, 'apps', 'ui', 'dist'));

await fs.mkdir(path.join(appDir, 'node_modules', 'sql.js', 'dist'), { recursive: true });
await fs.copyFile(
  path.join(workspaceRoot, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
  path.join(appDir, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
);
await writeJson(path.join(appDir, 'node_modules', 'sql.js', 'package.json'), {
  name: sqlJsPackage.name,
  version: sqlJsPackage.version,
  main: './dist/sql-wasm.js',
  exports: {
    './dist/*': './dist/*'
  }
});
await writeJson(path.join(appDir, 'package.json'), {
  name: 'todobook',
  productName: appName,
  version: rootPackage.version,
  private: true,
  main: 'apps/desktop-shell/dist/main.cjs'
});
await writeJson(path.join(appDir, 'update-config.json'), {
  manifestUrl: updateManifestUrl
});

await fs.rename(path.join(packageDir, 'electron.exe'), path.join(packageDir, `${appName}.exe`));
await writeReleaseReadme();
await writeLauncher();
await createZip();
await writeLatestManifest();

console.log(`[release] package: ${packageDir}`);
console.log(`[release] archive: ${zipPath}`);
console.log(`[release] manifest: ${latestManifestPath}`);
