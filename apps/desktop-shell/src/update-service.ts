import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { UpdateInfo, UpdateStatus } from '@todobook/core';

interface UpdateServiceOptions {
  currentVersion: string;
  updatesDir: string;
  packageDir: string;
  executablePath: string;
  processId: number;
  canApplyUpdate: boolean;
  onStatus(status: UpdateStatus): void;
}

type RawUpdateManifest = {
  version?: unknown;
  downloadUrl?: unknown;
  notes?: unknown;
  publishedAt?: unknown;
  sha256?: unknown;
};

export class UpdateService {
  private readonly currentVersion: string;
  private readonly updatesDir: string;
  private readonly packageDir: string;
  private readonly executablePath: string;
  private readonly processId: number;
  private readonly canApplyUpdate: boolean;
  private readonly onStatus: (status: UpdateStatus) => void;
  private status: UpdateStatus;

  constructor(options: UpdateServiceOptions) {
    this.currentVersion = options.currentVersion;
    this.updatesDir = options.updatesDir;
    this.packageDir = options.packageDir;
    this.executablePath = options.executablePath;
    this.processId = options.processId;
    this.canApplyUpdate = options.canApplyUpdate;
    this.onStatus = options.onStatus;
    this.status = {
      state: 'idle',
      currentVersion: this.currentVersion,
      latestVersion: null,
      info: null,
      checkedAt: null,
      downloadedPath: null,
      error: null
    };
  }

  getStatus(): UpdateStatus {
    return structuredClone(this.status);
  }

