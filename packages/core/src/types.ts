export type ThemeMode = 'system' | 'light' | 'dark';
export type WindowKind = 'manager' | 'book' | 'handle';
export type TaskDisplayMode = 'title-only' | 'title-summary' | 'title-full';
export type TaskClickAction = 'open-detail' | 'copy-field' | 'none';
export type DockEdge = 'left' | 'right' | 'top' | 'bottom' | null;
export type BookPage = 'list' | 'edit' | 'settings';
export type SettingsTab = 'appearance' | 'behavior' | 'templates';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TaskItem {
  id: string;
  groupId: string;
  restoreGroupId: string | null;
  title: string;
  body: string;
  notes: string;
  deadline: string | null;
  completed: boolean;
  displayMode: TaskDisplayMode;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface TaskGroup {
  id: string;
  title: string;
  collapsed: boolean;
  sortOrder: number;
}

export interface BookAppearanceSettings {
  opacity: number;
  alwaysOnTop: boolean;
  tintHue: number;
  tintStrength: number;
  density: 'airy' | 'compact';
  taskFontScale: number;
}

export interface BookBehaviorSettings {
  taskClickAction: TaskClickAction;
  expandedGap: number;
  edgePeekThickness: number;
  edgeTriggerDistance: number;
  rightHandleOffsetPx: number;
  handleLength: number;
  autoHideDelayMs: number;
}

export interface BookUiState {
  page: BookPage;
  activeTaskId: string | null;
  settingsTab: SettingsTab;
}

export interface BookWindowState {
  bounds: Rect;
  lastExpandedBounds: Rect;
  lastHandleBounds: Rect | null;
  dockEdge: DockEdge;
  collapsed: boolean;
  isOpen: boolean;
}

export interface TodoBook {
  id: string;
  name: string;
  groups: TaskGroup[];
  tasks: TaskItem[];
  appearance: BookAppearanceSettings;
  behavior: BookBehaviorSettings;
  uiState: BookUiState;
  windowState: BookWindowState;
  templateSourceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateGroupBlueprint {
  id: string;
  title: string;
  sortOrder: number;
}

export interface SettingsSnapshot {
  appearance: BookAppearanceSettings;
  behavior: BookBehaviorSettings;
  includeStructure: boolean;
  groups: TemplateGroupBlueprint[];
}

export interface BookTemplate {
  id: string;
  name: string;
  snapshot: SettingsSnapshot;
  createdAt: string;
  updatedAt: string;
}

export interface AppPreferences {
  themeMode: ThemeMode;
  managerBounds: Rect;
  launchAtLogin: boolean;
  autoCheckUpdates: boolean;
  autoInstallUpdates: boolean;
  updateManifestUrl: string;
}

export interface UpdateInfo {
  version: string;
  downloadUrl: string;
  notes: string | null;
  publishedAt: string | null;
  sha256: string | null;
}

export type UpdateStatusState =
  | 'idle'
  | 'unconfigured'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'ready'
  | 'applying'
  | 'error';

export interface UpdateStatus {
  state: UpdateStatusState;
  currentVersion: string;
  latestVersion: string | null;
  info: UpdateInfo | null;
  checkedAt: string | null;
  downloadedPath: string | null;
  error: string | null;
}

export interface AppSnapshot {
  version: number;
  preferences: AppPreferences;
  books: TodoBook[];
  templates: BookTemplate[];
}

export interface ExportBundle {
  version: number;
  exportedAt: string;
  scope: 'all' | 'book';
  preferences: AppPreferences | null;
  books: TodoBook[];
  templates: BookTemplate[];
}

export interface LaunchContext {
  kind: WindowKind;
  bookId: string | null;
}
