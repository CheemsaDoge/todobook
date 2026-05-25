import fs from 'node:fs/promises';
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  clipboard,
  dialog,
  nativeImage,
  screen
} from 'electron';
import {
  clampOpacity,
  createDefaultBook,
  detectDockEdge,
  formatTaskForClipboard,
  getClosestDockEdge,
  getCollapsedBounds,
  getExpandedBounds,
  inflateRect,
  pointInsideRect
} from '@todobook/core';
import type { AppSnapshot, LaunchContext, TaskItem, TodoBook, WindowKind } from '@todobook/core';
import { SnapshotRepository } from './repository';

interface WindowManagerOptions {
  repository: SnapshotRepository;
  preloadPath: string;
  rendererUrl?: string;
  rendererHtmlPath: string;
  trayIconPath: string;
}

interface BookWindowPair {
  book: BrowserWindow;
  handle: BrowserWindow;
}

type SyncReason = 'passive' | 'focus' | 'hover';

const HANDLE_HIT_THICKNESS = 28;
const HANDLE_HIT_LENGTH_PADDING = 24;
const MANAGER_MIN_WIDTH = 760;
const MANAGER_MIN_HEIGHT = 520;
const BOOK_MIN_WIDTH = 320;
const BOOK_MIN_HEIGHT = 360;

export class WindowManager {
  private readonly repository: SnapshotRepository;
  private readonly preloadPath: string;
  private readonly rendererUrl?: string;
  private readonly rendererHtmlPath: string;
  private readonly trayIconPath: string;
  private managerWindow: BrowserWindow | null = null;
  private tray: Tray | null = null;
  private readonly bookWindows = new Map<string, BookWindowPair>();
  private readonly pendingCollapseTimers = new Map<string, NodeJS.Timeout>();
  private readonly boundsWriteLock = new Set<string>();
  private readonly forceClosingBookIds = new Set<string>();
  private isQuitting = false;

  constructor(options: WindowManagerOptions) {
    this.repository = options.repository;
    this.preloadPath = options.preloadPath;
    this.rendererUrl = options.rendererUrl;
    this.rendererHtmlPath = options.rendererHtmlPath;
    this.trayIconPath = options.trayIconPath;
  }

  async bootstrap(snapshot: AppSnapshot): Promise<void> {
    this.createTray();
    this.managerWindow = this.createManagerWindow(snapshot);
    this.managerWindow.hide();

    for (const book of snapshot.books.filter((candidate) => candidate.windowState.isOpen)) {
      this.createBookWindows(book);
      this.syncWindow(book, 'passive');
    }

    setInterval(() => this.tickDockedWindows(), 150);
  }

  markQuitting(): void {
    this.isQuitting = true;
  }

  resolveLaunchContextByWebContentsId(webContentsId: number): LaunchContext {
    if (this.managerWindow?.webContents.id === webContentsId) {
      return { kind: 'manager', bookId: null };
    }

    for (const [bookId, pair] of this.bookWindows.entries()) {
      if (pair.book.webContents.id === webContentsId) {
        return { kind: 'book', bookId };
      }

      if (pair.handle.webContents.id === webContentsId) {
        return { kind: 'handle', bookId };
      }
    }

    return { kind: 'manager', bookId: null };
  }

  getSnapshot(): AppSnapshot {
    return this.repository.getSnapshot();
  }

  async createBook(name: string): Promise<AppSnapshot> {
    const next = createDefaultBook(name);
    next.windowState.isOpen = true;
    next.windowState.collapsed = false;
    const snapshot = await this.repository.upsertBook(next);
    this.createBookWindows(next);
    this.syncWindow(next, 'focus');
    this.broadcast(snapshot);
    return snapshot;
  }

  async saveBook(book: TodoBook): Promise<AppSnapshot> {
    const snapshot = await this.repository.upsertBook(book);
    this.syncWindow(book, 'passive');
    this.broadcast(snapshot);
    return snapshot;
  }

  async deleteBook(bookId: string): Promise<AppSnapshot> {
    this.closeBookWindows(bookId);
    const snapshot = await this.repository.deleteBook(bookId);
    this.broadcast(snapshot);
    return snapshot;
  }

  async replaceSnapshot(snapshot: AppSnapshot): Promise<AppSnapshot> {
    const next = await this.repository.replaceSnapshot(snapshot);
    this.syncAllWindows(next);
    this.broadcast(next);
    return next;
  }

