import type { AppSnapshot, LaunchContext, TaskItem, TodoBook, UpdateStatus } from '@todobook/core';

declare global {
  interface Window {
    todobook: {
      getLaunchContext(): Promise<LaunchContext>;
      getSnapshot(): Promise<AppSnapshot>;
      onSnapshot(callback: (snapshot: AppSnapshot) => void): () => void;
      createBook(name: string): Promise<AppSnapshot>;
      saveBook(book: TodoBook): Promise<AppSnapshot>;
      deleteBook(bookId: string): Promise<AppSnapshot>;
      replaceSnapshot(snapshot: AppSnapshot): Promise<AppSnapshot>;
      exportAll(): Promise<void>;
      exportBook(bookId: string): Promise<void>;
      importBundle(): Promise<AppSnapshot | null>;
      copyText(text: string): Promise<void>;
      copyTask(task: TaskItem): Promise<void>;
      setLaunchAtLogin(enabled: boolean): Promise<AppSnapshot>;
      setUpdatePreferences(preferences: {
        autoCheckUpdates: boolean;
        autoInstallUpdates: boolean;
        updateManifestUrl: string;
      }): Promise<AppSnapshot>;
      getUpdateStatus(): Promise<UpdateStatus>;
      checkForUpdates(): Promise<UpdateStatus>;
      installUpdate(): Promise<UpdateStatus>;
      onUpdateStatus(callback: (status: UpdateStatus) => void): () => void;
      showManager(): Promise<void>;
      hideManager?(): Promise<void>;
      showBook(bookId: string): Promise<AppSnapshot>;
      hideBook(bookId: string): Promise<AppSnapshot>;
      redockBook(bookId: string): Promise<AppSnapshot>;
      revealBookFromHandle(bookId: string): Promise<AppSnapshot>;
    };
  }
}

export {};
