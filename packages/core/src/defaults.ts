import type {
  AppPreferences,
  AppSnapshot,
  BookAppearanceSettings,
  BookBehaviorSettings,
  BookTemplate,
  BookUiState,
  BookWindowState,
  TaskGroup,
  TaskItem,
  TodoBook
} from './types';

const INITIAL_VERSION = 2;

export const DEFAULT_RIGHT_HANDLE_OFFSET_PX = -32;

function createId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function createDefaultPreferences(): AppPreferences {
  return {
    themeMode: 'system',
    managerBounds: { x: 160, y: 120, width: 1320, height: 860 },
    launchAtLogin: false,
    autoCheckUpdates: true,
    autoInstallUpdates: false,
    updateManifestUrl: ''
  };
}

export function createDefaultAppearance(): BookAppearanceSettings {
  return {
    opacity: 0.9,
    alwaysOnTop: true,
    tintHue: 210,
    tintStrength: 0.36,
    density: 'compact',
    taskFontScale: 1.0
  };
}

export function createDefaultBehavior(): BookBehaviorSettings {
  return {
    taskClickAction: 'open-detail',
    expandedGap: 18,
    edgePeekThickness: 10,
    edgeTriggerDistance: 18,
    rightHandleOffsetPx: DEFAULT_RIGHT_HANDLE_OFFSET_PX,
    handleLength: 108,
    autoHideDelayMs: 620
  };
}

export function migrateSnapshot(snapshot: AppSnapshot): AppSnapshot {
  const migrated = structuredClone(snapshot);
  const shouldNormalizeRightHandleOffset = migrated.version < 2;
  migrated.preferences = {
    ...createDefaultPreferences(),
    ...migrated.preferences
  };

  migrated.version = INITIAL_VERSION;
  migrated.books = migrated.books.map((book) => ({
    ...book,
    behavior: {
      ...book.behavior,
      rightHandleOffsetPx: shouldNormalizeRightHandleOffset || typeof book.behavior.rightHandleOffsetPx !== 'number'
        ? DEFAULT_RIGHT_HANDLE_OFFSET_PX
        : book.behavior.rightHandleOffsetPx
    }
  }));
  migrated.templates = migrated.templates.map((template) => ({
    ...template,
    snapshot: {
      ...template.snapshot,
      behavior: {
        ...template.snapshot.behavior,
        rightHandleOffsetPx:
          shouldNormalizeRightHandleOffset || typeof template.snapshot.behavior.rightHandleOffsetPx !== 'number'
            ? DEFAULT_RIGHT_HANDLE_OFFSET_PX
            : template.snapshot.behavior.rightHandleOffsetPx
      }
    }
  }));

  return migrated;
}

export function createDefaultBookUiState(): BookUiState {
  return {
    page: 'list',
    activeTaskId: null,
    settingsTab: 'appearance'
  };
}

export function createDefaultBookWindowState(): BookWindowState {
  return {
    bounds: { x: 80, y: 120, width: 440, height: 620 },
    lastExpandedBounds: { x: 80, y: 120, width: 440, height: 620 },
    lastHandleBounds: null,
    dockEdge: null,
    collapsed: false,
    isOpen: true
  };
}

export function createGroup(title: string, sortOrder: number): TaskGroup {
  return {
    id: createId('group'),
    title,
    collapsed: false,
    sortOrder
  };
}

export function createTask(groupId: string, sortOrder: number, title = '新任务'): TaskItem {
  const timestamp = nowIso();
  return {
    id: createId('task'),
    groupId,
    restoreGroupId: null,
    title,
    body: '',
    notes: '',
    deadline: null,
    completed: false,
    displayMode: 'title-summary',
    sortOrder,
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

export function createDefaultBook(name = 'TodoBook'): TodoBook {
  const timestamp = nowIso();
  const inbox = createGroup('收件箱', 0);
  const working = createGroup('进行中', 1);

  return {
    id: createId('book'),
    name,
    groups: [inbox, working],
    tasks: [
      {
        ...createTask(inbox.id, 0, '整理今天的关键任务'),
        body: '把必须推进的工作压缩成少量明确动作，避免清单过度膨胀。',
        notes: '先写最重要的三项。',
        deadline: timestamp.slice(0, 10)
      },
      {
        ...createTask(working.id, 0, '检查停靠与缩边状态'),
        body: '确认缩回、唤起和继续编辑时不会丢失当前界面状态。',
        notes: '重点验证编辑页恢复。',
        deadline: null
      }
    ],
    appearance: createDefaultAppearance(),
    behavior: createDefaultBehavior(),
    uiState: createDefaultBookUiState(),
    windowState: createDefaultBookWindowState(),
    templateSourceId: null,
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

export function createDefaultTemplate(name = '专注模板'): BookTemplate {
  const timestamp = nowIso();
  return {
    id: createId('template'),
    name,
    snapshot: {
      appearance: {
        ...createDefaultAppearance(),
        opacity: 0.86,
        tintHue: 206
      },
      behavior: {
        ...createDefaultBehavior(),
        expandedGap: 22
      },
      includeStructure: true,
      groups: [
        { id: createId('tpl-group'), title: '收集', sortOrder: 0 },
        { id: createId('tpl-group'), title: '执行', sortOrder: 1 },
        { id: createId('tpl-group'), title: '回看', sortOrder: 2 }
      ]
    },
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

export function createDefaultSnapshot(): AppSnapshot {
  return {
    version: INITIAL_VERSION,
    preferences: createDefaultPreferences(),
    books: [createDefaultBook()],
    templates: [createDefaultTemplate()]
  };
}
