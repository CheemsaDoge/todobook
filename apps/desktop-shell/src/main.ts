import fs from 'node:fs';
import path from 'node:path';
import { app, ipcMain } from 'electron';
import type { AppPreferences, AppSnapshot, TaskItem, TodoBook } from '@todobook/core';
import { SnapshotRepository } from './repository';
import { UpdateService } from './update-service';
import { WindowManager } from './window-manager';

const LAUNCH_AT_LOGIN_ARG = '--launch-at-login';
const repository = new SnapshotRepository(path.join(app.getPath('userData'), 'data', 'todobook.sqlite'));
const windowManager = new WindowManager({
  repository,
  preloadPath: path.join(__dirname, 'preload.cjs'),
  rendererUrl: process.env.TODOBOOK_RENDERER_URL,
  rendererHtmlPath: path.resolve(__dirname, '..', '..', 'ui', 'dist', 'index.html'),
  trayIconPath: path.resolve(__dirname, '..', 'assets', 'tray-icon.png')
});
const updateService = new UpdateService({
  currentVersion: app.getVersion(),
  updatesDir: path.join(app.getPath('userData'), 'updates'),
  packageDir: path.dirname(process.execPath),
  executablePath: process.execPath,
  processId: process.pid,
  canApplyUpdate: app.isPackaged,
  onStatus: (status) => windowManager.broadcastUpdateStatus(status)
});

function getLaunchAtLoginArgs(): string[] {
  return [LAUNCH_AT_LOGIN_ARG];
}

function isLoginLaunch(): boolean {
  return process.argv.includes(LAUNCH_AT_LOGIN_ARG);
}

function syncLaunchAtLogin(enabled: boolean): void {
  app.setLoginItemSettings({
    openAtLogin: enabled,
    path: process.execPath,
    args: getLaunchAtLoginArgs()
  });
}

function resolveBundledUpdateManifestUrl(): string {
  if (process.env.TODOBOOK_UPDATE_MANIFEST_URL?.trim()) {
    return process.env.TODOBOOK_UPDATE_MANIFEST_URL.trim();
  }

  const candidatePaths = [
    path.join(app.getAppPath(), 'update-config.json'),
    path.resolve(__dirname, '..', '..', '..', 'update-config.json')
  ];
  for (const candidatePath of candidatePaths) {
    try {
      const config = JSON.parse(fs.readFileSync(candidatePath, 'utf8')) as { manifestUrl?: unknown };
      if (typeof config.manifestUrl === 'string' && config.manifestUrl.trim()) {
        return config.manifestUrl.trim();
      }
    } catch {
      // Missing update config is valid for local development builds.
    }
  }

  return '';
}

async function setUpdatePreferences(preferences: Pick<AppPreferences, 'autoCheckUpdates' | 'autoInstallUpdates' | 'updateManifestUrl'>) {
  const snapshot = repository.getSnapshot();
  snapshot.preferences.autoCheckUpdates = preferences.autoCheckUpdates;
  snapshot.preferences.autoInstallUpdates = preferences.autoInstallUpdates;
  snapshot.preferences.updateManifestUrl = preferences.updateManifestUrl.trim();
  const next = await windowManager.replaceSnapshot(snapshot);
  windowManager.broadcastUpdateStatus(updateService.getStatus());
  return next;
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

app.on('second-instance', () => {
  windowManager.showManager();
});

app.whenReady().then(async () => {
  let snapshot = await repository.init();
  const bundledUpdateManifestUrl = resolveBundledUpdateManifestUrl();
  if (!snapshot.preferences.updateManifestUrl && bundledUpdateManifestUrl) {
    snapshot.preferences.updateManifestUrl = bundledUpdateManifestUrl;
    snapshot = await repository.replaceSnapshot(snapshot);
  }

  syncLaunchAtLogin(snapshot.preferences.launchAtLogin);
  await windowManager.bootstrap(snapshot, {
    showManagerOnStartup: !isLoginLaunch()
  });

  ipcMain.handle('todobook:get-launch-context', (event) =>
    windowManager.resolveLaunchContextByWebContentsId(event.sender.id)
  );
  ipcMain.handle('todobook:get-snapshot', () => windowManager.getSnapshot());
  ipcMain.handle('todobook:create-book', (_event, name: string) => windowManager.createBook(name));
  ipcMain.handle('todobook:save-book', (_event, book: TodoBook) => windowManager.saveBook(book));
  ipcMain.handle('todobook:delete-book', (_event, bookId: string) => windowManager.deleteBook(bookId));
  ipcMain.handle('todobook:replace-snapshot', async (_event, snapshot: AppSnapshot) => {
    const next = await windowManager.replaceSnapshot(snapshot);
    syncLaunchAtLogin(next.preferences.launchAtLogin);
    return next;
  });
  ipcMain.handle('todobook:export-all', () => windowManager.exportAll());
  ipcMain.handle('todobook:export-book', (_event, bookId: string) => windowManager.exportBook(bookId));
  ipcMain.handle('todobook:import-bundle', async () => {
    const next = await windowManager.importBundle();
    if (next) {
      syncLaunchAtLogin(next.preferences.launchAtLogin);
    }
    return next;
  });
  ipcMain.handle('todobook:copy-text', (_event, text: string) => windowManager.copyText(text));
  ipcMain.handle('todobook:copy-task', (_event, task: TaskItem) => windowManager.copyTask(task));
  ipcMain.handle('todobook:set-launch-at-login', async (_event, enabled: boolean) => {
    syncLaunchAtLogin(enabled);
    return windowManager.setLaunchAtLogin(enabled);
  });
  ipcMain.handle(
    'todobook:set-update-preferences',
    async (
      _event,
      preferences: Pick<AppPreferences, 'autoCheckUpdates' | 'autoInstallUpdates' | 'updateManifestUrl'>
    ) => setUpdatePreferences(preferences)
  );
  ipcMain.handle('todobook:get-update-status', () => updateService.getStatus());
  ipcMain.handle('todobook:check-for-updates', () => {
    const preferences = repository.getSnapshot().preferences;
    return updateService.checkForUpdates(preferences.updateManifestUrl, {
      autoInstall: false
    });
  });
  ipcMain.handle('todobook:install-update', async () => {
    const preferences = repository.getSnapshot().preferences;
    const status = await updateService.installUpdate(preferences.updateManifestUrl);
    if (status.state === 'applying') {
      app.quit();
    }
    return status;
  });
  ipcMain.handle('todobook:show-manager', () => windowManager.showManager());
  ipcMain.handle('todobook:hide-manager', () => windowManager.hideManager());
  ipcMain.handle('todobook:show-book', (_event, bookId: string) => windowManager.showBook(bookId));
  ipcMain.handle('todobook:hide-book', (_event, bookId: string) => windowManager.hideBook(bookId));
  ipcMain.handle('todobook:redock-book', (_event, bookId: string) => windowManager.redockBook(bookId));
  ipcMain.handle('todobook:reveal-book-from-handle', (_event, bookId: string) =>
    windowManager.revealBookFromHandle(bookId)
  );

  if (snapshot.preferences.autoCheckUpdates) {
    setTimeout(() => {
      const latestPreferences = repository.getSnapshot().preferences;
      void updateService.checkForUpdates(latestPreferences.updateManifestUrl, {
        autoInstall: latestPreferences.autoInstallUpdates
      }).then((status) => {
        if (status.state === 'applying') {
          app.quit();
        }
      });
    }, 1200);
  }
});

app.on('before-quit', () => {
  windowManager.markQuitting();
});

app.on('window-all-closed', () => {});
