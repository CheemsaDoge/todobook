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
  createDefaultBook,
  detectDockEdge,
  formatTaskForClipboard,
  getClosestDockEdge,
  getCollapsedBounds,
  getExpandedBounds,
  getHandleInteractionBounds as getCoreHandleInteractionBounds,
  getHandleWindowBounds as getCoreHandleWindowBounds,
  inflateRect,
  pointInsideRect,
  resolveHandleTrackThickness,
  resolveHandleTriggerDistance,
  resolveHandleVisibleThickness
} from '@todobook/core';
import type { AppSnapshot, LaunchContext, TaskItem, TodoBook, UpdateStatus, WindowKind } from '@todobook/core';
import { SnapshotRepository } from './repository';
import {
  getExpandedDockHoverDecision,
  getDockDetectionThreshold,
  hasActiveDockRuntimeCandidate,
  shouldClearDockRuntimeState
} from './dock-runtime';

interface WindowManagerOptions {
  repository: SnapshotRepository;
  preloadPath: string;
  rendererUrl?: string;
  rendererHtmlPath: string;
  trayIconPath: string;
}

interface BootstrapOptions {
  showManagerOnStartup: boolean;
}

interface BookWindowPair {
  book: BrowserWindow;
  handle: BrowserWindow;
}

interface DockRuntimeState {
  liveBounds: Electron.Rectangle;
  settledDockEdge: NonNullable<TodoBook['windowState']['dockEdge']> | null;
  settledExpandedBounds: Electron.Rectangle | null;
  visibleHandleBounds: Electron.Rectangle | null;
  handleWindowBounds: Electron.Rectangle | null;
  visualState: 'expanded' | 'collapsed';
  interactionUntil: number;
  collapseTimer: NodeJS.Timeout | null;
  settleTimer: NodeJS.Timeout | null;
}

type SyncReason = 'passive' | 'focus' | 'hover';

const HANDLE_HIT_LENGTH_PADDING = 24;
const HANDLE_REVEAL_STICKY_MS = 280;
const WINDOW_DOCK_SETTLE_MS = 180;
const WINDOW_DOCK_SETTLE_RETRY_MS = 64;
const WINDOW_DOCK_INTERACTION_DEBOUNCE_MS = 320;
const MANAGER_MIN_WIDTH = 760;
const MANAGER_MIN_HEIGHT = 520;
const BOOK_MIN_WIDTH = 320;
const BOOK_MIN_HEIGHT = 360;
const BOOK_TOP_LEVEL = 'floating';
const HANDLE_TOP_LEVEL = 'pop-up-menu';

export class WindowManager {
  private readonly repository: SnapshotRepository;
  private readonly preloadPath: string;
  private readonly rendererUrl?: string;
  private readonly rendererHtmlPath: string;
  private readonly trayIconPath: string;
  private managerWindow: BrowserWindow | null = null;
  private tray: Tray | null = null;
  private readonly bookWindows = new Map<string, BookWindowPair>();
  private readonly dockRuntimeStates = new Map<string, DockRuntimeState>();
  private readonly hoverStickyUntil = new Map<string, number>();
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

  async bootstrap(snapshot: AppSnapshot, options: BootstrapOptions): Promise<void> {
    this.createTray();
    this.managerWindow = this.createManagerWindow(snapshot);

    for (const book of snapshot.books.filter((candidate) => candidate.windowState.isOpen)) {
      this.createBookWindows(book);
      this.syncWindow(book, 'passive');
    }

    if (options.showManagerOnStartup) {
      this.showManager();
    } else {
      this.managerWindow.hide();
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
    const hydratedBook = this.hydrateBookWindowState(book);
    const snapshot = await this.repository.upsertBook(hydratedBook);
    this.syncWindow(hydratedBook, 'passive');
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

  async setLaunchAtLogin(enabled: boolean): Promise<AppSnapshot> {
    const snapshot = this.repository.getSnapshot();
    snapshot.preferences.launchAtLogin = enabled;
    const next = await this.repository.replaceSnapshot(snapshot);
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

    this.clearDockRuntimeState(bookId);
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
      book.windowState.lastHandleBounds = this.getVisibleHandleBounds(book, expandedBounds, workArea);
    }, 'focus');
  }

