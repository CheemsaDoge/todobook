import path from 'node:path';
import { app, ipcMain } from 'electron';
import type { AppSnapshot, TaskItem, TodoBook } from '@todobook/core';
import { SnapshotRepository } from './repository';
import { WindowManager } from './window-manager';

const repository = new SnapshotRepository(path.join(app.getPath('userData'), 'data', 'todobook.sqlite'));
const windowManager = new WindowManager({
  repository,
  preloadPath: path.join(__dirname, 'preload.cjs'),
  rendererUrl: process.env.TODOBOOK_RENDERER_URL,
  rendererHtmlPath: path.resolve(__dirname, '..', '..', 'ui', 'dist', 'index.html'),
  trayIconPath: path.resolve(__dirname, '..', 'assets', 'tray-icon.png')
});

app.whenReady().then(async () => {
  const snapshot = await repository.init();
  await windowManager.bootstrap(snapshot);

  ipcMain.handle('todobook:get-launch-context', (event) =>
    windowManager.resolveLaunchContextByWebContentsId(event.sender.id)
  );
  ipcMain.handle('todobook:get-snapshot', () => windowManager.getSnapshot());
  ipcMain.handle('todobook:create-book', (_event, name: string) => windowManager.createBook(name));
  ipcMain.handle('todobook:save-book', (_event, book: TodoBook) => windowManager.saveBook(book));
  ipcMain.handle('todobook:delete-book', (_event, bookId: string) => windowManager.deleteBook(bookId));
  ipcMain.handle('todobook:replace-snapshot', (_event, snapshot: AppSnapshot) => windowManager.replaceSnapshot(snapshot));
  ipcMain.handle('todobook:export-all', () => windowManager.exportAll());
  ipcMain.handle('todobook:export-book', (_event, bookId: string) => windowManager.exportBook(bookId));
  ipcMain.handle('todobook:import-bundle', () => windowManager.importBundle());
  ipcMain.handle('todobook:copy-text', (_event, text: string) => windowManager.copyText(text));
  ipcMain.handle('todobook:copy-task', (_event, task: TaskItem) => windowManager.copyTask(task));
  ipcMain.handle('todobook:show-manager', () => windowManager.showManager());
  ipcMain.handle('todobook:hide-manager', () => windowManager.hideManager());
  ipcMain.handle('todobook:show-book', (_event, bookId: string) => windowManager.showBook(bookId));
  ipcMain.handle('todobook:hide-book', (_event, bookId: string) => windowManager.hideBook(bookId));
  ipcMain.handle('todobook:redock-book', (_event, bookId: string) => windowManager.redockBook(bookId));
  ipcMain.handle('todobook:reveal-book-from-handle', (_event, bookId: string) =>
    windowManager.revealBookFromHandle(bookId)
  );
});

app.on('before-quit', () => {
  windowManager.markQuitting();
});

app.on('window-all-closed', () => {});