  async checkForUpdates(manifestUrl: string, options?: { autoInstall: boolean }): Promise<UpdateStatus> {
    const normalizedManifestUrl = manifestUrl.trim();
    if (!normalizedManifestUrl) {
      return this.setStatus({
        state: 'unconfigured',
        latestVersion: null,
        info: null,
        checkedAt: new Date().toISOString(),
        downloadedPath: null,
        error: '未配置更新源'
      });
    }

    this.setStatus({
      state: 'checking',
      latestVersion: null,
      info: null,
      checkedAt: null,
      downloadedPath: null,
      error: null
    });

    try {
      const manifest = await this.readManifest(normalizedManifestUrl);
      const info = this.parseManifest(manifest, normalizedManifestUrl);
      const hasUpdate = compareVersions(info.version, this.currentVersion) > 0;
      const nextStatus = this.setStatus({
        state: hasUpdate ? 'available' : 'not-available',
        latestVersion: info.version,
        info,
        checkedAt: new Date().toISOString(),
        downloadedPath: null,
        error: null
      });

      if (hasUpdate && options?.autoInstall) {
        return this.installUpdate(normalizedManifestUrl);
      }

      return nextStatus;
    } catch (error) {
      return this.setStatus({
        state: 'error',
        checkedAt: new Date().toISOString(),
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  async installUpdate(manifestUrl: string): Promise<UpdateStatus> {
    const normalizedManifestUrl = manifestUrl.trim();
    const currentInfo = this.status.info;
    const info =
      currentInfo && compareVersions(currentInfo.version, this.currentVersion) > 0
        ? currentInfo
        : (await this.checkForUpdates(normalizedManifestUrl)).info;

    if (!info || compareVersions(info.version, this.currentVersion) <= 0) {
      return this.setStatus({
        state: 'not-available',
        latestVersion: info?.version ?? null,
        info: info ?? null,
        checkedAt: new Date().toISOString(),
        downloadedPath: null,
        error: null
      });
    }

    if (!this.canApplyUpdate) {
      return this.setStatus({
        state: 'error',
        latestVersion: info.version,
        info,
        error: '开发模式不执行自更新，请使用发行版验证更新'
      });
    }

    try {
      this.setStatus({
        state: 'downloading',
        latestVersion: info.version,
        info,
        error: null
      });
      const zipPath = await this.downloadUpdate(info);
      if (info.sha256) {
        const actualSha256 = await hashFile(zipPath);
        if (actualSha256.toLowerCase() !== info.sha256.toLowerCase()) {
          throw new Error('更新包校验失败');
        }
      }

      this.setStatus({
        state: 'ready',
        latestVersion: info.version,
        info,
        downloadedPath: zipPath,
        error: null
      });

      const scriptPath = await this.writeApplyScript(zipPath);
      spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
        detached: true,
        stdio: 'ignore'
      }).unref();

      return this.setStatus({
        state: 'applying',
        latestVersion: info.version,
        info,
        downloadedPath: zipPath,
        error: null
      });
    } catch (error) {
      return this.setStatus({
        state: 'error',
        latestVersion: info.version,
        info,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  private async readManifest(manifestUrl: string): Promise<RawUpdateManifest> {
    const url = new URL(manifestUrl);
    if (url.protocol === 'file:') {
      return JSON.parse(await fs.readFile(fileURLToPath(url), 'utf8')) as RawUpdateManifest;
    }

    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      throw new Error('更新源只支持 http、https 或 file URL');
    }

    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`更新源请求失败：${response.status}`);
    }

    return (await response.json()) as RawUpdateManifest;
  }

  private parseManifest(manifest: RawUpdateManifest, manifestUrl: string): UpdateInfo {
    if (typeof manifest.version !== 'string' || !manifest.version.trim()) {
      throw new Error('更新清单缺少 version');
    }
    if (typeof manifest.downloadUrl !== 'string' || !manifest.downloadUrl.trim()) {
      throw new Error('更新清单缺少 downloadUrl');
    }

    return {
      version: manifest.version.trim().replace(/^v/i, ''),
      downloadUrl: new URL(manifest.downloadUrl.trim(), manifestUrl).toString(),
      notes: typeof manifest.notes === 'string' && manifest.notes.trim() ? manifest.notes : null,
      publishedAt: typeof manifest.publishedAt === 'string' && manifest.publishedAt.trim() ? manifest.publishedAt : null,
      sha256: typeof manifest.sha256 === 'string' && manifest.sha256.trim() ? manifest.sha256 : null
    };
  }

  private async downloadUpdate(info: UpdateInfo): Promise<string> {
    await fs.mkdir(this.updatesDir, { recursive: true });
    const zipPath = path.join(this.updatesDir, `TodoBook-${info.version}.zip`);
    const url = new URL(info.downloadUrl);
    if (url.protocol === 'file:') {
      await fs.copyFile(fileURLToPath(url), zipPath);
      return zipPath;
    }

    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`更新包下载失败：${response.status}`);
    }

    const bytes = Buffer.from(await response.arrayBuffer());
    await fs.writeFile(zipPath, bytes);
    return zipPath;
  }

  private async writeApplyScript(zipPath: string): Promise<string> {
    await fs.mkdir(this.updatesDir, { recursive: true });
    const scriptPath = path.join(this.updatesDir, `apply-${Date.now()}.ps1`);
    const script = [
      '$ErrorActionPreference = "Stop"',
      `$ZipPath = ${JSON.stringify(zipPath)}`,
      `$TargetDir = ${JSON.stringify(this.packageDir)}`,
      `$ExePath = ${JSON.stringify(this.executablePath)}`,
      `$ProcessIdToWait = ${this.processId}`,
      'try { Wait-Process -Id $ProcessIdToWait -Timeout 45 -ErrorAction SilentlyContinue } catch {}',
      'Start-Sleep -Milliseconds 500',
      '$Staging = Join-Path ([System.IO.Path]::GetTempPath()) ("todobook-update-" + [guid]::NewGuid().ToString("N"))',
      'New-Item -ItemType Directory -Path $Staging | Out-Null',
      'Expand-Archive -LiteralPath $ZipPath -DestinationPath $Staging -Force',
      '$Root = Get-ChildItem -LiteralPath $Staging -Directory | Select-Object -First 1',
      'if ($null -eq $Root) { throw "No package directory found in update archive." }',
      'Copy-Item -Path (Join-Path $Root.FullName "*") -Destination $TargetDir -Recurse -Force',
      'Start-Process -FilePath $ExePath',
      'Remove-Item -LiteralPath $Staging -Recurse -Force -ErrorAction SilentlyContinue',
      'Remove-Item -LiteralPath $ZipPath -Force -ErrorAction SilentlyContinue',
      'Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue',
      ''
    ].join('\r\n');
    await fs.writeFile(scriptPath, script, 'utf8');
    return scriptPath;
  }

  private setStatus(patch: Partial<UpdateStatus>): UpdateStatus {
    this.status = {
      ...this.status,
      ...patch,
      currentVersion: this.currentVersion
    };
    const snapshot = this.getStatus();
    this.onStatus(snapshot);
    return snapshot;
  }
}

export function compareVersions(left: string, right: string): number {
  const leftParts = parseVersionParts(left);
  const rightParts = parseVersionParts(right);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = leftParts[index] ?? 0;
    const rightPart = rightParts[index] ?? 0;
    if (leftPart !== rightPart) {
      return leftPart > rightPart ? 1 : -1;
    }
  }
  return 0;
}

function parseVersionParts(version: string): number[] {
  return version
    .replace(/^v/i, '')
    .split(/[^\d]+/)
    .filter(Boolean)
    .map((part) => Number(part));
}

async function hashFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  hash.update(await fs.readFile(filePath));
  return hash.digest('hex');
}
