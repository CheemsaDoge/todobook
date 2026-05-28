import { contextBridge, ipcRenderer } from 'electron';
import type { AppSnapshot, LaunchContext, TaskItem, TodoBook, UpdateStatus } from '@todobook/core';

type Unsubscribe = () => void;

const api = {
  getLaunchContext: (): Promise<LaunchContext> => ipcRenderer.invoke('todobook:get-launch-context'),
  getSnapshot: (): Promise<AppSnapshot> => ipcRenderer.invoke('todobook:get-snapshot'),
  onSnapshot(callback: (snapshot: AppSnapshot) => void): Unsubscribe {
    const listener = (_event: unknown, snapshot: AppSnapshot) => callback(snapshot);
    ipcRenderer.on('todobook:state', listener);
    return () => ipcRenderer.removeListener('todobook:state', listener);
  },
  createBook: (name: string): Promise<AppSnapshot> => ipcRenderer.invoke('todobook:create-book', name),
  saveBook: (book: TodoBook): Promise<AppSnapshot> => ipcRenderer.invoke('todobook:save-book', book),
  deleteBook: (bookId: string): Promise<AppSnapshot> => ipcRenderer.invoke('todobook:delete-book', bookId),
  replaceSnapshot: (snapshot: AppSnapshot): Promise<AppSnapshot> => ipcRenderer.invoke('todobook:replace-snapshot', snapshot),
  exportAll: (): Promise<void> => ipcRenderer.invoke('todobook:export-all'),
  exportBook: (bookId: string): Promise<void> => ipcRenderer.invoke('todobook:export-book', bookId),
  importBundle: (): Promise<AppSnapshot | null> => ipcRenderer.invoke('todobook:import-bundle'),
  copyText: (text: string): Promise<void> => ipcRenderer.invoke('todobook:copy-text', text),
  copyTask: (task: TaskItem): Promise<void> => ipcRenderer.invoke('todobook:copy-task', task),
  setLaunchAtLogin: (enabled: boolean): Promise<AppSnapshot> => ipcRenderer.invoke('todobook:set-launch-at-login', enabled),
  setUpdatePreferences: (preferences: {
    autoCheckUpdates: boolean;
    autoInstallUpdates: boolean;
    updateManifestUrl: string;
  }): Promise<AppSnapshot> => ipcRenderer.invoke('todobook:set-update-preferences', preferences),
  getUpdateStatus: (): Promise<UpdateStatus> => ipcRenderer.invoke('todobook:get-update-status'),
  checkForUpdates: (): Promise<UpdateStatus> => ipcRenderer.invoke('todobook:check-for-updates'),
  installUpdate: (): Promise<UpdateStatus> => ipcRenderer.invoke('todobook:install-update'),
  onUpdateStatus(callback: (status: UpdateStatus) => void): Unsubscribe {
    const listener = (_event: unknown, status: UpdateStatus) => callback(status);
    ipcRenderer.on('todobook:update-status', listener);
    return () => ipcRenderer.removeListener('todobook:update-status', listener);
  },
  showManager: (): Promise<void> => ipcRenderer.invoke('todobook:show-manager'),
  hideManager: (): Promise<void> => ipcRenderer.invoke('todobook:hide-manager'),
  showBook: (bookId: string): Promise<AppSnapshot> => ipcRenderer.invoke('todobook:show-book', bookId),
  hideBook: (bookId: string): Promise<AppSnapshot> => ipcRenderer.invoke('todobook:hide-book', bookId),
  redockBook: (bookId: string): Promise<AppSnapshot> => ipcRenderer.invoke('todobook:redock-book', bookId),
  revealBookFromHandle: (bookId: string): Promise<AppSnapshot> =>
    ipcRenderer.invoke('todobook:reveal-book-from-handle', bookId)
};

contextBridge.exposeInMainWorld('todobook', api);

declare global {
  interface Window {
    todobook: typeof api;
  }
}