  async revealBookFromHandle(bookId: string): Promise<AppSnapshot> {
    this.clearCollapseTimer(bookId);
    this.hoverStickyUntil.set(bookId, Date.now() + HANDLE_REVEAL_STICKY_MS);
    const snapshot = this.repository.getSnapshot();
    const current = snapshot.books.find((candidate) => candidate.id === bookId);
    const pair = current ? this.bookWindows.get(bookId) : null;
    const runtime = current ? this.dockRuntimeStates.get(bookId) : null;
    const runtimeVisualState = runtime?.visualState ?? (current?.windowState.collapsed ? 'collapsed' : 'expanded');
    if (!current || !pair || !current.windowState.isOpen || runtimeVisualState === 'expanded') {
      return snapshot;
    }

    const lastExpandedBounds = this.normalizeBookBounds(runtime?.settledExpandedBounds ?? current.windowState.lastExpandedBounds);
    const workArea = screen.getDisplayMatching(lastExpandedBounds).workArea;
    const dockEdge = runtime?.settledDockEdge ?? current.windowState.dockEdge ?? getClosestDockEdge(lastExpandedBounds, workArea);
    const expandedBounds = this.getExpandedBookBounds(
      lastExpandedBounds,
      workArea,
      dockEdge,
      current.behavior.expandedGap
    );
    const nextRuntime = this.getOrCreateDockRuntimeState(bookId, expandedBounds);
    nextRuntime.settledDockEdge = dockEdge;
    nextRuntime.settledExpandedBounds = expandedBounds;
    nextRuntime.visibleHandleBounds = this.getVisibleHandleBounds(
      {
        ...current,
        windowState: {
          ...current.windowState,
          dockEdge
        }
      },
      expandedBounds,
      workArea
    );
    nextRuntime.handleWindowBounds = this.getHandleWindowBounds(
      {
        ...current,
        windowState: {
          ...current.windowState,
          dockEdge
        }
      },
      nextRuntime.visibleHandleBounds,
      workArea
    );
    nextRuntime.visualState = 'expanded';
    nextRuntime.interactionUntil = Date.now() + WINDOW_DOCK_INTERACTION_DEBOUNCE_MS;
    this.applyWindowBounds(bookId, pair.book, expandedBounds);
    if (pair.handle.isVisible()) {
      pair.handle.hide();
    }
    this.showWindow(pair.book, false);
    this.refreshVisibleWindowZOrder(current, pair, 'book');
    this.logDockEvent(bookId, 'reveal-runtime-expanded', {
      dockEdge,
      expandedBounds
    });

    return this.patchBook(bookId, (book) => {
      book.windowState.dockEdge = dockEdge;
      book.windowState.isOpen = true;
      book.windowState.collapsed = false;
      book.windowState.bounds = expandedBounds;
      book.windowState.lastExpandedBounds = expandedBounds;
      book.windowState.lastHandleBounds = nextRuntime.visibleHandleBounds;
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
    const visibleHandleBounds = book.windowState.lastHandleBounds ??
      (book.windowState.dockEdge
        ? this.getVisibleHandleBounds(book, initialExpandedBounds, workArea)
        : {
            x: initialExpandedBounds.x,
            y: initialExpandedBounds.y,
            width: this.getVisibleHandleThickness(book),
            height: book.behavior.handleLength
          });
    const handleWindowBounds = this.getHandleWindowBounds(book, visibleHandleBounds, workArea);
    const handleWindow = new BrowserWindow({
      x: handleWindowBounds.x,
      y: handleWindowBounds.y,
      width: handleWindowBounds.width,
      height: handleWindowBounds.height,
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

    const liveBounds = this.normalizeBookBounds(window.getBounds());
    const runtime = this.getOrCreateDockRuntimeState(bookId, liveBounds);
    this.clearCollapseTimer(bookId);
    this.hoverStickyUntil.delete(bookId);
    runtime.interactionUntil = Date.now() + WINDOW_DOCK_INTERACTION_DEBOUNCE_MS;
    this.logDockEvent(bookId, 'persist-window', {
      liveBounds,
      interactionUntil: runtime.interactionUntil
    });
    this.scheduleDockSettle(bookId, window);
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
    this.syncWindowZOrder(pair, book.appearance.alwaysOnTop);

    const anchorBounds = this.normalizeBookBounds(book.windowState.lastExpandedBounds);
    const workArea = screen.getDisplayMatching(anchorBounds).workArea;
    const expandedBounds = this.getExpandedBookBounds(
      anchorBounds,
      workArea,
      book.windowState.dockEdge,
      book.behavior.expandedGap
    );
    const runtime = this.getOrCreateDockRuntimeState(book.id, expandedBounds);
    runtime.liveBounds = expandedBounds;
    runtime.settledDockEdge = book.windowState.dockEdge;
    runtime.settledExpandedBounds = book.windowState.dockEdge ? expandedBounds : null;
    runtime.visibleHandleBounds = book.windowState.dockEdge
      ? this.getVisibleHandleBounds(book, expandedBounds, workArea)
      : null;
    runtime.handleWindowBounds =
      book.windowState.dockEdge && runtime.visibleHandleBounds
        ? this.getHandleWindowBounds(book, runtime.visibleHandleBounds, workArea)
        : null;
    runtime.visualState = book.windowState.collapsed && book.windowState.dockEdge ? 'collapsed' : 'expanded';

    if (book.windowState.collapsed && book.windowState.dockEdge) {
      const handleWindowBounds = runtime.handleWindowBounds ?? this.getHandleWindowBounds(book, runtime.visibleHandleBounds!, workArea);
      this.applyWindowBounds(book.id, pair.handle, handleWindowBounds);
      if (pair.book.isVisible()) {
        pair.book.hide();
      }
      this.showWindow(pair.handle, false);
      this.refreshVisibleWindowZOrder(book, pair, 'handle');
      return;
    }

    this.applyWindowBounds(book.id, pair.book, expandedBounds);
    if (pair.handle.isVisible()) {
      pair.handle.hide();
    }
    this.showWindow(pair.book, reason === 'focus');
    this.refreshVisibleWindowZOrder(book, pair, 'book');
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

  private syncWindowZOrder(pair: BookWindowPair, alwaysOnTop: boolean): void {
    pair.book.setAlwaysOnTop(alwaysOnTop, process.platform === 'win32' ? BOOK_TOP_LEVEL : 'normal');
    pair.handle.setAlwaysOnTop(true, process.platform === 'win32' ? HANDLE_TOP_LEVEL : 'normal');
  }

  private tickDockedWindows(): void {
    const snapshot = this.repository.getSnapshot();
    const cursor = screen.getCursorScreenPoint();
    const now = Date.now();

    for (const book of snapshot.books) {
      if (!book.windowState.isOpen) {
        this.clearDockRuntimeState(book.id);
        continue;
      }

      const pair = this.bookWindows.get(book.id);
      if (!pair) {
        continue;
      }

      const snapshotExpandedBounds = this.normalizeBookBounds(book.windowState.lastExpandedBounds);
      const existingRuntime = this.dockRuntimeStates.get(book.id);
      const runtimeVisualState = existingRuntime?.visualState ?? (book.windowState.collapsed ? 'collapsed' : 'expanded');
      const liveBookBounds = runtimeVisualState === 'collapsed'
        ? existingRuntime?.settledExpandedBounds ?? snapshotExpandedBounds
        : pair.book.isDestroyed()
          ? snapshotExpandedBounds
          : this.normalizeBookBounds(pair.book.getBounds());
      const workArea = screen.getDisplayMatching(liveBookBounds).workArea;
      const dockDetectionThreshold = getDockDetectionThreshold(book.behavior.expandedGap);
      const liveDockEdge = runtimeVisualState === 'collapsed'
        ? existingRuntime?.settledDockEdge ?? book.windowState.dockEdge ?? detectDockEdge(snapshotExpandedBounds, workArea, dockDetectionThreshold)
        : detectDockEdge(liveBookBounds, workArea, dockDetectionThreshold);

      const lifecycleState = {
        isOpen: true,
        collapsed: runtimeVisualState === 'collapsed',
        liveDockEdge,
        settledDockEdge: existingRuntime?.settledDockEdge ?? null,
        hasSettleTimer: Boolean(existingRuntime?.settleTimer),
        hasCollapseTimer: Boolean(existingRuntime?.collapseTimer)
      };
      if (shouldClearDockRuntimeState(lifecycleState)) {
        if (existingRuntime) {
          this.logDockEvent(book.id, 'runtime-cleared', {
            reason: 'no-active-runtime-or-live-dock',
            liveBookBounds
          });
        }
        this.clearDockRuntimeState(book.id);
        continue;
      }
      if (!hasActiveDockRuntimeCandidate(lifecycleState)) {
        continue;
      }

      const runtime = this.getOrCreateDockRuntimeState(book.id, liveBookBounds);
      runtime.liveBounds = liveBookBounds;
      const effectiveDockEdge = liveDockEdge ?? runtime.settledDockEdge ?? book.windowState.dockEdge;
      if (!effectiveDockEdge) {
        this.logDockEvent(book.id, 'tick-waiting-for-settle', {
          liveBookBounds,
          hasSettleTimer: Boolean(runtime.settleTimer)
        });
        continue;
      }

      const liveBook = {
        ...book,
        windowState: {
          ...book.windowState,
          dockEdge: effectiveDockEdge
        }
      } satisfies TodoBook;
      const expandedBounds = this.getExpandedBookBounds(
        runtimeVisualState === 'collapsed' ? snapshotExpandedBounds : liveBookBounds,
        workArea,
        effectiveDockEdge,
        book.behavior.expandedGap
      );
      runtime.settledDockEdge = effectiveDockEdge;
      runtime.settledExpandedBounds = expandedBounds;
      runtime.visibleHandleBounds = this.getVisibleHandleBounds(liveBook, expandedBounds, workArea);
      runtime.handleWindowBounds = this.getHandleWindowBounds(liveBook, runtime.visibleHandleBounds, workArea);
      const handleHoverBounds = this.getHandleHoverBounds(
        liveBook,
        runtime.visibleHandleBounds,
        effectiveDockEdge,
        workArea
      );
      const hoverZone = this.getExpandedHoverZone(expandedBounds, handleHoverBounds);
      const stickyUntil = this.hoverStickyUntil.get(book.id) ?? 0;
      const stickyActive = stickyUntil > now;
      const interactionActive = runtime.interactionUntil > now;

      if (runtimeVisualState === 'collapsed') {
        if (pointInsideRect(cursor, handleHoverBounds)) {
          this.hoverStickyUntil.set(book.id, now + HANDLE_REVEAL_STICKY_MS);
          void this.revealBookFromHandle(book.id);
        } else if (!stickyActive) {
          this.hoverStickyUntil.delete(book.id);
        }
        continue;
      }

      if (interactionActive) {
        this.clearCollapseTimer(book.id);
        continue;
      }

      const hoverDecision = getExpandedDockHoverDecision({
        insideHoverZone: pointInsideRect(cursor, hoverZone),
        insideHandleHover: pointInsideRect(cursor, handleHoverBounds),
        stickyActive
      });

      if (hoverDecision.keepExpanded) {
        this.clearCollapseTimer(book.id);
        if (hoverDecision.refreshSticky) {
          this.hoverStickyUntil.set(book.id, now + HANDLE_REVEAL_STICKY_MS);
        }
        continue;
      }

      this.hoverStickyUntil.delete(book.id);

      if (!runtime.collapseTimer) {
        runtime.collapseTimer = setTimeout(() => {
          const latestRuntime = this.dockRuntimeStates.get(book.id);
          if (!latestRuntime?.settledDockEdge || !latestRuntime.settledExpandedBounds || !latestRuntime.visibleHandleBounds) {
            return;
          }
          const settledExpandedBounds = latestRuntime.settledExpandedBounds;
          const visibleHandleBounds = latestRuntime.visibleHandleBounds;
          const settledDockEdge = latestRuntime.settledDockEdge;
          const latestPair = this.bookWindows.get(book.id);

          this.logDockEvent(book.id, 'collapse-commit', {
            settledDockEdge,
            expandedBounds: settledExpandedBounds,
            visibleHandleBounds
          });
          latestRuntime.visualState = 'collapsed';
          latestRuntime.interactionUntil = 0;
          if (latestPair && !latestPair.handle.isDestroyed()) {
            const handleWindowBounds = latestRuntime.handleWindowBounds ?? this.getHandleWindowBounds(
              {
                ...book,
                windowState: {
                  ...book.windowState,
                  dockEdge: settledDockEdge
                }
              },
              visibleHandleBounds,
              screen.getDisplayMatching(settledExpandedBounds).workArea
            );
            this.applyWindowBounds(book.id, latestPair.handle, handleWindowBounds);
            if (!latestPair.book.isDestroyed() && latestPair.book.isVisible()) {
              latestPair.book.hide();
            }
            this.showWindow(latestPair.handle, false);
            this.refreshVisibleWindowZOrder(book, latestPair, 'handle');
          }
          void this.patchBook(book.id, (draft) => {
            draft.windowState.collapsed = true;
            draft.windowState.bounds = settledExpandedBounds;
            draft.windowState.lastExpandedBounds = settledExpandedBounds;
            draft.windowState.lastHandleBounds = visibleHandleBounds;
            draft.windowState.dockEdge = settledDockEdge;
          }, 'passive').finally(() => {
            const nextRuntime = this.dockRuntimeStates.get(book.id);
            if (nextRuntime) {
              nextRuntime.collapseTimer = null;
            }
            this.hoverStickyUntil.delete(book.id);
          });
        }, book.behavior.autoHideDelayMs);
        this.logDockEvent(book.id, 'collapse-scheduled', {
          autoHideDelayMs: book.behavior.autoHideDelayMs,
          settledDockEdge: runtime.settledDockEdge,
          expandedBounds: runtime.settledExpandedBounds
        });
      }
    }
  }

  private clearCollapseTimer(bookId: string): void {
    const runtime = this.dockRuntimeStates.get(bookId);
    if (runtime?.collapseTimer) {
      clearTimeout(runtime.collapseTimer);
      runtime.collapseTimer = null;
    }
  }

  private clearDockRuntimeState(bookId: string): void {
    this.clearCollapseTimer(bookId);
    this.clearDockSettleTimer(bookId);
    this.hoverStickyUntil.delete(bookId);
    this.dockRuntimeStates.delete(bookId);
  }

  private scheduleDockSettle(bookId: string, window: BrowserWindow, delayMs = WINDOW_DOCK_SETTLE_MS): void {
    this.clearDockSettleTimer(bookId);
    const runtime = this.getOrCreateDockRuntimeState(bookId, this.normalizeBookBounds(window.getBounds()));
    runtime.settleTimer = setTimeout(() => {
      void this.finalizeDockedPlacement(bookId, window);
    }, delayMs);
  }

  private clearDockSettleTimer(bookId: string): void {
    const runtime = this.dockRuntimeStates.get(bookId);
    if (runtime?.settleTimer) {
      clearTimeout(runtime.settleTimer);
      runtime.settleTimer = null;
    }
  }

  private async finalizeDockedPlacement(bookId: string, window: BrowserWindow): Promise<void> {
    this.clearDockSettleTimer(bookId);
    if (window.isDestroyed()) {
      return;
    }

    if (this.boundsWriteLock.has(bookId)) {
      this.logDockEvent(bookId, 'finalize-retry', {
        reason: 'bounds-write-lock'
      });
      this.scheduleDockSettle(bookId, window, WINDOW_DOCK_SETTLE_RETRY_MS);
      return;
    }

    const snapshot = this.repository.getSnapshot();
    const book = snapshot.books.find((candidate) => candidate.id === bookId);
    if (!book) {
      return;
    }

    const bounds = this.normalizeBookBounds(window.getBounds());
    const runtime = this.getOrCreateDockRuntimeState(bookId, bounds);
    const workArea = screen.getDisplayMatching(bounds).workArea;
    const dockEdge = detectDockEdge(bounds, workArea, getDockDetectionThreshold(book.behavior.expandedGap));
    const expandedBounds = this.getExpandedBookBounds(bounds, workArea, dockEdge, book.behavior.expandedGap);

    if (dockEdge) {
      const dockedBook = {
        ...book,
        windowState: {
          ...book.windowState,
          dockEdge
        }
      } satisfies TodoBook;
      const visibleHandleBounds = this.getVisibleHandleBounds(dockedBook, expandedBounds, workArea);
      const handleWindowBounds = this.getHandleWindowBounds(dockedBook, visibleHandleBounds, workArea);
      runtime.settledDockEdge = dockEdge;
      runtime.settledExpandedBounds = expandedBounds;
      runtime.visibleHandleBounds = visibleHandleBounds;
      runtime.handleWindowBounds = handleWindowBounds;
      runtime.liveBounds = expandedBounds;
      runtime.visualState = 'expanded';
      runtime.interactionUntil = Date.now() + WINDOW_DOCK_INTERACTION_DEBOUNCE_MS;
      this.applyWindowBounds(bookId, window, expandedBounds);
      this.logDockEvent(bookId, 'finalize-docked', {
        dockEdge,
        liveBounds: bounds,
        expandedBounds,
        visibleHandleBounds,
        handleWindowBounds
      });
    } else {
      runtime.settledDockEdge = null;
      runtime.settledExpandedBounds = null;
      runtime.visibleHandleBounds = null;
      runtime.handleWindowBounds = null;
      runtime.visualState = 'expanded';
      this.logDockEvent(bookId, 'finalize-undocked', {
        liveBounds: bounds
      });
    }

    book.windowState.bounds = expandedBounds;
    book.windowState.lastExpandedBounds = expandedBounds;
    book.windowState.lastHandleBounds = runtime.visibleHandleBounds;
    book.windowState.dockEdge = dockEdge;
    book.windowState.collapsed = false;
    book.windowState.isOpen = true;
    book.updatedAt = new Date().toISOString();

    if (!dockEdge) {
      this.clearCollapseTimer(bookId);
      this.hoverStickyUntil.delete(bookId);
    }

    const next = await this.repository.upsertBook(book);
    this.syncWindow(book, 'passive');
    this.broadcast(next);
  }

  private getVisibleHandleBounds(
    book: TodoBook,
    expandedBounds: Electron.Rectangle,
    workArea: Electron.Rectangle
  ): Electron.Rectangle {
    const dockEdge = book.windowState.dockEdge ?? getClosestDockEdge(expandedBounds, workArea);
    return getCollapsedBounds(
      expandedBounds,
      workArea,
      dockEdge,
      {
        gap: book.behavior.expandedGap,
        peekThickness: this.getVisibleHandleThickness(book),
        handleLength: book.behavior.handleLength,
        rightOffsetPx: dockEdge === 'right' ? book.behavior.rightHandleOffsetPx ?? 0 : 0
      }
    );
  }

  private getHandleWindowBounds(
    book: TodoBook,
    visibleBounds: Electron.Rectangle,
    workArea: Electron.Rectangle
  ): Electron.Rectangle {
    const dockEdge = book.windowState.dockEdge ?? getClosestDockEdge(visibleBounds, workArea);
    return getCoreHandleWindowBounds(visibleBounds, workArea, dockEdge, this.getHandleHitThickness(book));
  }

  private getHandleHoverBounds(
    book: TodoBook,
    visibleBounds: Electron.Rectangle,
    dockEdge: NonNullable<TodoBook['windowState']['dockEdge']>,
    workArea: Electron.Rectangle
  ): Electron.Rectangle {
    const interactionBounds = getCoreHandleInteractionBounds(
      visibleBounds,
      dockEdge,
      this.getHandleTrackThickness(book),
      this.getHandleTriggerDistance(book)
    );
    const isVertical = dockEdge === 'left' || dockEdge === 'right';

    if (isVertical) {
      const height = Math.min(workArea.height, interactionBounds.height + HANDLE_HIT_LENGTH_PADDING * 2);
      const centeredY = interactionBounds.y - Math.max(0, Math.floor((height - interactionBounds.height) / 2));
      const clampedY = Math.min(Math.max(centeredY, workArea.y), workArea.y + workArea.height - height);
      return {
        ...interactionBounds,
        y: clampedY,
        height
      };
    }

    const width = Math.min(workArea.width, interactionBounds.width + HANDLE_HIT_LENGTH_PADDING * 2);
    const centeredX = interactionBounds.x - Math.max(0, Math.floor((width - interactionBounds.width) / 2));
    const clampedX = Math.min(Math.max(centeredX, workArea.x), workArea.x + workArea.width - width);
    return {
      ...interactionBounds,
      x: clampedX,
      width
    };
  }

  private getExpandedHoverZone(
    expandedBounds: Electron.Rectangle,
    handleHoverBounds: Electron.Rectangle
  ): Electron.Rectangle {
    const bookHoverBounds = inflateRect(expandedBounds, 18);
    const left = Math.min(bookHoverBounds.x, handleHoverBounds.x);
    const top = Math.min(bookHoverBounds.y, handleHoverBounds.y);
    const right = Math.max(bookHoverBounds.x + bookHoverBounds.width, handleHoverBounds.x + handleHoverBounds.width);
    const bottom = Math.max(bookHoverBounds.y + bookHoverBounds.height, handleHoverBounds.y + handleHoverBounds.height);
    return {
      x: left,
      y: top,
      width: right - left,
      height: bottom - top
    };
  }

  private getVisibleHandleThickness(book: TodoBook): number {
    return resolveHandleVisibleThickness(book.behavior.edgePeekThickness);
  }

  private getHandleTrackThickness(book: TodoBook): number {
    return resolveHandleTrackThickness(book.behavior.edgePeekThickness);
  }

  private getHandleTriggerDistance(book: TodoBook): number {
    return resolveHandleTriggerDistance(book.behavior.edgeTriggerDistance);
  }

  private getHandleHitThickness(book: TodoBook): number {
    return this.getVisibleHandleThickness(book) + this.getHandleTriggerDistance(book);
  }

  private getOrCreateDockRuntimeState(bookId: string, liveBounds: Electron.Rectangle): DockRuntimeState {
    const existing = this.dockRuntimeStates.get(bookId);
    if (existing) {
      existing.liveBounds = liveBounds;
      return existing;
    }

    const created: DockRuntimeState = {
      liveBounds,
      settledDockEdge: null,
      settledExpandedBounds: null,
      visibleHandleBounds: null,
      handleWindowBounds: null,
      visualState: 'expanded',
      interactionUntil: 0,
      collapseTimer: null,
      settleTimer: null
    };
    this.dockRuntimeStates.set(bookId, created);
    return created;
  }

  private logDockEvent(bookId: string, phase: string, payload: Record<string, unknown>): void {
    console.log(
      '[todobook:dock]',
      JSON.stringify({
        at: new Date().toISOString(),
        bookId,
        phase,
        ...payload
      })
    );
  }

  private refreshVisibleWindowZOrder(
    book: TodoBook,
    pair: BookWindowPair,
    visibleWindow: 'book' | 'handle'
  ): void {
    if (process.platform !== 'win32') {
      return;
    }

    if (visibleWindow === 'handle') {
      pair.handle.moveTop();
      return;
    }

    if (book.appearance.alwaysOnTop) {
      pair.book.moveTop();
    }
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

  private hydrateBookWindowState(book: TodoBook): TodoBook {
    const pair = this.bookWindows.get(book.id);
    const runtime = this.dockRuntimeStates.get(book.id);
    const runtimeVisualState = runtime?.visualState ?? (book.windowState.collapsed ? 'collapsed' : 'expanded');
    const baseBounds = runtimeVisualState === 'collapsed'
      ? runtime?.settledExpandedBounds ?? this.normalizeBookBounds(book.windowState.lastExpandedBounds)
      : pair && !pair.book.isDestroyed()
        ? this.normalizeBookBounds(pair.book.getBounds())
        : this.normalizeBookBounds(book.windowState.lastExpandedBounds);
    const dockEdge = book.windowState.dockEdge;
    const workArea = screen.getDisplayMatching(baseBounds).workArea;
    const expandedBounds = this.getExpandedBookBounds(baseBounds, workArea, dockEdge, book.behavior.expandedGap);
    const bookForHandle = dockEdge
      ? {
          ...book,
          windowState: {
            ...book.windowState,
            dockEdge
          }
        }
      : book;

    return {
      ...book,
      windowState: {
        ...book.windowState,
        bounds: expandedBounds,
        lastExpandedBounds: expandedBounds,
        lastHandleBounds: dockEdge ? this.getVisibleHandleBounds(bookForHandle, expandedBounds, workArea) : null
      }
    };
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
    this.clearDockRuntimeState(bookId);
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

  broadcastUpdateStatus(status: UpdateStatus): void {
    this.managerWindow?.webContents.send('todobook:update-status', status);
    for (const pair of this.bookWindows.values()) {
      pair.book.webContents.send('todobook:update-status', status);
      pair.handle.webContents.send('todobook:update-status', status);
    }
  }
}