  async exportAll(): Promise<void> {
    const bundle = await this.repository.exportAll();
    const file = await dialog.showSaveDialog({
      title: '导出 TodoBook 资料库',
      defaultPath: 'todobook-library.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });

    if (file.canceled || !file.filePath) {
      return;
    }

    await fs.writeFile(file.filePath, JSON.stringify(bundle, null, 2), 'utf8');
  }

  async exportBook(bookId: string): Promise<void> {
    const bundle = await this.repository.exportBook(bookId);
    const book = bundle.books[0];
    const file = await dialog.showSaveDialog({
      title: '导出 TodoBook',
      defaultPath: `${book.name.replace(/[^\w-\u4e00-\u9fa5]+/g, '_') || 'todobook'}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });

    if (file.canceled || !file.filePath) {
      return;
    }

    await fs.writeFile(file.filePath, JSON.stringify(bundle, null, 2), 'utf8');
  }

  async importBundle(): Promise<AppSnapshot | null> {
    const result = await dialog.showOpenDialog({
      title: '导入 TodoBook 资料库',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile']
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const payload = await fs.readFile(result.filePaths[0], 'utf8');
    const snapshot = await this.repository.importBundle(JSON.parse(payload));
    this.syncAllWindows(snapshot);
    this.broadcast(snapshot);
    return snapshot;
  }

  copyText(text: string): void {
    clipboard.writeText(text);
  }

  copyTask(task: TaskItem): void {
    clipboard.writeText(formatTaskForClipboard(task));
  }

  showManager(): void {
    if (!this.managerWindow) {
      return;
    }

    if (this.managerWindow.isMinimized()) {
      this.managerWindow.restore();
    }

    this.managerWindow.show();
    this.managerWindow.focus();
  }

  hideManager(): void {
    this.managerWindow?.hide();
  }

  async showBook(bookId: string): Promise<AppSnapshot> {
    return this.patchBook(bookId, (book) => {
      book.windowState.isOpen = true;
      book.windowState.collapsed = false;
    }, 'focus');
  }

  async hideBook(bookId: string): Promise<AppSnapshot> {
    const snapshot = this.repository.getSnapshot();
    const book = snapshot.books.find((candidate) => candidate.id === bookId);
    if (!book) {
      return snapshot;
    }

    this.clearCollapseTimer(bookId);
    book.windowState.isOpen = false;
    book.windowState.collapsed = false;
    book.updatedAt = new Date().toISOString();

    const next = await this.repository.upsertBook(book);
    this.closeBookWindows(bookId);
    this.broadcast(next);
    return next;
  }

  async redockBook(bookId: string): Promise<AppSnapshot> {
    return this.patchBook(bookId, (book) => {
      const pair = this.bookWindows.get(bookId);
      const baseBounds = this.normalizeBookBounds(
        pair?.book.isVisible() ? pair.book.getBounds() : book.windowState.lastExpandedBounds
      );
      const workArea = screen.getDisplayMatching(baseBounds).workArea;
      const dockEdge = book.windowState.dockEdge ?? getClosestDockEdge(baseBounds, workArea);
      const expandedBounds = this.getExpandedBookBounds(baseBounds, workArea, dockEdge, book.behavior.expandedGap);

      book.windowState.dockEdge = dockEdge;
      book.windowState.isOpen = true;
      book.windowState.collapsed = false;
      book.windowState.bounds = expandedBounds;
      book.windowState.lastExpandedBounds = expandedBounds;
      book.windowState.lastHandleBounds = getCollapsedBounds(expandedBounds, workArea, dockEdge, {
        gap: book.behavior.expandedGap,
        peekThickness: book.behavior.edgePeekThickness,
        handleLength: book.behavior.handleLength
      });
    }, 'focus');
  }

  async revealBookFromHandle(bookId: string): Promise<AppSnapshot> {
    this.clearCollapseTimer(bookId);
    const snapshot = this.repository.getSnapshot();
    const current = snapshot.books.find((candidate) => candidate.id === bookId);
    if (!current || !current.windowState.isOpen || !current.windowState.collapsed) {
      return snapshot;
    }

    return this.patchBook(bookId, (book) => {
      const lastExpandedBounds = this.normalizeBookBounds(book.windowState.lastExpandedBounds);
      const workArea = screen.getDisplayMatching(lastExpandedBounds).workArea;
      const dockEdge = book.windowState.dockEdge ?? getClosestDockEdge(book.windowState.lastExpandedBounds, workArea);
      const expandedBounds = this.getExpandedBookBounds(
        lastExpandedBounds,
        workArea,
        dockEdge,
        book.behavior.expandedGap
      );

      book.windowState.dockEdge = dockEdge;
      book.windowState.isOpen = true;
      book.windowState.collapsed = false;
      book.windowState.bounds = expandedBounds;
      book.windowState.lastExpandedBounds = expandedBounds;
      book.windowState.lastHandleBounds = this.getVisibleHandleBounds(book, expandedBounds, workArea);
    }, 'hover');
  }

  async showAllBooks(): Promise<AppSnapshot> {
    const snapshot = this.repository.getSnapshot();
    for (const book of snapshot.books) {
      book.windowState.isOpen = true;
      book.windowState.collapsed = false;
      book.updatedAt = new Date().toISOString();
    }

    const next = await this.repository.replaceSnapshot(snapshot);
    this.syncAllWindows(next, 'passive');
    this.broadcast(next);
    return next;
  }

  private async patchBook(bookId: string, recipe: (book: TodoBook) => void, reason: SyncReason): Promise<AppSnapshot> {
    const snapshot = this.repository.getSnapshot();
    const book = snapshot.books.find((candidate) => candidate.id === bookId);
    if (!book) {
      return snapshot;
    }

    recipe(book);
    book.updatedAt = new Date().toISOString();

    const next = await this.repository.upsertBook(book);
    this.syncWindow(book, reason);
    this.broadcast(next);
    return next;
  }

  private createManagerWindow(snapshot: AppSnapshot): BrowserWindow {
    const bounds = this.normalizeManagerBounds(snapshot.preferences.managerBounds);
    const window = new BrowserWindow({
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      minWidth: MANAGER_MIN_WIDTH,
      minHeight: MANAGER_MIN_HEIGHT,
      frame: false,
      titleBarStyle: 'hidden',
      backgroundColor: '#eaf0f6',
      show: false,
      webPreferences: {
        preload: this.preloadPath
      }
    });

    window.on('close', (event) => {
      if (!this.isQuitting) {
        event.preventDefault();
        window.hide();
      }
    });

    window.on('move', () => void this.persistManagerBounds(window));
    window.on('resize', () => void this.persistManagerBounds(window));
    this.loadRenderer(window, 'manager', null);

    if (!this.sameBounds(bounds, snapshot.preferences.managerBounds)) {
      void this.persistManagerBounds(window);
    }

    return window;
  }

  private createBookWindows(book: TodoBook): BookWindowPair {
    const existing = this.bookWindows.get(book.id);
    if (existing) {
      return existing;
    }

    const initialExpandedBounds = this.normalizeBookBounds(book.windowState.lastExpandedBounds);
    const bookWindow = new BrowserWindow({
      x: initialExpandedBounds.x,
      y: initialExpandedBounds.y,
      width: initialExpandedBounds.width,
      height: initialExpandedBounds.height,
      minWidth: BOOK_MIN_WIDTH,
      minHeight: BOOK_MIN_HEIGHT,
      frame: false,
      transparent: true,
      resizable: true,
      backgroundColor: '#00000000',
      show: false,
      skipTaskbar: true,
      alwaysOnTop: book.appearance.alwaysOnTop,
      webPreferences: {
        preload: this.preloadPath
      }
    });

    const workArea = screen.getDisplayMatching(initialExpandedBounds).workArea;
    const handleBounds = book.windowState.lastHandleBounds ??
      (book.windowState.dockEdge
        ? this.getVisibleHandleBounds(book, initialExpandedBounds, workArea)
        : {
            x: initialExpandedBounds.x,
            y: initialExpandedBounds.y,
            width: book.behavior.edgePeekThickness,
            height: book.behavior.handleLength
          });
    const handleWindow = new BrowserWindow({
      x: handleBounds.x,
      y: handleBounds.y,
      width: handleBounds.width,
      height: handleBounds.height,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      hasShadow: false,
      backgroundColor: '#00000000',
      show: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      webPreferences: {
        preload: this.preloadPath
      }
    });

    bookWindow.setOpacity(clampOpacity(book.appearance.opacity));
    bookWindow.on('move', () => void this.persistBookWindow(book.id, bookWindow));
    bookWindow.on('resize', () => void this.persistBookWindow(book.id, bookWindow));
    bookWindow.on('close', (event) => {
      if (!this.isQuitting && !this.forceClosingBookIds.has(book.id)) {
        event.preventDefault();
        void this.hideBook(book.id);
      }
    });

    bookWindow.on('closed', () => {
      const pair = this.bookWindows.get(book.id);
      if (pair?.book === bookWindow && !pair.handle.isDestroyed()) {
        pair.handle.destroy();
      }
      this.bookWindows.delete(book.id);
    });

    handleWindow.on('closed', () => {
      const pair = this.bookWindows.get(book.id);
      if (pair?.handle === handleWindow && !pair.book.isDestroyed()) {
        pair.book.destroy();
      }
      this.bookWindows.delete(book.id);
    });

    this.loadRenderer(bookWindow, 'book', book.id);
    this.loadRenderer(handleWindow, 'handle', book.id);

    const pair = { book: bookWindow, handle: handleWindow };
    this.bookWindows.set(book.id, pair);
    return pair;
  }

  private loadRenderer(window: BrowserWindow, kind: WindowKind, bookId: string | null): void {
    const launchContext = Buffer.from(JSON.stringify({ kind, bookId })).toString('base64url');
    if (this.rendererUrl) {
      void window.loadURL(`${this.rendererUrl}?context=${launchContext}`);
      return;
    }

    void window.loadFile(this.rendererHtmlPath, {
      query: { context: launchContext }
    });
  }

  private createTray(): void {
    const icon = nativeImage.createFromPath(this.trayIconPath).resize({ width: 16, height: 16 });
    this.tray = new Tray(icon);
    this.tray.setToolTip('TodoBook');
    this.tray.on('click', () => this.showManager());
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: '打开主控', click: () => this.showManager() },
        { label: '显示全部书本', click: () => void this.showAllBooks() },
        { type: 'separator' },
        { label: '退出', click: () => app.quit() }
      ])
    );
  }

  private async persistManagerBounds(window: BrowserWindow): Promise<void> {
    const snapshot = this.repository.getSnapshot();
    snapshot.preferences.managerBounds = this.normalizeManagerBounds(window.getBounds());
    const next = await this.repository.replaceSnapshot(snapshot);
    this.broadcast(next);
  }

  private async persistBookWindow(bookId: string, window: BrowserWindow): Promise<void> {
    if (this.boundsWriteLock.has(bookId)) {
      return;
    }

    const snapshot = this.repository.getSnapshot();
    const book = snapshot.books.find((candidate) => candidate.id === bookId);
    if (!book) {
      return;
    }

    const bounds = this.normalizeBookBounds(window.getBounds());
    const workArea = screen.getDisplayMatching(bounds).workArea;
    const dockEdge = detectDockEdge(bounds, workArea);
    const expandedBounds = this.getExpandedBookBounds(bounds, workArea, dockEdge, book.behavior.expandedGap);

    book.windowState.bounds = expandedBounds;
    book.windowState.lastExpandedBounds = expandedBounds;
    book.windowState.lastHandleBounds = dockEdge
      ? getCollapsedBounds(expandedBounds, workArea, dockEdge, {
          gap: book.behavior.expandedGap,
          peekThickness: book.behavior.edgePeekThickness,
          handleLength: book.behavior.handleLength
        })
      : null;
    book.windowState.dockEdge = dockEdge;
    book.windowState.collapsed = false;
    book.windowState.isOpen = true;
    book.updatedAt = new Date().toISOString();

    const next = await this.repository.upsertBook(book);
    this.broadcast(next);
  }

  private syncAllWindows(snapshot: AppSnapshot, reason: SyncReason = 'passive'): void {
    const liveIds = new Set(snapshot.books.filter((book) => book.windowState.isOpen).map((book) => book.id));

    for (const bookId of this.bookWindows.keys()) {
      if (!liveIds.has(bookId)) {
        this.closeBookWindows(bookId);
      }
    }

    for (const book of snapshot.books) {
      if (!book.windowState.isOpen) {
        continue;
      }

      this.createBookWindows(book);
      this.syncWindow(book, reason);
    }
  }

  private syncWindow(book: TodoBook, reason: SyncReason): void {
    if (!book.windowState.isOpen) {
      this.closeBookWindows(book.id);
      return;
    }

    const pair = this.createBookWindows(book);
    pair.book.setAlwaysOnTop(book.appearance.alwaysOnTop);
    pair.book.setOpacity(clampOpacity(book.appearance.opacity));
    pair.handle.setAlwaysOnTop(true);

    const anchorBounds = this.normalizeBookBounds(book.windowState.lastExpandedBounds);
    const workArea = screen.getDisplayMatching(anchorBounds).workArea;
    const expandedBounds = this.getExpandedBookBounds(
      anchorBounds,
      workArea,
      book.windowState.dockEdge,
      book.behavior.expandedGap
    );

    if (book.windowState.collapsed && book.windowState.dockEdge) {
      const handleBounds = this.getVisibleHandleBounds(book, expandedBounds, workArea);
      this.applyWindowBounds(book.id, pair.handle, handleBounds);
      if (pair.book.isVisible()) {
        pair.book.hide();
      }
      this.showWindow(pair.handle, false);
      return;
    }

    this.applyWindowBounds(book.id, pair.book, expandedBounds);
    if (pair.handle.isVisible()) {
      pair.handle.hide();
    }
    this.showWindow(pair.book, reason === 'focus');
  }

  private applyWindowBounds(bookId: string, window: BrowserWindow, bounds: Electron.Rectangle): void {
    this.boundsWriteLock.add(bookId);
    window.setBounds(bounds, true);
    setTimeout(() => this.boundsWriteLock.delete(bookId), 80);
  }

  private showWindow(window: BrowserWindow, focus: boolean): void {
    if (focus) {
      window.show();
      window.focus();
      return;
    }

    if (!window.isVisible()) {
      window.showInactive();
    }
  }

  private tickDockedWindows(): void {
    const snapshot = this.repository.getSnapshot();
    const cursor = screen.getCursorScreenPoint();

    for (const book of snapshot.books) {
      if (!book.windowState.isOpen || !book.windowState.dockEdge) {
        continue;
      }

      const pair = this.bookWindows.get(book.id);
      if (!pair) {
        continue;
      }

      const workArea = screen.getDisplayMatching(book.windowState.lastExpandedBounds).workArea;
      const expandedBounds = this.getExpandedBookBounds(
        book.windowState.lastExpandedBounds,
        workArea,
        book.windowState.dockEdge,
        book.behavior.expandedGap
      );
      const hoverZone = inflateRect(expandedBounds, 18);

      if (book.windowState.collapsed) {
        const handleBounds = this.getVisibleHandleBounds(book, expandedBounds, workArea);
        const hoverBounds = this.getHandleHoverBounds(handleBounds, book.windowState.dockEdge, workArea);

        if (pointInsideRect(cursor, hoverBounds)) {
          void this.revealBookFromHandle(book.id);
        }
        continue;
      }

      if (pointInsideRect(cursor, hoverZone)) {
        this.clearCollapseTimer(book.id);
        continue;
      }

      if (!this.pendingCollapseTimers.has(book.id)) {
        const timer = setTimeout(() => {
          void this.patchBook(book.id, (draft) => {
            draft.windowState.collapsed = true;
            draft.windowState.bounds = expandedBounds;
            draft.windowState.lastExpandedBounds = expandedBounds;
            draft.windowState.lastHandleBounds = getCollapsedBounds(
              expandedBounds,
              workArea,
              draft.windowState.dockEdge ?? getClosestDockEdge(expandedBounds, workArea),
              {
                gap: draft.behavior.expandedGap,
                peekThickness: draft.behavior.edgePeekThickness,
                handleLength: draft.behavior.handleLength
              }
            );
          }, 'passive').finally(() => {
            this.pendingCollapseTimers.delete(book.id);
          });
        }, book.behavior.autoHideDelayMs);

        this.pendingCollapseTimers.set(book.id, timer);
      }
    }
  }

  private clearCollapseTimer(bookId: string): void {
    const pending = this.pendingCollapseTimers.get(bookId);
    if (pending) {
      clearTimeout(pending);
      this.pendingCollapseTimers.delete(bookId);
    }
  }

  private getVisibleHandleBounds(
    book: TodoBook,
    expandedBounds: Electron.Rectangle,
    workArea: Electron.Rectangle
  ): Electron.Rectangle {
    return getCollapsedBounds(
      expandedBounds,
      workArea,
      book.windowState.dockEdge ?? getClosestDockEdge(expandedBounds, workArea),
      {
        gap: book.behavior.expandedGap,
        peekThickness: book.behavior.edgePeekThickness,
        handleLength: book.behavior.handleLength
      }
    );
  }

  private getHandleHoverBounds(
    visibleBounds: Electron.Rectangle,
    dockEdge: NonNullable<TodoBook['windowState']['dockEdge']>,
    workArea: Electron.Rectangle
  ): Electron.Rectangle {
    const isVertical = dockEdge === 'left' || dockEdge === 'right';
    const width = isVertical
      ? Math.max(visibleBounds.width, HANDLE_HIT_THICKNESS)
      : Math.min(workArea.width, visibleBounds.width + HANDLE_HIT_LENGTH_PADDING * 2);
    const height = isVertical
      ? Math.min(workArea.height, visibleBounds.height + HANDLE_HIT_LENGTH_PADDING * 2)
      : Math.max(visibleBounds.height, HANDLE_HIT_THICKNESS);
    const centeredX = visibleBounds.x - Math.max(0, Math.floor((width - visibleBounds.width) / 2));
    const centeredY = visibleBounds.y - Math.max(0, Math.floor((height - visibleBounds.height) / 2));
    const clampedX = Math.min(Math.max(centeredX, workArea.x), workArea.x + workArea.width - width);
    const clampedY = Math.min(Math.max(centeredY, workArea.y), workArea.y + workArea.height - height);

    if (dockEdge === 'left') {
      return {
        x: visibleBounds.x,
        y: clampedY,
        width,
        height
      };
    }

    if (dockEdge === 'right') {
      return {
        x: visibleBounds.x + visibleBounds.width - width,
        y: clampedY,
        width,
        height
      };
    }

    if (dockEdge === 'top') {
      return {
        x: clampedX,
        y: visibleBounds.y,
        width,
        height
      };
    }

    return {
      x: clampedX,
      y: visibleBounds.y + visibleBounds.height - height,
      width,
      height
    };
  }

  private normalizeManagerBounds(bounds: Electron.Rectangle): Electron.Rectangle {
    return this.normalizeBounds(bounds, MANAGER_MIN_WIDTH, MANAGER_MIN_HEIGHT);
  }

  private normalizeBookBounds(bounds: Electron.Rectangle): Electron.Rectangle {
    return this.normalizeBounds(bounds, BOOK_MIN_WIDTH, BOOK_MIN_HEIGHT);
  }

  private normalizeBounds(
    bounds: Electron.Rectangle,
    minWidth: number,
    minHeight: number
  ): Electron.Rectangle {
    return {
      ...bounds,
      width: Math.max(bounds.width, minWidth),
      height: Math.max(bounds.height, minHeight)
    };
  }

  private getExpandedBookBounds(
    bounds: Electron.Rectangle,
    workArea: Electron.Rectangle,
    dockEdge: TodoBook['windowState']['dockEdge'],
    gap: number
  ): Electron.Rectangle {
    const normalizedBounds = this.normalizeBookBounds(bounds);
    if (!dockEdge) {
      return normalizedBounds;
    }

    return this.normalizeBookBounds(getExpandedBounds(normalizedBounds, workArea, dockEdge, gap));
  }

  private sameBounds(left: Electron.Rectangle, right: Electron.Rectangle): boolean {
    return (
      left.x === right.x &&
      left.y === right.y &&
      left.width === right.width &&
      left.height === right.height
    );
  }

  private closeBookWindows(bookId: string): void {
    this.clearCollapseTimer(bookId);
    const pair = this.bookWindows.get(bookId);
    if (!pair) {
      return;
    }

    this.bookWindows.delete(bookId);
    this.forceClosingBookIds.add(bookId);
    try {
      if (!pair.handle.isDestroyed()) {
        pair.handle.destroy();
      }
      if (!pair.book.isDestroyed()) {
        pair.book.destroy();
      }
    } finally {
      this.forceClosingBookIds.delete(bookId);
    }
  }

  private broadcast(snapshot: AppSnapshot): void {
    this.managerWindow?.webContents.send('todobook:state', snapshot);
    for (const pair of this.bookWindows.values()) {
      pair.book.webContents.send('todobook:state', snapshot);
      pair.handle.webContents.send('todobook:state', snapshot);
    }
  }
}

