import React from 'react';
import { createPortal } from 'react-dom';
import ReactDOM from 'react-dom/client';
import type { AppSnapshot, BookTemplate, LaunchContext, TaskGroup, TaskItem, TodoBook, UpdateStatus } from '@todobook/core';
import {
  applyTemplateSnapshot,
  createDefaultBook,
  createDefaultSnapshot,
  createTemplateFromBook,
  DEFAULT_RIGHT_HANDLE_OFFSET_PX,
  getTaskPreview,
  resolveHandleTrackThickness,
  resolveHandleVisibleThickness,
  resolveHandleTriggerDistance
} from '@todobook/core';
import { DeveloperOnly, useDeveloperModeUnlock } from './developerMode';
import { buildTaskRenderItems, projectGroupDrag, projectTaskDrag } from './dragProjection';
import './styles.css';

type TodoBookBridge = Window['todobook'];
type BridgeMode = 'real' | 'mock' | 'missing';

type SystemGroupIds = {
  inboxId: string | null;
  completedId: string | null;
};

type TaskDraft = {
  bookId: string;
  taskId: string;
  isNew: boolean;
  initialGroupId: string;
  title: string;
  deadline: string;
  body: string;
  notes: string;
  displayMode: TaskItem['displayMode'];
  groupId: string;
};

type DragState =
  | { kind: 'task'; taskId: string; pointerId: number }
  | { kind: 'group'; groupId: string; pointerId: number }
  | null;

type TaskCopyField = 'title' | 'body' | 'notes' | 'deadline';

type TaskDropTarget = {
  groupId: string;
  taskId: string | null;
  position: 'before' | 'after' | 'end';
};

type GroupDropTarget = {
  groupId: string;
  position: 'before' | 'after';
};

type TaskDragLayout = {
  groups: Array<{ groupId: string; top: number; bottom: number }>;
  rows: Array<{ taskId: string; groupId: string; top: number; height: number; midY: number }>;
};

type GroupDragLayout = {
  groups: Array<{ groupId: string; top: number; height: number; midY: number }>;
};

type DragPreview =
  | {
      kind: 'task';
      taskId: string;
      groupId: string;
      width: number;
      height: number;
      x: number;
      y: number;
      offsetX: number;
      offsetY: number;
    }
  | {
      kind: 'group';
      groupId: string;
      width: number;
      height: number;
      x: number;
      y: number;
      offsetX: number;
      offsetY: number;
    }
  | null;

type DialogState =
  | { type: 'unsaved' }
  | { type: 'delete-group'; groupId: string; title: string }
  | null;

type TaskProjectionState = {
  draggedTaskId: string;
  sourceGroupId: string;
  draggedHeight: number;
  projection: ReturnType<typeof projectTaskDrag>;
};

type GroupProjectionState = {
  draggedGroupId: string;
  projection: ReturnType<typeof projectGroupDrag>;
};

type DropSettlingState =
  | { kind: 'task'; state: TaskProjectionState }
  | { kind: 'group'; state: GroupProjectionState }
  | null;

type OptimisticOrderState = {
  bookId: string;
  bookUpdatedAt: string;
  groupIds: string[];
  taskIdsByGroup: Record<string, string[]>;
};

const DRAG_HYSTERESIS_PX = 10;
const RIGHT_HANDLE_OFFSET_MIN = -40;
const RIGHT_HANDLE_OFFSET_MAX = 40;

const TEXT = {
  brand: 'TodoBook',
  manager: {
    title: '主控台',
    railTitle: '清单列表',
    currentBook: '当前书本',
    createPlaceholder: '新清单名称',
    emptyBooks: '还没有清单',
    sections: {
      operations: '显示控制',
      updates: '更新',
      appearance: '外观',
      behavior: '行为设置',
      templates: '模板套用'
    },
    actions: {
      create: '新建',
      rename: '重命名',
      importAll: '导入库',
      exportAll: '导出库',
      show: '显示',
      hide: '隐藏',
      redock: '重新吸附',
      export: '导出当前',
      delete: '删除',
      close: '关闭',
      checkUpdates: '检查更新',
      installUpdate: '更新'
    },
    fields: {
      launchAtLogin: '开机自启动',
      autoUpdate: '自动更新',
      disableAutoCheckUpdates: '禁用自动查询最新版本',
      updateManifestUrl: '更新源'
    },
    updates: {
      idle: '尚未检查',
      unconfigured: '未配置更新源',
      checking: '正在检查',
      available: '发现新版本',
      notAvailable: '已是最新',
      downloading: '正在下载',
      ready: '已下载',
      applying: '正在更新',
      error: '更新失败',
      current: '当前',
      latest: '最新',
      sourcePlaceholder: 'https://example.com/todobook/latest.json'
    }
  },
  book: {
    listTitle: '待办列表',
    detailTitle: '任务属性',
    settingsTitle: '视图参数',
    emptyTasks: '当前清单无活动任务',
    buttons: {
      manager: '主界面',
      settings: '配置',
      close: '隐藏',
      back: '返回',
      newTask: '+ 任务',
      newTaskInGroup: '新任务',
      newGroup: '+ 分组',
      save: '保存',
      saveAndBack: '保存并返回',
      discard: '不保存',
      cancel: '取消',
      delete: '删除',
      renameGroup: '重命名',
      deleteGroup: '删除分组',
      sortByDeadline: '按日期排序',
      edit: '编辑',
      copy: '复制',
      drag: '排序'
    },
    fields: {
      title: '标题',
      deadline: '截止日期',
      body: '正文内容',
      notes: '备注信息',
      displayMode: '呈现模式',
      group: '所属分组',
      opacity: '不透明度',
      alwaysOnTop: '窗口顶置',
      tintHue: '色相偏置',
      tintStrength: '色强度',
      density: '信息密度',
      taskFontScale: '任务字号',
      expandedGap: '展开间距',
      edgePeekThickness: '细边露出宽度',
      edgeTriggerDistance: '边缘触发距离',
      handleLength: '句柄长度',
      autoHideDelayMs: '自动隐藏延时',
      taskClickAction: '点击响应'
    },
    taskActions: {
      copy: '复制',
      edit: '编辑',
      drag: '拖动排序',
      complete: '归档'
    },
    taskMetaLabels: {
      deadline: '截止',
      notes: '备注',
      completedGroup: '已完成',
      inbox: '收件箱'
    },
    unsavedDialog: {
      title: '存在未保存改动',
      body: '当前任务还有未保存内容，返回前请选择处理方式。',
      saveAndBack: '保存并返回',
      discard: '不保存',
      cancel: '取消'
    },
    copyFeedback: {
      success: '复制成功'
    }
  },
  options: {
    taskClickAction: {
      'open-detail': '进入详情',
      'copy-field': '复制对应字段',
      none: '不处理'
    },
    displayMode: {
      'title-only': '仅标题',
      'title-summary': '标题 + 摘要',
      'title-full': '标题 + 全文'
    },
    density: {
      compact: '紧凑',
      airy: '舒展'
    },
    alwaysOnTop: {
      on: '开启',
      off: '关闭'
    }
  },
  templates: {
    templateName: '模板名称',
    includeStructure: '包含分组结构',
    templateList: '模板',
    bookList: '现有清单',
    emptyTemplates: '暂无模板',
    emptySources: '暂无可套用来源',
    settingsOnly: '仅设置',
    settingsAndGroups: '设置 + 分组'
  },
  misc: {
    unnamedBook: '未命名清单',
    unnamedTask: '未命名任务',
    unnamedGroup: '未命名分组',
    newBookPrefix: '清单',
    newGroupPrefix: '新分组',
    taskCountUnit: '项',
    mock: 'Mock',
    handleLabel: '边缘句柄'
  },
  errors: {
    title: '未检测到 Electron 桥接',
    body: '当前页面没有注入 window.todobook。',
    hint: '如需浏览器原型，请在地址后追加 ?mock=1。',
    action: '重新加载'
  },
  loading: {
    title: '正在载入界面',
    body: '等待主进程和窗口状态同步。'
  }
} as const;

let mockSnapshot: AppSnapshot = createDefaultSnapshot();
const mockListeners = new Set<(snapshot: AppSnapshot) => void>();
let mockUpdateStatus: UpdateStatus = {
  state: 'idle',
  currentVersion: '0.1.0',
  latestVersion: null,
  info: null,
  checkedAt: null,
  downloadedPath: null,
  error: null
};
const mockUpdateListeners = new Set<(status: UpdateStatus) => void>();

function emitMockSnapshot() {
  const snapshot = structuredClone(mockSnapshot);
  for (const listener of mockListeners) {
    listener(snapshot);
  }
}

function emitMockUpdateStatus() {
  const status = structuredClone(mockUpdateStatus);
  for (const listener of mockUpdateListeners) {
    listener(status);
  }
}

function decodeLaunchContextParam(): LaunchContext | null {
  const search = new URLSearchParams(window.location.search);
  const encoded = search.get('context');
  if (!encoded) {
    return null;
  }

  try {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
    return JSON.parse(window.atob(padded)) as LaunchContext;
  } catch {
    return null;
  }
}

function getMockContext(snapshot: AppSnapshot): LaunchContext {
  const decoded = decodeLaunchContextParam();
  if (decoded) {
    return decoded;
  }

  const search = new URLSearchParams(window.location.search);
  const requestedKind = search.get('kind');
  const firstBookId = snapshot.books[0]?.id ?? null;
  const requestedBookId = search.get('bookId') ?? firstBookId;
  const kind: LaunchContext['kind'] =
    requestedKind === 'book' || requestedKind === 'handle' || requestedKind === 'manager'
      ? requestedKind
      : 'manager';

  return {
    kind,
    bookId: kind === 'manager' ? null : requestedBookId
  };
}

function formatTaskForCopy(task: TaskItem): string {
  const lines = [`标题：${task.title}`];
  if (task.body.trim()) {
    lines.push(`正文：${task.body.trim()}`);
  }
  if (task.deadline) {
    lines.push(`截止：${task.deadline}`);
  }
  if (task.notes.trim()) {
    lines.push(`备注：${task.notes.trim()}`);
  }
  return lines.join('\n');
}

function patchMockBook(bookId: string, recipe: (book: TodoBook) => void): AppSnapshot {
  const next = structuredClone(mockSnapshot);
  const book = next.books.find((candidate) => candidate.id === bookId);
  if (!book) {
    return structuredClone(mockSnapshot);
  }

  recipe(book);
  book.updatedAt = new Date().toISOString();
  mockSnapshot = next;
  emitMockSnapshot();
  return structuredClone(mockSnapshot);
}

const mockBridge: TodoBookBridge = {
  async getLaunchContext() {
    return getMockContext(mockSnapshot);
  },
  async getSnapshot() {
    return structuredClone(mockSnapshot);
  },
  onSnapshot(callback) {
    mockListeners.add(callback);
    return () => mockListeners.delete(callback);
  },
  async createBook(name) {
    mockSnapshot = {
      ...mockSnapshot,
      books: [...mockSnapshot.books, createDefaultBook(name)]
    };
    emitMockSnapshot();
    return structuredClone(mockSnapshot);
  },
  async saveBook(book) {
    mockSnapshot = {
      ...mockSnapshot,
      books: mockSnapshot.books.map((candidate) => (candidate.id === book.id ? book : candidate))
    };
    emitMockSnapshot();
    return structuredClone(mockSnapshot);
  },
  async deleteBook(bookId) {
    mockSnapshot = {
      ...mockSnapshot,
      books: mockSnapshot.books.filter((book) => book.id !== bookId)
    };
    emitMockSnapshot();
    return structuredClone(mockSnapshot);
  },
  async replaceSnapshot(snapshot) {
    mockSnapshot = structuredClone(snapshot);
    emitMockSnapshot();
    return structuredClone(mockSnapshot);
  },
  async exportAll() {},
  async exportBook() {},
  async importBundle() {
    return structuredClone(mockSnapshot);
  },
  async copyText(text) {
    await navigator.clipboard?.writeText?.(text);
  },
  async copyTask(task) {
    await navigator.clipboard?.writeText?.(formatTaskForCopy(task));
  },
  async setLaunchAtLogin(enabled) {
    mockSnapshot = {
      ...mockSnapshot,
      preferences: {
        ...mockSnapshot.preferences,
        launchAtLogin: enabled
      }
    };
    emitMockSnapshot();
    return structuredClone(mockSnapshot);
  },
  async setUpdatePreferences(preferences) {
    mockSnapshot = {
      ...mockSnapshot,
      preferences: {
        ...mockSnapshot.preferences,
        ...preferences
      }
    };
    emitMockSnapshot();
    return structuredClone(mockSnapshot);
  },
  async getUpdateStatus() {
    return structuredClone(mockUpdateStatus);
  },
  async checkForUpdates() {
    mockUpdateStatus = {
      ...mockUpdateStatus,
      state: mockSnapshot.preferences.updateManifestUrl.trim() ? 'not-available' : 'unconfigured',
      checkedAt: new Date().toISOString(),
      error: mockSnapshot.preferences.updateManifestUrl.trim() ? null : '未配置更新源'
    };
    emitMockUpdateStatus();
    return structuredClone(mockUpdateStatus);
  },
  async installUpdate() {
    mockUpdateStatus = {
      ...mockUpdateStatus,
      state: 'error',
      error: 'Mock 模式不执行更新'
    };
    emitMockUpdateStatus();
    return structuredClone(mockUpdateStatus);
  },
  onUpdateStatus(callback) {
    mockUpdateListeners.add(callback);
    return () => mockUpdateListeners.delete(callback);
  },
  async showManager() {},
  async hideManager() {},
  async showBook(bookId) {
    return patchMockBook(bookId, (book) => {
      book.windowState.isOpen = true;
      book.windowState.collapsed = false;
    });
  },
  async hideBook(bookId) {
    return patchMockBook(bookId, (book) => {
      book.windowState.isOpen = false;
      book.windowState.collapsed = false;
    });
  },
  async redockBook(bookId) {
    return patchMockBook(bookId, (book) => {
      book.windowState.isOpen = true;
      book.windowState.collapsed = false;
    });
  },
  async revealBookFromHandle(bookId) {
    return patchMockBook(bookId, (book) => {
      book.windowState.isOpen = true;
      book.windowState.collapsed = false;
    });
  }
};

function resolveBridge(): { bridge: TodoBookBridge | null; mode: BridgeMode } {
  const search = new URLSearchParams(window.location.search);
  const mockEnabled = search.get('mock') === '1';

  if (typeof window !== 'undefined' && window.todobook) {
    return { bridge: window.todobook, mode: 'real' };
  }

  if (mockEnabled) {
    return { bridge: mockBridge, mode: 'mock' };
  }

  return { bridge: null, mode: 'missing' };
}

function useAppBridge() {
  const { bridge, mode } = React.useMemo(() => resolveBridge(), []);
  const [context, setContext] = React.useState<LaunchContext | null>(null);
  const [snapshot, setSnapshot] = React.useState<AppSnapshot | null>(null);

  React.useEffect(() => {
    if (!bridge) {
      return;
    }

    let unsubscribe = () => {};
    let cancelled = false;

    void Promise.all([bridge.getLaunchContext(), bridge.getSnapshot()]).then(([nextContext, nextSnapshot]) => {
      if (cancelled) {
        return;
      }

      setContext(nextContext);
      setSnapshot(nextSnapshot);
      unsubscribe = bridge.onSnapshot(setSnapshot);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [bridge]);

  return { bridge, bridgeMode: mode, context, snapshot };
}

function createId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function stampBook(book: TodoBook): TodoBook {
  return { ...book, updatedAt: nowIso() };
}

function createGroupRecord(title: string, sortOrder: number): TaskGroup {
  return {
    id: createId('group'),
    title,
    collapsed: false,
    sortOrder
  };
}

function createTaskRecord(groupId: string, sortOrder: number, title = '新任务'): TaskItem {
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

function sortTasks(tasks: TaskItem[]): TaskItem[] {
  return [...tasks].sort((left, right) => left.sortOrder - right.sortOrder || left.createdAt.localeCompare(right.createdAt));
}

function sortGroups(groups: TaskGroup[], completedId: string | null = null): TaskGroup[] {
  const ordered = [...groups].sort((left, right) => left.sortOrder - right.sortOrder || left.title.localeCompare(right.title));
  if (!completedId) {
    return ordered;
  }

  return [...ordered.filter((group) => group.id !== completedId), ...ordered.filter((group) => group.id === completedId)];
}

function reindexGroups(
  groups: TaskGroup[],
  completedId: string | null,
  options?: { preserveInputOrder?: boolean }
): TaskGroup[] {
  const ordered = options?.preserveInputOrder ? [...groups] : sortGroups(groups, completedId);
  const normalized = completedId
    ? [...ordered.filter((group) => group.id !== completedId), ...ordered.filter((group) => group.id === completedId)]
    : ordered;
  return normalized.map((group, index) => ({ ...group, sortOrder: index }));
}

function buildOrderedGroupsMap(book: TodoBook, completedId: string | null): Map<string, TaskItem[]> {
  const orderedGroups = sortGroups(book.groups, completedId);
  return new Map(
    orderedGroups.map((group) => [group.id, sortTasks(book.tasks.filter((task) => task.groupId === group.id))])
  );
}

function reindexGroupsPreservingTasks(book: TodoBook, groups: TaskGroup[], completedId: string | null): TodoBook {
  const nextGroups = reindexGroups(groups, completedId);
  return {
    ...book,
    groups: nextGroups,
    tasks: buildTasksFromGroups(nextGroups, buildOrderedGroupsMap(book, completedId), completedId)
  };
}

function buildTasksFromGroups(
  groups: TaskGroup[],
  groupedTasks: Map<string, TaskItem[]>,
  completedId: string | null
): TaskItem[] {
  const nextTasks: TaskItem[] = [];
  for (const group of sortGroups(groups, completedId)) {
    const entries = groupedTasks.get(group.id) ?? [];
    entries.forEach((task, index) => {
      nextTasks.push({
        ...task,
        groupId: group.id,
        sortOrder: index
      });
    });
  }
  return nextTasks;
}

function sortItemsByIdOrder<T extends { id: string }>(items: T[], order: string[] | undefined): T[] {
  if (!order || order.length === 0) {
    return items;
  }

  const orderIndex = new Map(order.map((id, index) => [id, index]));
  const fallbackIndex = new Map(items.map((item, index) => [item.id, index]));

  return [...items].sort((left, right) => {
    const leftIndex = orderIndex.get(left.id);
    const rightIndex = orderIndex.get(right.id);

    if (leftIndex === undefined && rightIndex === undefined) {
      return (fallbackIndex.get(left.id) ?? 0) - (fallbackIndex.get(right.id) ?? 0);
    }
    if (leftIndex === undefined) {
      return 1;
    }
    if (rightIndex === undefined) {
      return -1;
    }

    return leftIndex - rightIndex;
  });
}

function buildOptimisticOrderState(book: TodoBook, completedId: string | null): OptimisticOrderState {
  const orderedGroups = sortGroups(book.groups, completedId);
  return {
    bookId: book.id,
    bookUpdatedAt: book.updatedAt,
    groupIds: orderedGroups.map((group) => group.id),
    taskIdsByGroup: Object.fromEntries(
      orderedGroups.map((group) => [
        group.id,
        sortTasks(book.tasks.filter((task) => task.groupId === group.id)).map((task) => task.id)
      ])
    )
  };
}

function getTaskCountLabel(count: number): string {
  return `${count} ${TEXT.misc.taskCountUnit}`;
}

function getTaskRestoreGroupId(task: TaskItem): string | null {
  return task.restoreGroupId ?? null;
}

function normalizeInlineText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function truncateInlineText(text: string, maxLength = 56): string {
  const normalized = normalizeInlineText(text);
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength).trimEnd()}…`;
}

function getTaskBodyText(task: TaskItem): string {
  if (task.displayMode === 'title-only') {
    return '';
  }

  const body = task.body.trim();
  if (!body) {
    return '';
  }

  return task.displayMode === 'title-full' ? body : getTaskPreview(task).trim();
}

function normalizeTaskClickAction(action: string | undefined): TodoBook['behavior']['taskClickAction'] {
  if (action === 'copy-title' || action === 'copy-field') {
    return 'copy-field';
  }

  return action === 'none' ? 'none' : 'open-detail';
}

function getTaskFieldValue(task: TaskItem, field: TaskCopyField): string {
  switch (field) {
    case 'title':
      return task.title.trim();
    case 'body':
      return task.body.trim();
    case 'notes':
      return task.notes.trim();
    case 'deadline':
      return task.deadline?.trim() ?? '';
    default:
      return '';
  }
}

function distanceToRange(value: number, start: number, end: number): number {
  if (value < start) {
    return start - value;
  }

  if (value > end) {
    return value - end;
  }

  return 0;
}

function pickNearestTaskGroup(groups: TaskDragLayout['groups'], clientY: number) {
  return groups.reduce<(typeof groups)[number] | null>((closest, candidate) => {
    if (!closest) {
      return candidate;
    }

    return distanceToRange(clientY, candidate.top, candidate.bottom) < distanceToRange(clientY, closest.top, closest.bottom)
      ? candidate
      : closest;
  }, null);
}

function resolveTaskDropTargetFromLayout(
  layout: TaskDragLayout,
  draggedTaskId: string,
  clientY: number,
  current: TaskDropTarget | null
): TaskDropTarget | null {
  const targetGroup = pickNearestTaskGroup(layout.groups, clientY);
  if (!targetGroup) {
    return null;
  }

  const rows = layout.rows
    .filter((row) => row.groupId === targetGroup.groupId && row.taskId !== draggedTaskId)
    .sort((left, right) => left.top - right.top);
  if (rows.length === 0) {
    return { groupId: targetGroup.groupId, taskId: null, position: 'end' };
  }

  const firstRow = rows[0];
  const lastRow = rows[rows.length - 1];
  if (clientY <= firstRow.midY - DRAG_HYSTERESIS_PX) {
    return { groupId: targetGroup.groupId, taskId: firstRow.taskId, position: 'before' };
  }

  for (const row of rows) {
    const threshold = Math.min(DRAG_HYSTERESIS_PX, Math.max(6, Math.floor(row.height / 4)));
    if (current?.groupId === targetGroup.groupId && current.taskId === row.taskId) {
      if (current.position === 'before' && clientY <= row.midY + threshold) {
        return current;
      }
      if (current.position === 'after' && clientY >= row.midY - threshold) {
        return current;
      }
    }

    if (clientY < row.midY) {
      return { groupId: targetGroup.groupId, taskId: row.taskId, position: 'before' };
    }
  }

  if (clientY >= lastRow.midY + DRAG_HYSTERESIS_PX) {
    return { groupId: targetGroup.groupId, taskId: null, position: 'end' };
  }

  return { groupId: targetGroup.groupId, taskId: lastRow.taskId, position: 'after' };
}

function resolveGroupDropTargetFromLayout(
  layout: GroupDragLayout,
  draggedGroupId: string,
  clientY: number,
  current: GroupDropTarget | null
): GroupDropTarget | null {
  const groups = layout.groups.filter((group) => group.groupId !== draggedGroupId).sort((left, right) => left.top - right.top);
  if (groups.length === 0) {
    return null;
  }

  const firstGroup = groups[0];
  const lastGroup = groups[groups.length - 1];
  if (clientY <= firstGroup.midY - DRAG_HYSTERESIS_PX) {
    return { groupId: firstGroup.groupId, position: 'before' };
  }

  for (const group of groups) {
    const threshold = Math.min(DRAG_HYSTERESIS_PX, Math.max(8, Math.floor(group.height / 5)));
    if (current?.groupId === group.groupId) {
      if (current.position === 'before' && clientY <= group.midY + threshold) {
        return current;
      }
      if (current.position === 'after' && clientY >= group.midY - threshold) {
        return current;
      }
    }

    if (clientY < group.midY) {
      return { groupId: group.groupId, position: 'before' };
    }
  }

  if (clientY >= lastGroup.midY + DRAG_HYSTERESIS_PX) {
    return { groupId: lastGroup.groupId, position: 'after' };
  }

  return { groupId: lastGroup.groupId, position: 'after' };
}

function detectSystemGroupIds(book: TodoBook, remembered: SystemGroupIds): SystemGroupIds {
  const groups = sortGroups(book.groups);
  const groupIds = new Set(groups.map((group) => group.id));
  const rememberedInbox = remembered.inboxId && groupIds.has(remembered.inboxId) ? remembered.inboxId : null;
  const rememberedCompleted = remembered.completedId && groupIds.has(remembered.completedId) ? remembered.completedId : null;
  const titledInbox = groups.find((group) => group.title === TEXT.book.taskMetaLabels.inbox)?.id ?? null;
  const titledCompleted = groups.find((group) => group.title === TEXT.book.taskMetaLabels.completedGroup)?.id ?? null;
  const completedByTasks =
    groups.find((group) => {
      const groupTasks = book.tasks.filter((task) => task.groupId === group.id);
      return groupTasks.length > 0 && groupTasks.every((task) => task.completed);
    })?.id ?? null;

  return {
    inboxId: rememberedInbox ?? titledInbox ?? groups[0]?.id ?? null,
    completedId: rememberedCompleted ?? titledCompleted ?? completedByTasks ?? null
  };
}

function ensureInboxGroup(book: TodoBook, systemGroupIds: SystemGroupIds) {
  if (systemGroupIds.inboxId && book.groups.some((group) => group.id === systemGroupIds.inboxId)) {
    return { book, systemGroupIds, groupId: systemGroupIds.inboxId };
  }

  const inbox = createGroupRecord(TEXT.book.taskMetaLabels.inbox, 0);
  return {
    book: reindexGroupsPreservingTasks(
      {
        ...book,
        groups: [inbox, ...book.groups]
      },
      [inbox, ...book.groups],
      systemGroupIds.completedId
    ),
    systemGroupIds: {
      ...systemGroupIds,
      inboxId: inbox.id
    },
    groupId: inbox.id
  };
}

function ensureCompletedGroup(book: TodoBook, systemGroupIds: SystemGroupIds) {
  if (systemGroupIds.completedId && book.groups.some((group) => group.id === systemGroupIds.completedId)) {
    return { book, systemGroupIds, groupId: systemGroupIds.completedId };
  }

  const completed = createGroupRecord(TEXT.book.taskMetaLabels.completedGroup, book.groups.length);
  return {
    book: reindexGroupsPreservingTasks(
      {
        ...book,
        groups: [...book.groups, completed]
      },
      [...book.groups, completed],
      completed.id
    ),
    systemGroupIds: {
      ...systemGroupIds,
      completedId: completed.id
    },
    groupId: completed.id
  };
}

function moveTaskInBook(book: TodoBook, taskId: string, target: TaskDropTarget, systemGroupIds: SystemGroupIds): TodoBook {
  const task = book.tasks.find((candidate) => candidate.id === taskId);
  if (!task) {
    return book;
  }

  if (target.groupId === task.groupId && target.taskId === taskId) {
    return book;
  }

  const orderedGroups = sortGroups(book.groups, systemGroupIds.completedId);
  const groupedTasks = new Map(
    orderedGroups.map((group) => [
      group.id,
      sortTasks(book.tasks.filter((candidate) => candidate.groupId === group.id && candidate.id !== taskId))
    ])
  );
  const targetTasks = [...(groupedTasks.get(target.groupId) ?? [])];
  const movingTask = {
    ...task,
    restoreGroupId: getTaskRestoreGroupId(task),
    groupId: target.groupId,
    updatedAt: nowIso()
  };
  let insertIndex = targetTasks.length;

  if (target.taskId) {
    const anchorIndex = targetTasks.findIndex((candidate) => candidate.id === target.taskId);
    if (anchorIndex >= 0) {
      insertIndex = target.position === 'before' ? anchorIndex : anchorIndex + 1;
    }
  }

  targetTasks.splice(insertIndex, 0, movingTask);
  groupedTasks.set(target.groupId, targetTasks);

  return {
    ...book,
    tasks: buildTasksFromGroups(orderedGroups, groupedTasks, systemGroupIds.completedId)
  };
}

function applyTaskDragProjectionToBook(
  book: TodoBook,
  projection: ReturnType<typeof projectTaskDrag>,
  draggedTaskId: string,
  systemGroupIds: SystemGroupIds
): TodoBook {
  const orderedGroups = sortGroups(book.groups, systemGroupIds.completedId);
  const originalIdsByGroup = Object.fromEntries(
    orderedGroups.map((group) => [group.id, sortTasks(book.tasks.filter((task) => task.groupId === group.id)).map((task) => task.id)])
  );
  const changed = orderedGroups.some((group) => {
    const nextIds = projection.taskIdsByGroup[group.id] ?? originalIdsByGroup[group.id] ?? [];
    const originalIds = originalIdsByGroup[group.id] ?? [];
    return nextIds.length !== originalIds.length || nextIds.some((taskId, index) => taskId !== originalIds[index]);
  });

  if (!changed) {
    return book;
  }

  const taskById = new Map(book.tasks.map((task) => [task.id, task]));
  const groupedTasks = new Map<string, TaskItem[]>();
  const movedAt = nowIso();

  for (const group of orderedGroups) {
    const taskIds = projection.taskIdsByGroup[group.id] ?? originalIdsByGroup[group.id] ?? [];
    groupedTasks.set(
      group.id,
      taskIds
        .map((taskId) => {
          const task = taskById.get(taskId);
          if (!task) {
            return null;
          }

          return {
            ...task,
            groupId: group.id,
            restoreGroupId: getTaskRestoreGroupId(task),
            updatedAt: taskId === draggedTaskId ? movedAt : task.updatedAt
          } satisfies TaskItem;
        })
        .filter((task): task is TaskItem => Boolean(task))
    );
  }

  return {
    ...book,
    tasks: buildTasksFromGroups(orderedGroups, groupedTasks, systemGroupIds.completedId)
  };
}

function moveGroupInBook(
  book: TodoBook,
  dragGroupId: string,
  targetGroupId: string,
  position: GroupDropTarget['position'],
  systemGroupIds: SystemGroupIds
): TodoBook {
  if (dragGroupId === targetGroupId) {
    return book;
  }

  const groups = sortGroups(book.groups, systemGroupIds.completedId);
  const moving = groups.find((group) => group.id === dragGroupId);
  if (!moving) {
    return book;
  }

  const remaining = groups.filter((group) => group.id !== dragGroupId);
  const targetIndex = remaining.findIndex((group) => group.id === targetGroupId);
  if (targetIndex < 0) {
    return book;
  }

  const insertIndex = position === 'before' ? targetIndex : targetIndex + 1;
  const nextGroups = [...remaining.slice(0, insertIndex), moving, ...remaining.slice(insertIndex)];
  const reindexedGroups = reindexGroups(nextGroups, systemGroupIds.completedId === moving.id ? moving.id : systemGroupIds.completedId, {
    preserveInputOrder: true
  });

  return {
    ...book,
    groups: reindexedGroups,
    tasks: buildTasksFromGroups(
      reindexedGroups,
      new Map(reindexedGroups.map((group) => [group.id, sortTasks(book.tasks.filter((task) => task.groupId === group.id))])),
      systemGroupIds.completedId
    )
  };
}

function applyGroupDragProjectionToBook(
  book: TodoBook,
  projection: ReturnType<typeof projectGroupDrag>,
  systemGroupIds: SystemGroupIds
): TodoBook {
  const currentIds = sortGroups(book.groups, systemGroupIds.completedId).map((group) => group.id);
  if (
    projection.groupIds.length === currentIds.length &&
    projection.groupIds.every((groupId, index) => groupId === currentIds[index])
  ) {
    return book;
  }

  const groupById = new Map(book.groups.map((group) => [group.id, group]));
  const nextGroups = projection.groupIds
    .map((groupId) => groupById.get(groupId))
    .filter((group): group is TaskGroup => Boolean(group));
  const completedId = systemGroupIds.completedId && projection.groupIds.includes(systemGroupIds.completedId)
    ? systemGroupIds.completedId
    : null;
  const reindexedGroups = reindexGroups(nextGroups, completedId, { preserveInputOrder: true });

  return {
    ...book,
    groups: reindexedGroups,
    tasks: buildTasksFromGroups(
      reindexedGroups,
      new Map(reindexedGroups.map((group) => [group.id, sortTasks(book.tasks.filter((task) => task.groupId === group.id))])),
      completedId
    )
  };
}

function toggleTaskComplete(
  book: TodoBook,
  taskId: string,
  systemGroupIds: SystemGroupIds
): { book: TodoBook; systemGroupIds: SystemGroupIds } {
  const task = book.tasks.find((candidate) => candidate.id === taskId);
  if (!task) {
    return { book, systemGroupIds };
  }

  if (task.completed) {
    const restoreGroupId = getTaskRestoreGroupId(task);
    const canRestoreToPreviousGroup =
      restoreGroupId !== null && book.groups.some((group) => group.id === restoreGroupId);
    const ensured = canRestoreToPreviousGroup
      ? { book, systemGroupIds, groupId: restoreGroupId as string }
      : ensureInboxGroup(book, systemGroupIds);
    const groupedTasks = new Map(
      sortGroups(ensured.book.groups, ensured.systemGroupIds.completedId).map((group) => [
        group.id,
        sortTasks(ensured.book.tasks.filter((candidate) => candidate.groupId === group.id && candidate.id !== taskId))
      ])
    );
    groupedTasks.set(ensured.groupId, [
      {
        ...task,
        completed: false,
        groupId: ensured.groupId,
        restoreGroupId: null,
        updatedAt: nowIso()
      },
      ...(groupedTasks.get(ensured.groupId) ?? [])
    ]);

    return {
      systemGroupIds: ensured.systemGroupIds,
      book: {
        ...ensured.book,
        tasks: buildTasksFromGroups(ensured.book.groups, groupedTasks, ensured.systemGroupIds.completedId)
      }
    };
  }

  const ensured = ensureCompletedGroup(book, systemGroupIds);
  const groupedTasks = new Map(
    sortGroups(ensured.book.groups, ensured.systemGroupIds.completedId).map((group) => [
      group.id,
      sortTasks(ensured.book.tasks.filter((candidate) => candidate.groupId === group.id && candidate.id !== taskId))
    ])
  );
  groupedTasks.set(ensured.groupId, [
    ...(groupedTasks.get(ensured.groupId) ?? []),
    {
      ...task,
      completed: true,
      groupId: ensured.groupId,
      restoreGroupId: task.groupId === ensured.groupId ? getTaskRestoreGroupId(task) : task.groupId,
      updatedAt: nowIso()
    }
  ]);

  return {
    systemGroupIds: ensured.systemGroupIds,
    book: {
      ...ensured.book,
      tasks: buildTasksFromGroups(ensured.book.groups, groupedTasks, ensured.systemGroupIds.completedId)
    }
  };
}

function createTaskInBook(
  book: TodoBook,
  systemGroupIds: SystemGroupIds,
  preferredGroupId?: string
): { book: TodoBook; systemGroupIds: SystemGroupIds; draft: TaskDraft } {
  const ensured = ensureInboxGroup(book, systemGroupIds);
  const targetGroupId =
    preferredGroupId && ensured.book.groups.some((group) => group.id === preferredGroupId)
      ? preferredGroupId
      : ensured.groupId;

  return {
    systemGroupIds: ensured.systemGroupIds,
    book: ensured.book,
    draft: {
      bookId: ensured.book.id,
      taskId: createId('task'),
      isNew: true,
      initialGroupId: targetGroupId,
      title: '',
      deadline: '',
      body: '',
      notes: '',
      displayMode: 'title-summary',
      groupId: targetGroupId
    }
  };
}

function createGroupInBook(book: TodoBook, systemGroupIds: SystemGroupIds): { book: TodoBook; groupId: string } {
  const nextGroup = createGroupRecord(
    `${TEXT.misc.newGroupPrefix} ${book.groups.length + 1}`,
    book.groups.length
  );
  const nextCompletedId = systemGroupIds.completedId === nextGroup.id ? nextGroup.id : systemGroupIds.completedId;

  return {
    groupId: nextGroup.id,
    book: reindexGroupsPreservingTasks(
      {
        ...book,
        groups: [...book.groups, nextGroup]
      },
      [...book.groups, nextGroup],
      nextCompletedId
    )
  };
}

function sortGroupTasksByDeadline(book: TodoBook, groupId: string, completedId: string | null): TodoBook {
  const orderedGroups = sortGroups(book.groups, completedId);
  const groupedTasks = new Map(
    orderedGroups.map((group) => [group.id, sortTasks(book.tasks.filter((task) => task.groupId === group.id))])
  );
  const indexedTasks = (groupedTasks.get(groupId) ?? []).map((task, index) => ({ task, index }));

  indexedTasks.sort((left, right) => {
    const leftDeadline = left.task.deadline?.trim() ?? '';
    const rightDeadline = right.task.deadline?.trim() ?? '';

    if (leftDeadline && rightDeadline) {
      const byDeadline = leftDeadline.localeCompare(rightDeadline);
      return byDeadline !== 0 ? byDeadline : left.index - right.index;
    }
    if (leftDeadline) {
      return -1;
    }
    if (rightDeadline) {
      return 1;
    }

    return left.index - right.index;
  });

  groupedTasks.set(
    groupId,
    indexedTasks.map((entry) => entry.task)
  );

  return {
    ...book,
    tasks: buildTasksFromGroups(orderedGroups, groupedTasks, completedId)
  };
}

function buildTaskDraft(bookId: string, task: TaskItem): TaskDraft {
  return {
    bookId,
    taskId: task.id,
    isNew: false,
    initialGroupId: task.groupId,
    title: task.title,
    deadline: task.deadline ?? '',
    body: task.body,
    notes: task.notes,
    displayMode: task.displayMode,
    groupId: task.groupId
  };
}

function isTaskDraftDirty(draft: TaskDraft | null, task: TaskItem | null): boolean {
  if (!draft) {
    return false;
  }

  if (draft.isNew) {
    return (
      draft.title.trim().length > 0 ||
      draft.deadline.trim().length > 0 ||
      draft.body.trim().length > 0 ||
      draft.notes.trim().length > 0 ||
      draft.displayMode !== 'title-summary' ||
      draft.groupId !== draft.initialGroupId
    );
  }

  if (!task) {
    return false;
  }

  return (
    draft.title !== task.title ||
    draft.deadline !== (task.deadline ?? '') ||
    draft.body !== task.body ||
    draft.notes !== task.notes ||
    draft.displayMode !== task.displayMode ||
    draft.groupId !== task.groupId
  );
}

function getTaskMeta(task: TaskItem): Array<{ key: string; label: string; value: string }> {
  const items: Array<{ key: string; label: string; value: string }> = [];
  if (task.displayMode !== 'title-only' && task.notes.trim()) {
    items.push({
      key: 'notes',
      label: TEXT.book.taskMetaLabels.notes,
      value: truncateInlineText(task.notes)
    });
  }
  return items;
}

function ensureTaskFontScale(scale: number | undefined): number {
  return typeof scale === 'number' ? scale : 1;
}

function ensureEdgeTriggerDistance(distance: number | undefined, _edgePeekThickness: number | undefined): number {
  return resolveHandleTriggerDistance(distance);
}

function ensureRightHandleOffsetPx(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_RIGHT_HANDLE_OFFSET_PX;
  }

  return Math.max(RIGHT_HANDLE_OFFSET_MIN, Math.min(RIGHT_HANDLE_OFFSET_MAX, Math.round(value)));
}

function formatRightHandleOffsetPx(value: number): string {
  if (value < 0) {
    return `左 ${Math.abs(value)}px`;
  }
  if (value > 0) {
    return `右 ${value}px`;
  }
  return '0px';
}

function FieldRow({
  label,
  value,
  children
}: React.PropsWithChildren<{ label: string; value?: string }>) {
  return (
    <label className="field-row">
      <span className="field-label">{label}</span>
      {value ? <span className="field-value">{value}</span> : null}
      {children}
    </label>
  );
}

function RightHandleOffsetField({
  book,
  value,
  onChange
}: {
  book: TodoBook;
  value: number;
  onChange: (nextValue: number) => void;
}) {
  const normalizedValue = ensureRightHandleOffsetPx(value);
  const trackThickness = resolveHandleTrackThickness(book.behavior.edgePeekThickness);
  const visibleThickness = resolveHandleVisibleThickness(book.behavior.edgePeekThickness);
  const previewRightInset = Math.max(
    3,
    Math.min(52, 6 - normalizedValue + Math.max(0, visibleThickness - trackThickness))
  );
  const status =
    book.windowState.dockEdge !== 'right'
      ? '仅右侧停靠时生效'
      : book.windowState.collapsed
        ? '当前已缩回，可直接观察真实细线位置'
        : '当前是展开态；缩回后才能看到真实细线';
  const runtimeX = book.windowState.dockEdge === 'right' ? book.windowState.lastHandleBounds?.x ?? null : null;

  return (
    <FieldRow label="右侧细线偏移" value={formatRightHandleOffsetPx(normalizedValue)}>
      <div className="offset-control-stack">
        <input
          max={String(RIGHT_HANDLE_OFFSET_MAX)}
          min={String(RIGHT_HANDLE_OFFSET_MIN)}
          onChange={(event) => onChange(Number(event.target.value))}
          step="1"
          type="range"
          value={normalizedValue}
        />
        <div className="inline-actions offset-stepper">
          <button className="mini-button" onClick={() => onChange(normalizedValue - 1)} type="button">
            左移 1px
          </button>
          <button className="mini-button" onClick={() => onChange(0)} type="button">
            归零
          </button>
          <button className="mini-button" onClick={() => onChange(normalizedValue + 1)} type="button">
            右移 1px
          </button>
        </div>
        <div className={`offset-preview-card ${book.windowState.dockEdge === 'right' ? 'active' : 'inactive'}`}>
          <div className="offset-preview-copy">
            <span>{status}</span>
            <span>展开态里细线会隐藏，所以这里额外给一个示意预览。</span>
            {runtimeX !== null ? <span>{`当前句柄 x：${runtimeX}px`}</span> : null}
          </div>
          <div className="offset-preview-box" aria-hidden="true">
            <span className="offset-preview-edge" />
            <span
              className="offset-preview-track"
              style={{
                width: `${trackThickness}px`,
                right: `${previewRightInset}px`
              }}
            />
          </div>
        </div>
      </div>
    </FieldRow>
  );
}

function DeveloperRightHandleOffsetField(props: {
  book: TodoBook;
  value: number;
  onChange: (nextValue: number) => void;
}) {
  return (
    <DeveloperOnly>
      <RightHandleOffsetField {...props} />
    </DeveloperOnly>
  );
}

function DragGripIcon() {
  return (
    <span aria-hidden="true" className="drag-grip">
      <span />
      <span />
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}

function SectionTitle({
  title,
  meta
}: {
  title: string;
  meta?: string;
}) {
  return (
    <div className="section-title">
      <h3>{title}</h3>
      {meta ? <span>{meta}</span> : null}
    </div>
  );
}

function ConfirmDialog({
  title,
  body,
  actions
}: {
  title: string;
  body: string;
  actions: Array<{ label: string; tone: 'primary' | 'secondary' | 'danger'; onClick: () => void }>;
}) {
  return (
    <div className="dialog-backdrop no-drag">
      <div className="dialog-panel surface">
        <div className="dialog-copy">
          <h3>{title}</h3>
          <p>{body}</p>
        </div>
        <div className="dialog-actions">
          {actions.map((action) => (
            <button
              key={`${action.tone}-${action.label}`}
              className={action.tone === 'primary' ? 'primary-button' : action.tone === 'danger' ? 'danger-button' : 'secondary-button'}
              onClick={action.onClick}
              type="button"
            >
              {action.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function TemplateLists({
  snapshot,
  selectedBook,
  templateName,
  includeStructure,
  onTemplateNameChange,
  onIncludeStructureChange,
  onSaveTemplate,
  onApplyTemplate,
  onApplyBook
}: {
  snapshot: AppSnapshot;
  selectedBook: TodoBook;
  templateName: string;
  includeStructure: boolean;
  onTemplateNameChange: (value: string) => void;
  onIncludeStructureChange: (value: boolean) => void;
  onSaveTemplate: () => void;
  onApplyTemplate: (template: BookTemplate) => void;
  onApplyBook: (book: TodoBook) => void;
}) {
  const otherBooks = snapshot.books.filter((book) => book.id !== selectedBook.id);

  return (
    <div className="template-stack">
      <div className="template-save-row no-drag">
        <input
          className="text-input"
          placeholder={TEXT.templates.templateName}
          value={templateName}
          onChange={(event) => onTemplateNameChange(event.target.value)}
        />
        <label className="toggle-field">
          <input
            checked={includeStructure}
            onChange={(event) => onIncludeStructureChange(event.target.checked)}
            type="checkbox"
          />
          <span>{TEXT.templates.includeStructure}</span>
        </label>
        <button className="primary-button" onClick={onSaveTemplate} type="button">
          保存模板
        </button>
      </div>

      <div className="template-columns">
        <section className="template-column">
          <SectionTitle title={TEXT.templates.templateList} />
          <div className="template-list no-drag">
            {snapshot.templates.length === 0 ? (
              <div className="empty-mini">{TEXT.templates.emptyTemplates}</div>
            ) : (
              snapshot.templates.map((template) => (
                <button
                  key={template.id}
                  className="template-item"
                  onClick={() => onApplyTemplate(template)}
                  type="button"
                >
                  <strong>{template.name}</strong>
                  <span>
                    {template.snapshot.includeStructure ? TEXT.templates.settingsAndGroups : TEXT.templates.settingsOnly}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="template-column">
          <SectionTitle title={TEXT.templates.bookList} />
          <div className="template-list no-drag">
            {otherBooks.length === 0 ? (
              <div className="empty-mini">{TEXT.templates.emptySources}</div>
            ) : (
              otherBooks.map((book) => (
                <button key={book.id} className="template-item" onClick={() => onApplyBook(book)} type="button">
                  <strong>{book.name || TEXT.misc.unnamedBook}</strong>
                  <span>{getTaskCountLabel(book.tasks.length)}</span>
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function getUpdateStatusLabel(status: UpdateStatus | null): string {
  switch (status?.state) {
    case 'unconfigured':
      return TEXT.manager.updates.unconfigured;
    case 'checking':
      return TEXT.manager.updates.checking;
    case 'available':
      return TEXT.manager.updates.available;
    case 'not-available':
      return TEXT.manager.updates.notAvailable;
    case 'downloading':
      return TEXT.manager.updates.downloading;
    case 'ready':
      return TEXT.manager.updates.ready;
    case 'applying':
      return TEXT.manager.updates.applying;
    case 'error':
      return TEXT.manager.updates.error;
    default:
      return TEXT.manager.updates.idle;
  }
}

function getUpdateVersionLine(status: UpdateStatus | null): string {
  const currentVersion = status?.currentVersion ?? '0.1.0';
  const latestVersion = status?.latestVersion ?? '-';
  return `${TEXT.manager.updates.current} ${currentVersion} / ${TEXT.manager.updates.latest} ${latestVersion}`;
}

function ManagerWindow({
  snapshot,
  bridge,
  bridgeMode
}: {
  snapshot: AppSnapshot;
  bridge: TodoBookBridge;
  bridgeMode: BridgeMode;
}) {
  const [selectedBookId, setSelectedBookId] = React.useState<string | null>(snapshot.books[0]?.id ?? null);
  const [newBookName, setNewBookName] = React.useState('');
  const [templateName, setTemplateName] = React.useState('');
  const [includeStructure, setIncludeStructure] = React.useState(true);
  const [isRenamingBook, setIsRenamingBook] = React.useState(false);
  const [bookNameDraft, setBookNameDraft] = React.useState('');
  const [updateStatus, setUpdateStatus] = React.useState<UpdateStatus | null>(null);
  const [updateManifestDraft, setUpdateManifestDraft] = React.useState(snapshot.preferences.updateManifestUrl);
  const { registerUnlockClick } = useDeveloperModeUnlock();

  const selectedBook = snapshot.books.find((book) => book.id === selectedBookId) ?? snapshot.books[0] ?? null;
  const selectedEdgeTriggerDistance = selectedBook
    ? ensureEdgeTriggerDistance(selectedBook.behavior.edgeTriggerDistance, selectedBook.behavior.edgePeekThickness)
    : 18;
  const selectedRightHandleOffsetPx = selectedBook
    ? ensureRightHandleOffsetPx(selectedBook.behavior.rightHandleOffsetPx)
    : 0;

  React.useEffect(() => {
    if (!selectedBookId && snapshot.books[0]) {
      setSelectedBookId(snapshot.books[0].id);
      return;
    }

    if (selectedBookId && !snapshot.books.some((book) => book.id === selectedBookId)) {
      setSelectedBookId(snapshot.books[0]?.id ?? null);
    }
  }, [selectedBookId, snapshot.books]);

  React.useEffect(() => {
    setIsRenamingBook(false);
  }, [selectedBook?.id]);

  React.useEffect(() => {
    if (!isRenamingBook) {
      setBookNameDraft(selectedBook?.name ?? '');
    }
  }, [isRenamingBook, selectedBook?.name]);

  React.useEffect(() => {
    setUpdateManifestDraft(snapshot.preferences.updateManifestUrl);
  }, [snapshot.preferences.updateManifestUrl]);

  React.useEffect(() => {
    let cancelled = false;
    void bridge.getUpdateStatus().then((status) => {
      if (!cancelled) {
        setUpdateStatus(status);
      }
    });
    const unsubscribe = bridge.onUpdateStatus(setUpdateStatus);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [bridge]);

  async function saveSelectedBook(recipe: (draft: TodoBook) => TodoBook) {
    if (!selectedBook) {
      return;
    }

    const draft = structuredClone(selectedBook);
    draft.appearance = {
      ...draft.appearance,
      taskFontScale: ensureTaskFontScale(draft.appearance.taskFontScale)
    };
    draft.behavior = {
      ...draft.behavior,
      taskClickAction: normalizeTaskClickAction(draft.behavior.taskClickAction),
      edgeTriggerDistance: ensureEdgeTriggerDistance(
        draft.behavior.edgeTriggerDistance,
        draft.behavior.edgePeekThickness
      ),
      rightHandleOffsetPx: ensureRightHandleOffsetPx(draft.behavior.rightHandleOffsetPx)
    };
    await bridge.saveBook(stampBook(recipe(draft)));
  }

  async function createBook() {
    const label = newBookName.trim() || `${TEXT.misc.newBookPrefix} ${snapshot.books.length + 1}`;
    const next = await bridge.createBook(label);
    const created = next.books.find((book) => book.name === label) ?? next.books.at(-1) ?? null;
    setSelectedBookId(created?.id ?? null);
    setNewBookName('');
  }

  async function saveTemplate() {
    if (!selectedBook) {
      return;
    }

    const template = createTemplateFromBook(selectedBook, templateName.trim() || `${selectedBook.name} 模板`, includeStructure);
    await bridge.replaceSnapshot({
      ...snapshot,
      templates: [template, ...snapshot.templates]
    });
    setTemplateName('');
  }

  async function commitBookRename() {
    if (!selectedBook) {
      return;
    }

    const nextName = bookNameDraft.trim() || selectedBook.name || TEXT.misc.unnamedBook;
    setIsRenamingBook(false);
    setBookNameDraft(nextName);

    if (nextName === selectedBook.name) {
      return;
    }

    await saveSelectedBook((draft) => ({
      ...draft,
      name: nextName
    }));
  }

  function cancelBookRename() {
    setIsRenamingBook(false);
    setBookNameDraft(selectedBook?.name ?? '');
  }

  async function applyTemplate(template: BookTemplate) {
    if (!selectedBook) {
      return;
    }

    await bridge.saveBook(
      stampBook({
        ...applyTemplateSnapshot(selectedBook, template.snapshot, {
          preserveTasks: !template.snapshot.includeStructure
        }),
        templateSourceId: template.id
      })
    );
  }

  async function applyFromBook(sourceBook: TodoBook) {
    if (!selectedBook || sourceBook.id === selectedBook.id) {
      return;
    }

    await bridge.saveBook(
      stampBook(
        applyTemplateSnapshot(
          selectedBook,
          createTemplateFromBook(sourceBook, sourceBook.name, true).snapshot,
          { preserveTasks: true }
        )
      )
    );
  }

  async function deleteSelectedBook() {
    if (!selectedBook) {
      return;
    }

    if (!window.confirm(`确认删除“${selectedBook.name || TEXT.misc.unnamedBook}”？`)) {
      return;
    }

    await bridge.deleteBook(selectedBook.id);
  }

  async function handleShowSelectedBook() {
    if (!selectedBook) {
      return;
    }

    registerUnlockClick(selectedBook.id);
    await bridge.showBook(selectedBook.id);
  }

  async function saveUpdatePreferences(
    patch: Partial<Pick<AppSnapshot['preferences'], 'autoCheckUpdates' | 'autoInstallUpdates' | 'updateManifestUrl'>>
  ) {
    await bridge.setUpdatePreferences({
      autoCheckUpdates: snapshot.preferences.autoCheckUpdates,
      autoInstallUpdates: snapshot.preferences.autoInstallUpdates,
      updateManifestUrl: snapshot.preferences.updateManifestUrl,
      ...patch
    });
  }

  async function commitUpdateManifestUrl() {
    const nextUrl = updateManifestDraft.trim();
    if (nextUrl === snapshot.preferences.updateManifestUrl) {
      return;
    }

    await saveUpdatePreferences({ updateManifestUrl: nextUrl });
  }

  const updateBusy = updateStatus?.state === 'checking' || updateStatus?.state === 'downloading' || updateStatus?.state === 'applying';
  const canInstallUpdate = updateStatus?.state === 'available' || updateStatus?.state === 'ready';

  return (
    <div className="manager-window surface">
      <header className="manager-topbar window-drag">
        <div className="title-stack">
          <p className="brand-mark">{TEXT.brand}</p>
          <h1>{TEXT.manager.title}</h1>
        </div>
        <div className="manager-topbar-actions no-drag">
          {bridgeMode === 'mock' ? <span className="mode-chip">{TEXT.misc.mock}</span> : null}
          <button className="secondary-button" onClick={() => void bridge.hideManager?.()} type="button">
            {TEXT.manager.actions.close}
          </button>
        </div>
      </header>

      <div className="manager-shell">
        <aside className="manager-rail no-drag">
          <section className="manager-rail-block">
            <SectionTitle title={TEXT.manager.railTitle} />
            <div className="manager-create-row">
              <input
                className="text-input"
                placeholder={TEXT.manager.createPlaceholder}
                value={newBookName}
                onChange={(event) => setNewBookName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    void createBook();
                  }
                }}
              />
              <button className="primary-button" onClick={() => void createBook()} type="button">
                {TEXT.manager.actions.create}
              </button>
            </div>

            <div className="manager-library-actions">
              <button className="secondary-button" onClick={() => void bridge.importBundle()} type="button">
                {TEXT.manager.actions.importAll}
              </button>
              <button className="secondary-button" onClick={() => void bridge.exportAll()} type="button">
                {TEXT.manager.actions.exportAll}
              </button>
            </div>
          </section>

          <section className="manager-rail-block manager-book-list-block">
            <div className="book-list no-drag">
              {snapshot.books.length === 0 ? (
                <div className="empty-mini">{TEXT.manager.emptyBooks}</div>
              ) : (
                snapshot.books.map((book) => (
                  <button
                    key={book.id}
                    className={`book-list-item ${selectedBook?.id === book.id ? 'selected' : ''}`}
                    onClick={() => setSelectedBookId(book.id)}
                    type="button"
                  >
                    <strong>{book.name || TEXT.misc.unnamedBook}</strong>
                    <span>{getTaskCountLabel(book.tasks.length)}</span>
                  </button>
                ))
              )}
            </div>
          </section>
        </aside>

        <main className="manager-main no-drag">
          {selectedBook ? (
            <section className="manager-panel">
              <div className="manager-book-header">
                <div className="manager-book-heading">
                  <p className="brand-mark">{TEXT.manager.currentBook}</p>
                  {isRenamingBook ? (
                    <input
                      autoFocus
                      className="text-input manager-book-name-input"
                      onBlur={() => void commitBookRename()}
                      onChange={(event) => setBookNameDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          void commitBookRename();
                        }
                        if (event.key === 'Escape') {
                          cancelBookRename();
                        }
                      }}
                      placeholder={TEXT.misc.unnamedBook}
                      value={bookNameDraft}
                    />
                  ) : (
                    <button className="title-edit-trigger manager-title-trigger" onClick={() => setIsRenamingBook(true)} type="button">
                      <h2>{selectedBook.name || TEXT.misc.unnamedBook}</h2>
                    </button>
                  )}
                </div>
              </div>

              <section className="manager-block">
                <SectionTitle title={TEXT.manager.sections.operations} />
                <div className="field-grid">
                  <FieldRow label={TEXT.manager.fields.launchAtLogin}>
                    <label className="toggle-field">
                      <input
                        checked={snapshot.preferences.launchAtLogin}
                        onChange={(event) => void bridge.setLaunchAtLogin(event.target.checked)}
                        type="checkbox"
                      />
                      <span>{snapshot.preferences.launchAtLogin ? TEXT.options.alwaysOnTop.on : TEXT.options.alwaysOnTop.off}</span>
                    </label>
                  </FieldRow>
                </div>
                <div className="manager-divider" />
                <div className="manager-action-grid">
                  <button className="primary-button" onClick={() => void handleShowSelectedBook()} type="button">
                    {TEXT.manager.actions.show}
                  </button>
                  <button className="secondary-button" onClick={() => void bridge.hideBook(selectedBook.id)} type="button">
                    {TEXT.manager.actions.hide}
                  </button>
                  <button className="secondary-button" onClick={() => void bridge.redockBook(selectedBook.id)} type="button">
                    {TEXT.manager.actions.redock}
                  </button>
                  <button className="secondary-button" onClick={() => void bridge.exportBook(selectedBook.id)} type="button">
                    {TEXT.manager.actions.export}
                  </button>
                  <button className="danger-button" onClick={() => void deleteSelectedBook()} type="button">
                    {TEXT.manager.actions.delete}
                  </button>
                </div>
              </section>

              <section className="manager-block">
                <SectionTitle title={TEXT.manager.sections.updates} />
                <div className="field-grid">
                  <FieldRow label={TEXT.manager.fields.updateManifestUrl}>
                    <input
                      className="text-input"
                      onBlur={() => void commitUpdateManifestUrl()}
                      onChange={(event) => setUpdateManifestDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          void commitUpdateManifestUrl();
                          event.currentTarget.blur();
                        }
                      }}
                      placeholder={TEXT.manager.updates.sourcePlaceholder}
                      value={updateManifestDraft}
                    />
                  </FieldRow>

                  <FieldRow label={TEXT.manager.fields.autoUpdate}>
                    <label className="toggle-field">
                      <input
                        checked={snapshot.preferences.autoInstallUpdates}
                        onChange={(event) => void saveUpdatePreferences({ autoInstallUpdates: event.target.checked })}
                        type="checkbox"
                      />
                      <span>{snapshot.preferences.autoInstallUpdates ? TEXT.options.alwaysOnTop.on : TEXT.options.alwaysOnTop.off}</span>
                    </label>
                  </FieldRow>

                  <FieldRow label={TEXT.manager.fields.disableAutoCheckUpdates}>
                    <label className="toggle-field">
                      <input
                        checked={!snapshot.preferences.autoCheckUpdates}
                        onChange={(event) => void saveUpdatePreferences({ autoCheckUpdates: !event.target.checked })}
                        type="checkbox"
                      />
                      <span>{!snapshot.preferences.autoCheckUpdates ? TEXT.options.alwaysOnTop.on : TEXT.options.alwaysOnTop.off}</span>
                    </label>
                  </FieldRow>
                </div>

                <div className="update-panel">
                  <div className="update-status-copy">
                    <strong>{getUpdateStatusLabel(updateStatus)}</strong>
                    <span>{getUpdateVersionLine(updateStatus)}</span>
                    {updateStatus?.error ? <span className="danger-copy">{updateStatus.error}</span> : null}
                  </div>
                  <div className="manager-library-actions">
                    <button
                      className="secondary-button"
                      disabled={updateBusy}
                      onClick={() => void bridge.checkForUpdates()}
                      type="button"
                    >
                      {TEXT.manager.actions.checkUpdates}
                    </button>
                    <button
                      className="primary-button"
                      disabled={!canInstallUpdate || updateBusy}
                      onClick={() => void bridge.installUpdate()}
                      type="button"
                    >
                      {TEXT.manager.actions.installUpdate}
                    </button>
                  </div>
                </div>
              </section>

              <section className="manager-block">
                <SectionTitle title={TEXT.manager.sections.appearance} />
                <div className="field-grid">
                  <FieldRow label={TEXT.book.fields.opacity} value={`${Math.round(selectedBook.appearance.opacity * 100)}%`}>
                    <input
                      max="1"
                      min="0.4"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          appearance: { ...draft.appearance, opacity: Number(event.target.value) }
                        }))
                      }
                      step="0.01"
                      type="range"
                      value={selectedBook.appearance.opacity}
                    />
                  </FieldRow>

                  <FieldRow label={TEXT.book.fields.alwaysOnTop}>
                    <label className="toggle-field">
                      <input
                        checked={selectedBook.appearance.alwaysOnTop}
                        onChange={(event) =>
                          void saveSelectedBook((draft) => ({
                            ...draft,
                            appearance: { ...draft.appearance, alwaysOnTop: event.target.checked }
                          }))
                        }
                        type="checkbox"
                      />
                      <span>
                        {selectedBook.appearance.alwaysOnTop ? TEXT.options.alwaysOnTop.on : TEXT.options.alwaysOnTop.off}
                      </span>
                    </label>
                  </FieldRow>

                  <FieldRow label={TEXT.book.fields.tintHue} value={`${selectedBook.appearance.tintHue}`}>
                    <input
                      max="240"
                      min="180"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          appearance: { ...draft.appearance, tintHue: Number(event.target.value) }
                        }))
                      }
                      step="1"
                      type="range"
                      value={selectedBook.appearance.tintHue}
                    />
                  </FieldRow>

                  <FieldRow
                    label={TEXT.book.fields.tintStrength}
                    value={`${Math.round(selectedBook.appearance.tintStrength * 100)}%`}
                  >
                    <input
                      max="1"
                      min="0"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          appearance: { ...draft.appearance, tintStrength: Number(event.target.value) }
                        }))
                      }
                      step="0.01"
                      type="range"
                      value={selectedBook.appearance.tintStrength}
                    />
                  </FieldRow>

                  <FieldRow label={TEXT.book.fields.density}>
                    <select
                      className="text-input"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          appearance: {
                            ...draft.appearance,
                            density: event.target.value as TodoBook['appearance']['density']
                          }
                        }))
                      }
                      value={selectedBook.appearance.density}
                    >
                      <option value="compact">{TEXT.options.density.compact}</option>
                      <option value="airy">{TEXT.options.density.airy}</option>
                    </select>
                  </FieldRow>

                  <FieldRow
                    label={TEXT.book.fields.taskFontScale}
                    value={`${Math.round(ensureTaskFontScale(selectedBook.appearance.taskFontScale) * 100)}%`}
                  >
                    <input
                      max="1.4"
                      min="0.85"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          appearance: { ...draft.appearance, taskFontScale: Number(event.target.value) }
                        }))
                      }
                      step="0.05"
                      type="range"
                      value={ensureTaskFontScale(selectedBook.appearance.taskFontScale)}
                    />
                  </FieldRow>
                </div>
              </section>

              <section className="manager-block">
                <SectionTitle title={TEXT.manager.sections.behavior} />
                <div className="field-grid">
                  <FieldRow label={TEXT.book.fields.expandedGap} value={`${selectedBook.behavior.expandedGap}px`}>
                    <input
                      max="48"
                      min="8"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          behavior: { ...draft.behavior, expandedGap: Number(event.target.value) }
                        }))
                      }
                      step="1"
                      type="range"
                      value={selectedBook.behavior.expandedGap}
                    />
                  </FieldRow>

                  <FieldRow label={TEXT.book.fields.edgePeekThickness} value={`${selectedBook.behavior.edgePeekThickness}px`}>
                    <input
                      max="28"
                      min="6"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          behavior: { ...draft.behavior, edgePeekThickness: Number(event.target.value) }
                        }))
                      }
                      step="1"
                      type="range"
                      value={selectedBook.behavior.edgePeekThickness}
                    />
                  </FieldRow>

                  <FieldRow label={TEXT.book.fields.edgeTriggerDistance} value={`${selectedEdgeTriggerDistance}px`}>
                    <input
                      max="64"
                      min="1"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          behavior: { ...draft.behavior, edgeTriggerDistance: Number(event.target.value) }
                        }))
                      }
                      step="1"
                      type="range"
                      value={selectedEdgeTriggerDistance}
                    />
                  </FieldRow>

                  <DeveloperRightHandleOffsetField
                    book={selectedBook}
                    value={selectedRightHandleOffsetPx}
                    onChange={(nextValue) =>
                      void saveSelectedBook((draft) => ({
                        ...draft,
                        behavior: { ...draft.behavior, rightHandleOffsetPx: ensureRightHandleOffsetPx(nextValue) }
                      }))
                    }
                  />

                  <FieldRow label={TEXT.book.fields.handleLength} value={`${selectedBook.behavior.handleLength}px`}>
                    <input
                      max="220"
                      min="48"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          behavior: { ...draft.behavior, handleLength: Number(event.target.value) }
                        }))
                      }
                      step="1"
                      type="range"
                      value={selectedBook.behavior.handleLength}
                    />
                  </FieldRow>

                  <FieldRow label={TEXT.book.fields.autoHideDelayMs} value={`${selectedBook.behavior.autoHideDelayMs}ms`}>
                    <input
                      max="1400"
                      min="160"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          behavior: { ...draft.behavior, autoHideDelayMs: Number(event.target.value) }
                        }))
                      }
                      step="20"
                      type="range"
                      value={selectedBook.behavior.autoHideDelayMs}
                    />
                  </FieldRow>

                  <FieldRow label={TEXT.book.fields.taskClickAction}>
                    <select
                      className="text-input"
                      onChange={(event) =>
                        void saveSelectedBook((draft) => ({
                          ...draft,
                          behavior: {
                            ...draft.behavior,
                            taskClickAction: event.target.value as TodoBook['behavior']['taskClickAction']
                          }
                        }))
                      }
                      value={normalizeTaskClickAction(selectedBook.behavior.taskClickAction)}
                    >
                      <option value="open-detail">{TEXT.options.taskClickAction['open-detail']}</option>
                      <option value="copy-field">{TEXT.options.taskClickAction['copy-field']}</option>
                      <option value="none">{TEXT.options.taskClickAction.none}</option>
                    </select>
                  </FieldRow>
                </div>

                <div className="manager-divider" />

                <TemplateLists
                  includeStructure={includeStructure}
                  onApplyBook={(book) => void applyFromBook(book)}
                  onApplyTemplate={(template) => void applyTemplate(template)}
                  onIncludeStructureChange={setIncludeStructure}
                  onSaveTemplate={() => void saveTemplate()}
                  onTemplateNameChange={setTemplateName}
                  selectedBook={selectedBook}
                  snapshot={snapshot}
                  templateName={templateName}
                />
              </section>
            </section>
          ) : (
            <section className="empty-state">
              <p className="brand-mark">{TEXT.brand}</p>
              <h2>{TEXT.manager.emptyBooks}</h2>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

function BookWindow({
  snapshot,
  context,
  bridge,
  bridgeMode
}: {
  snapshot: AppSnapshot;
  context: LaunchContext;
  bridge: TodoBookBridge;
  bridgeMode: BridgeMode;
}) {
  const bookRecord = snapshot.books.find((candidate) => candidate.id === context.bookId) ?? null;
  const [templateName, setTemplateName] = React.useState('');
  const [includeStructure, setIncludeStructure] = React.useState(true);
  const [draft, setDraft] = React.useState<TaskDraft | null>(null);
  const [dialog, setDialog] = React.useState<DialogState>(null);
  const [renamingGroupId, setRenamingGroupId] = React.useState<string | null>(null);
  const [groupTitleDraft, setGroupTitleDraft] = React.useState('');
  const [isRenamingHeader, setIsRenamingHeader] = React.useState(false);
  const [bookTitleDraft, setBookTitleDraft] = React.useState('');
  const [dragState, setDragState] = React.useState<DragState>(null);
  const [dragPreview, setDragPreview] = React.useState<DragPreview>(null);
  const [taskDropTarget, setTaskDropTarget] = React.useState<TaskDropTarget | null>(null);
  const [groupDropTarget, setGroupDropTarget] = React.useState<GroupDropTarget | null>(null);
  const [dropSettling, setDropSettling] = React.useState<DropSettlingState>(null);
  const [optimisticOrder, setOptimisticOrder] = React.useState<OptimisticOrderState | null>(null);
  const [copyToastToken, setCopyToastToken] = React.useState(0);
  const systemGroupIdsRef = React.useRef<SystemGroupIds>({ inboxId: null, completedId: null });
  const taskDropTargetRef = React.useRef<TaskDropTarget | null>(null);
  const groupDropTargetRef = React.useRef<GroupDropTarget | null>(null);
  const taskDragLayoutRef = React.useRef<TaskDragLayout | null>(null);
  const groupDragLayoutRef = React.useRef<GroupDragLayout | null>(null);
  const copyToastTimerRef = React.useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const dropSettlingRafRef = React.useRef<number | null>(null);

  if (!bookRecord) {
    return (
      <div className="book-window">
        <div className="book-frame surface">
          <div className="empty-state">
            <p className="brand-mark">{TEXT.brand}</p>
            <h2>这本清单已不存在</h2>
            <button className="secondary-button" onClick={() => void bridge.showManager()} type="button">
              {TEXT.book.buttons.manager}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const book = bookRecord;
  const taskFontScale = ensureTaskFontScale(book.appearance.taskFontScale);
  const edgeTriggerDistance = ensureEdgeTriggerDistance(book.behavior.edgeTriggerDistance, book.behavior.edgePeekThickness);
  const rightHandleOffsetPx = ensureRightHandleOffsetPx(book.behavior.rightHandleOffsetPx);

  const systemGroupIds = detectSystemGroupIds(book, systemGroupIdsRef.current);
  systemGroupIdsRef.current = systemGroupIds;

  const orderedGroups = sortItemsByIdOrder(
    sortGroups(book.groups, systemGroupIds.completedId),
    optimisticOrder?.bookId === book.id ? optimisticOrder.groupIds : undefined
  );
  const activeTask = book.tasks.find((task) => task.id === book.uiState.activeTaskId) ?? null;
  const headerTint = `hsla(${book.appearance.tintHue}, 40%, 68%, ${book.appearance.tintStrength})`;
  const isDraftDirty = isTaskDraftDirty(draft, activeTask);

  function buildTaskProjectionState(
    layout: TaskDragLayout | null,
    preview: Extract<DragPreview, { kind: 'task' }> | null,
    draggedTaskId: string,
    target: TaskDropTarget | null
  ): TaskProjectionState | null {
    if (!layout || !preview || !target) {
      return null;
    }

    return {
      draggedTaskId,
      sourceGroupId: preview.groupId,
      draggedHeight: preview.height,
      projection: projectTaskDrag(
        {
          groups: layout.groups,
          rows: layout.rows.map((row) => ({
            taskId: row.taskId,
            groupId: row.groupId,
            top: row.top,
            height: row.height
          }))
        },
        {
          draggedTaskId,
          sourceGroupId: preview.groupId,
          draggedHeight: preview.height,
          target
        }
      )
    };
  }

  function buildGroupProjectionState(
    layout: GroupDragLayout | null,
    preview: Extract<DragPreview, { kind: 'group' }> | null,
    draggedGroupId: string,
    target: GroupDropTarget | null
  ): GroupProjectionState | null {
    if (!layout || !preview || !target) {
      return null;
    }

    return {
      draggedGroupId,
      projection: projectGroupDrag(
        {
          groups: layout.groups.map((group) => ({
            groupId: group.groupId,
            top: group.top,
            height: group.height
          }))
        },
        {
          draggedGroupId,
          draggedHeight: preview.height,
          target
        }
      )
    };
  }

  const activeTaskProjectionState =
    dragState?.kind === 'task' && dragPreview?.kind === 'task'
      ? buildTaskProjectionState(taskDragLayoutRef.current, dragPreview, dragState.taskId, taskDropTarget)
      : null;
  const activeGroupProjectionState =
    dragState?.kind === 'group' && dragPreview?.kind === 'group'
      ? buildGroupProjectionState(groupDragLayoutRef.current, dragPreview, dragState.groupId, groupDropTarget)
      : null;
  const currentTaskProjectionState = dropSettling?.kind === 'task' ? dropSettling.state : activeTaskProjectionState;
  const currentGroupProjectionState = dropSettling?.kind === 'group' ? dropSettling.state : activeGroupProjectionState;

  React.useEffect(() => {
    taskDropTargetRef.current = taskDropTarget;
  }, [taskDropTarget]);

  React.useEffect(() => {
    setIsRenamingHeader(false);
  }, [book.id]);

  React.useEffect(() => {
    if (!isRenamingHeader) {
      setBookTitleDraft(book.name ?? '');
    }
  }, [book.name, isRenamingHeader]);

  React.useEffect(() => {
    if (!optimisticOrder) {
      return;
    }

    if (optimisticOrder.bookId !== book.id || optimisticOrder.bookUpdatedAt === book.updatedAt) {
      setOptimisticOrder(null);
    }
  }, [book.id, book.updatedAt, optimisticOrder]);

  React.useEffect(() => {
    groupDropTargetRef.current = groupDropTarget;
  }, [groupDropTarget]);

  React.useEffect(() => {
    if (!activeTask) {
      setDraft((current) => (current?.isNew ? current : null));
      return;
    }

    setDraft((current) => {
      if (!current || current.bookId !== book.id || current.taskId !== activeTask.id) {
        return buildTaskDraft(book.id, activeTask);
      }

      return isTaskDraftDirty(current, activeTask) ? current : buildTaskDraft(book.id, activeTask);
    });
  }, [activeTask, book.id]);

  React.useEffect(
    () => () => {
      if (copyToastTimerRef.current !== null) {
        window.clearTimeout(copyToastTimerRef.current);
      }
      if (dropSettlingRafRef.current !== null) {
        window.cancelAnimationFrame(dropSettlingRafRef.current);
      }
    },
    []
  );

  React.useEffect(() => {
    if (!dragState) {
      return;
    }

    const activeTaskDragId = dragState.kind === 'task' ? dragState.taskId : null;
    const activeGroupDragId = dragState.kind === 'group' ? dragState.groupId : null;
    const activeTaskDrag = dragState.kind === 'task' ? dragState : null;
    const activeGroupDrag = dragState.kind === 'group' ? dragState : null;
    const activeTaskPreview =
      activeTaskDrag && dragPreview?.kind === 'task' && dragPreview.taskId === activeTaskDrag.taskId ? dragPreview : null;
    const activeGroupPreview =
      activeGroupDrag && dragPreview?.kind === 'group' && dragPreview.groupId === activeGroupDrag.groupId ? dragPreview : null;
    const activePointerId = dragState.pointerId;

    async function commitDrag() {
      if (activeTaskDrag) {
        const target = taskDropTargetRef.current;
        if (!target) {
          clearDragState();
          return;
        }

        const taskLayout = taskDragLayoutRef.current;
        const taskProjectionState = buildTaskProjectionState(
          taskLayout,
          activeTaskPreview,
          activeTaskDrag.taskId,
          target
        );
        const nextBook = taskProjectionState
          ? applyTaskDragProjectionToBook(
              book,
              taskProjectionState.projection,
              activeTaskDrag.taskId,
              systemGroupIdsRef.current
            )
          : moveTaskInBook(book, activeTaskDrag.taskId, target, systemGroupIdsRef.current);
        if (nextBook === book) {
          clearDragState();
          return;
        }

        const stampedBook = stampBook(nextBook);
        setOptimisticOrder(buildOptimisticOrderState(stampedBook, systemGroupIdsRef.current.completedId));
        if (taskProjectionState) {
          settleDragState({ kind: 'task', state: taskProjectionState });
        } else {
          clearDragState();
        }
        try {
          await bridge.saveBook(stampedBook);
        } catch {
          setOptimisticOrder(null);
        }
        return;
      }

      const target = groupDropTargetRef.current;
      if (!target) {
        clearDragState();
        return;
      }

      if (!activeGroupDrag) {
        clearDragState();
        return;
      }

      const groupLayout = groupDragLayoutRef.current;
      const groupProjectionState = buildGroupProjectionState(
        groupLayout,
        activeGroupPreview,
        activeGroupDrag.groupId,
        target
      );
      const nextBook = groupProjectionState
        ? applyGroupDragProjectionToBook(
            book,
            groupProjectionState.projection,
            systemGroupIdsRef.current
          )
        : moveGroupInBook(book, activeGroupDrag.groupId, target.groupId, target.position, systemGroupIdsRef.current);
      if (nextBook === book) {
        clearDragState();
        return;
      }

      const stampedBook = stampBook(nextBook);
      setOptimisticOrder(buildOptimisticOrderState(stampedBook, systemGroupIdsRef.current.completedId));
      if (groupProjectionState) {
        settleDragState({ kind: 'group', state: groupProjectionState });
      } else {
        clearDragState();
      }
      try {
        await bridge.saveBook(stampedBook);
      } catch {
        setOptimisticOrder(null);
      }
    }

    function handlePointerMove(event: PointerEvent) {
      if (event.pointerId !== activePointerId) {
        return;
      }

      if (activeTaskDrag) {
        const layout = taskDragLayoutRef.current;
        if (layout && activeTaskDragId) {
          setTaskDropTarget((current) =>
            resolveTaskDropTargetFromLayout(layout, activeTaskDragId, event.clientY, current)
          );
        }
        setDragPreview((current) =>
          current && current.kind === 'task'
            ? {
                ...current,
                x: event.clientX - current.offsetX,
                y: event.clientY - current.offsetY
              }
            : current
        );
        return;
      }

      const layout = groupDragLayoutRef.current;
      if (layout && activeGroupDragId) {
        setGroupDropTarget((current) =>
          resolveGroupDropTargetFromLayout(layout, activeGroupDragId, event.clientY, current)
        );
      }
      setDragPreview((current) =>
        current && current.kind === 'group'
          ? {
              ...current,
              x: event.clientX - current.offsetX,
              y: event.clientY - current.offsetY
            }
          : current
      );
    }

    function handlePointerFinish(event: PointerEvent) {
      if (event.pointerId !== activePointerId) {
        return;
      }

      void commitDrag();
    }

    function handlePointerCancel(event: PointerEvent) {
      if (event.pointerId !== activePointerId) {
        return;
      }

      clearDragState();
    }

    function handleBlur() {
      clearDragState();
    }

    document.body.classList.add('is-drag-sorting');
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerFinish);
    window.addEventListener('pointercancel', handlePointerCancel);
    window.addEventListener('blur', handleBlur);

    return () => {
      document.body.classList.remove('is-drag-sorting');
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerFinish);
      window.removeEventListener('pointercancel', handlePointerCancel);
      window.removeEventListener('blur', handleBlur);
    };
  }, [book, bridge, dragPreview, dragState]);

  function persistBook(recipe: (draftBook: TodoBook) => TodoBook) {
    const draftBook = structuredClone(book);
    draftBook.appearance = {
      ...draftBook.appearance,
      taskFontScale: ensureTaskFontScale(draftBook.appearance.taskFontScale)
    };
    draftBook.behavior = {
      ...draftBook.behavior,
      taskClickAction: normalizeTaskClickAction(draftBook.behavior.taskClickAction),
      edgeTriggerDistance: ensureEdgeTriggerDistance(
        draftBook.behavior.edgeTriggerDistance,
        draftBook.behavior.edgePeekThickness
      ),
      rightHandleOffsetPx: ensureRightHandleOffsetPx(draftBook.behavior.rightHandleOffsetPx)
    };
    const nextBook = recipe(draftBook);
    return bridge.saveBook(
      stampBook({
        ...nextBook,
        tasks: nextBook.tasks.map((task) => ({
          ...task,
          restoreGroupId: getTaskRestoreGroupId(task)
        }))
      })
    );
  }

  async function saveBook(recipe: (draftBook: TodoBook) => TodoBook) {
    await persistBook(recipe);
  }

  async function navigateTo(page: TodoBook['uiState']['page'], activeTaskId: string | null = book.uiState.activeTaskId) {
    await saveBook((draftBook) => ({
      ...draftBook,
      uiState: {
        ...draftBook.uiState,
        page,
        activeTaskId
      }
    }));
  }

  async function openTask(taskId: string) {
    await navigateTo('edit', taskId);
  }

  async function commitHeaderRename() {
    const nextName = bookTitleDraft.trim() || book.name || TEXT.misc.unnamedBook;
    setIsRenamingHeader(false);
    setBookTitleDraft(nextName);

    if (nextName === book.name) {
      return;
    }

    await saveBook((draftBook) => ({
      ...draftBook,
      name: nextName
    }));
  }

  function cancelHeaderRename() {
    setIsRenamingHeader(false);
    setBookTitleDraft(book.name ?? '');
  }

  function showCopyToast() {
    if (copyToastTimerRef.current !== null) {
      window.clearTimeout(copyToastTimerRef.current);
    }

    setCopyToastToken(Date.now() + Math.random());
    copyToastTimerRef.current = window.setTimeout(() => {
      setCopyToastToken(0);
      copyToastTimerRef.current = null;
    }, 900);
  }

  async function copyTextWithToast(text: string) {
    await bridge.copyText(text);
    showCopyToast();
  }

  async function copyTaskWithToast(task: TaskItem) {
    await bridge.copyTask(task);
    showCopyToast();
  }

  async function handleTaskClick(task: TaskItem, event: React.MouseEvent<HTMLElement>) {
    if (dragState) {
      return;
    }

    switch (normalizeTaskClickAction(book.behavior.taskClickAction)) {
      case 'copy-field': {
        const fieldElement = (event.target as HTMLElement).closest<HTMLElement>('[data-task-copy-field]');
        const field = fieldElement?.dataset.taskCopyField as TaskCopyField | undefined;
        if (!field) {
          return;
        }

        const value = getTaskFieldValue(task, field);
        if (!value) {
          return;
        }

        await copyTextWithToast(value);
        return;
      }
      case 'none':
        return;
      default:
        await openTask(task.id);
    }
  }

  async function createTask() {
    const created = createTaskInBook(book, systemGroupIdsRef.current);
    systemGroupIdsRef.current = created.systemGroupIds;
    setDraft(created.draft);
    await bridge.saveBook(
      stampBook({
        ...created.book,
        uiState: {
          ...created.book.uiState,
          page: 'edit',
          activeTaskId: null
        }
      })
    );
  }

  async function createGroup() {
    const created = createGroupInBook(book, systemGroupIdsRef.current);
    setRenamingGroupId(created.groupId);
    setGroupTitleDraft(`${TEXT.misc.newGroupPrefix} ${book.groups.length + 1}`);
    await bridge.saveBook(stampBook(created.book));
  }

  async function toggleComplete(taskId: string) {
    const toggled = toggleTaskComplete(book, taskId, systemGroupIdsRef.current);
    systemGroupIdsRef.current = toggled.systemGroupIds;
    await bridge.saveBook(stampBook(toggled.book));
  }

  async function saveTemplate() {
    const template = createTemplateFromBook(book, templateName.trim() || `${book.name} 模板`, includeStructure);
    await bridge.replaceSnapshot({
      ...snapshot,
      templates: [template, ...snapshot.templates]
    });
    setTemplateName('');
  }

  async function applyTemplate(template: BookTemplate) {
    await bridge.saveBook(
      stampBook({
        ...applyTemplateSnapshot(book, template.snapshot, {
          preserveTasks: !template.snapshot.includeStructure
        }),
        templateSourceId: template.id
      })
    );
  }

  async function applyFromBook(sourceBook: TodoBook) {
    await bridge.saveBook(
      stampBook(
        applyTemplateSnapshot(book, createTemplateFromBook(sourceBook, sourceBook.name, true).snapshot, {
          preserveTasks: true
        })
      )
    );
  }

  function startRenameGroup(group: TaskGroup) {
    setRenamingGroupId(group.id);
    setGroupTitleDraft(group.title);
  }

  async function commitRenameGroup() {
    if (!renamingGroupId) {
      return;
    }

    const title = groupTitleDraft.trim() || TEXT.misc.unnamedGroup;
    const targetId = renamingGroupId;
    setRenamingGroupId(null);
    setGroupTitleDraft('');
    await saveBook((draftBook) => ({
      ...draftBook,
      groups: draftBook.groups.map((group) => (group.id === targetId ? { ...group, title } : group))
    }));
  }

  async function deleteGroup(groupId: string) {
    const nextGroups = book.groups.filter((group) => group.id !== groupId);
    const nextCompletedId = systemGroupIdsRef.current.completedId === groupId ? null : systemGroupIdsRef.current.completedId;
    const nextInboxId = systemGroupIdsRef.current.inboxId === groupId ? null : systemGroupIdsRef.current.inboxId;
    systemGroupIdsRef.current = {
      inboxId: nextInboxId,
      completedId: nextCompletedId
    };
    setDialog(null);
    setRenamingGroupId(null);

    await bridge.saveBook(
      stampBook({
        ...book,
        groups: reindexGroups(nextGroups, nextCompletedId),
        tasks: book.tasks.filter((task) => task.groupId !== groupId)
      })
    );
  }

  async function orderGroupByDeadline(groupId: string) {
    const nextBook = sortGroupTasksByDeadline(book, groupId, systemGroupIdsRef.current.completedId);
    if (nextBook === book) {
      return;
    }

    const stampedBook = stampBook(nextBook);
    setOptimisticOrder(buildOptimisticOrderState(stampedBook, systemGroupIdsRef.current.completedId));
    try {
      await bridge.saveBook(stampedBook);
    } catch {
      setOptimisticOrder(null);
    }
  }

  async function saveDraft(mode: 'stay' | 'back') {
    if (!draft) {
      return;
    }

    let nextBook = structuredClone(book);
    let nextSystem = systemGroupIdsRef.current;

    if (draft.isNew) {
      const createdTask = {
        ...createTaskRecord(draft.groupId, 0, draft.title || TEXT.misc.unnamedTask),
        title: draft.title,
        deadline: draft.deadline || null,
        body: draft.body,
        notes: draft.notes,
        displayMode: draft.displayMode,
        completed: draft.groupId === nextSystem.completedId
      };
      const ordered = sortGroups(nextBook.groups, nextSystem.completedId);
      const groupedTasks = new Map(
        ordered.map((group) => [group.id, sortTasks(nextBook.tasks.filter((task) => task.groupId === group.id))])
      );
      const targetTasks = groupedTasks.get(draft.groupId) ?? [];
      targetTasks.unshift(createdTask);
      groupedTasks.set(draft.groupId, targetTasks);
      nextBook = {
        ...nextBook,
        tasks: buildTasksFromGroups(nextBook.groups, groupedTasks, nextSystem.completedId),
        uiState: {
          ...nextBook.uiState,
          page: mode === 'back' ? 'list' : 'edit',
          activeTaskId: mode === 'back' ? null : createdTask.id
        }
      };

      await bridge.saveBook(stampBook(nextBook));
      setDraft(mode === 'back' ? null : buildTaskDraft(book.id, createdTask));
      setDialog(null);
      return;
    }

    if (!activeTask) {
      return;
    }

    const groupChanged = draft.groupId !== activeTask.groupId;
    const endsInCompleted = draft.groupId === nextSystem.completedId;
    const startsInCompleted = activeTask.groupId === nextSystem.completedId || activeTask.completed;
    const nextRestoreGroupId = endsInCompleted
      ? activeTask.groupId === nextSystem.completedId
        ? getTaskRestoreGroupId(activeTask)
        : activeTask.groupId
      : startsInCompleted
        ? null
        : getTaskRestoreGroupId(activeTask);

    if (groupChanged) {
      nextBook = moveTaskInBook(nextBook, activeTask.id, { groupId: draft.groupId, taskId: null, position: 'end' }, nextSystem);
    }

    nextBook = {
      ...nextBook,
      tasks: nextBook.tasks.map((task) =>
        task.id === activeTask.id
          ? {
              ...task,
              title: draft.title,
              deadline: draft.deadline || null,
              body: draft.body,
              notes: draft.notes,
              displayMode: draft.displayMode,
              completed: endsInCompleted ? true : startsInCompleted ? false : task.completed,
              restoreGroupId: nextRestoreGroupId,
              updatedAt: nowIso()
            }
          : task
      ),
      uiState: {
        ...nextBook.uiState,
        page: mode === 'back' ? 'list' : 'edit',
        activeTaskId: mode === 'back' ? null : activeTask.id
      }
    };

    if (endsInCompleted && nextSystem.completedId) {
      nextBook = moveTaskInBook(
        nextBook,
        activeTask.id,
        { groupId: nextSystem.completedId, taskId: null, position: 'end' },
        nextSystem
      );
    }

    if (startsInCompleted && !endsInCompleted && draft.groupId) {
      nextBook = moveTaskInBook(nextBook, activeTask.id, { groupId: draft.groupId, taskId: null, position: 'end' }, nextSystem);
    }

    systemGroupIdsRef.current = nextSystem;
    await bridge.saveBook(stampBook(nextBook));
    setDraft((current) =>
      mode === 'back'
        ? null
        : current && activeTask
          ? buildTaskDraft(book.id, { ...activeTask, ...current, deadline: current.deadline || null })
          : current
    );
    setDialog(null);
  }

  async function backFromEditor() {
    if (!isDraftDirty) {
      setDraft(null);
      await navigateTo('list', null);
      return;
    }

    setDialog({ type: 'unsaved' });
  }

  async function discardDraftAndBack() {
    setDialog(null);
    setDraft(null);
    await navigateTo('list', null);
  }

  async function removeTask(taskId: string) {
    if (draft?.isNew) {
      setDraft(null);
      await navigateTo('list', null);
      return;
    }

    await saveBook((draftBook) => ({
      ...draftBook,
      tasks: draftBook.tasks.filter((task) => task.id !== taskId),
      uiState: {
        ...draftBook.uiState,
        page: 'list',
        activeTaskId: null
      }
    }));
  }

  function captureTaskDragLayout(): TaskDragLayout {
    const groups = Array.from(document.querySelectorAll<HTMLElement>('[data-task-drop-group-id]'))
      .map((element) => {
        const groupId = element.dataset.taskDropGroupId;
        if (!groupId) {
          return null;
        }

        const rect = element.getBoundingClientRect();
        return {
          groupId,
          top: rect.top,
          bottom: rect.bottom
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      .sort((left, right) => left.top - right.top);

    const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-task-drop-task-id]'))
      .map((element) => {
        const taskId = element.dataset.taskDropTaskId;
        const groupId = element.dataset.taskDropGroupId;
        if (!taskId || !groupId) {
          return null;
        }

        const rect = element.getBoundingClientRect();
        return {
          taskId,
          groupId,
          top: rect.top,
          height: rect.height,
          midY: rect.top + rect.height / 2
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      .sort((left, right) => left.top - right.top);

    return { groups, rows };
  }

  function captureGroupDragLayout(): GroupDragLayout {
    const groups = Array.from(document.querySelectorAll<HTMLElement>('[data-group-drop-id]'))
      .map((element) => {
        const groupId = element.dataset.groupDropId;
        if (!groupId) {
          return null;
        }

        const rect = element.getBoundingClientRect();
        return {
          groupId,
          top: rect.top,
          height: rect.height,
          midY: rect.top + rect.height / 2
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
      .sort((left, right) => left.top - right.top);

    return { groups };
  }

  function startTaskDrag(event: React.PointerEvent<HTMLButtonElement>, taskId: string) {
    if (event.button !== 0) {
      return;
    }

    const row = event.currentTarget.closest<HTMLElement>('.task-row');
    if (!row) {
      return;
    }

    const rect = row.getBoundingClientRect();
    event.preventDefault();
    event.stopPropagation();
    if (dropSettlingRafRef.current !== null) {
      window.cancelAnimationFrame(dropSettlingRafRef.current);
      dropSettlingRafRef.current = null;
    }
    setDropSettling(null);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    taskDragLayoutRef.current = captureTaskDragLayout();
    groupDragLayoutRef.current = null;
    setDragState({ kind: 'task', taskId, pointerId: event.pointerId });
    setDragPreview({
      kind: 'task',
      taskId,
      groupId: row.dataset.taskDropGroupId ?? '',
      width: rect.width,
      height: rect.height,
      x: rect.left,
      y: rect.top,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top
    });
    setTaskDropTarget(null);
    setGroupDropTarget(null);
  }

  function startGroupDrag(event: React.PointerEvent<HTMLButtonElement>, groupId: string) {
    if (event.button !== 0) {
      return;
    }

    const block = event.currentTarget.closest<HTMLElement>('.group-block');
    if (!block) {
      return;
    }

    const rect = block.getBoundingClientRect();
    event.preventDefault();
    event.stopPropagation();
    if (dropSettlingRafRef.current !== null) {
      window.cancelAnimationFrame(dropSettlingRafRef.current);
      dropSettlingRafRef.current = null;
    }
    setDropSettling(null);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    groupDragLayoutRef.current = captureGroupDragLayout();
    taskDragLayoutRef.current = null;
    setDragState({ kind: 'group', groupId, pointerId: event.pointerId });
    setDragPreview({
      kind: 'group',
      groupId,
      width: rect.width,
      height: rect.height,
      x: rect.left,
      y: rect.top,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top
    });
    setGroupDropTarget(null);
    setTaskDropTarget(null);
  }

  function clearDragState() {
    if (dropSettlingRafRef.current !== null) {
      window.cancelAnimationFrame(dropSettlingRafRef.current);
      dropSettlingRafRef.current = null;
    }
    taskDragLayoutRef.current = null;
    groupDragLayoutRef.current = null;
    setDragState(null);
    setDragPreview(null);
    setTaskDropTarget(null);
    setGroupDropTarget(null);
    setDropSettling(null);
  }

  function settleDragState(state: Exclude<DropSettlingState, null>) {
    if (dropSettlingRafRef.current !== null) {
      window.cancelAnimationFrame(dropSettlingRafRef.current);
    }

    setDropSettling(state);
    dropSettlingRafRef.current = window.requestAnimationFrame(() => {
      dropSettlingRafRef.current = window.requestAnimationFrame(() => {
        dropSettlingRafRef.current = null;
        clearDragState();
      });
    });
  }

function getTaskRowOffset(_groupId: string, _taskId: string): number {
  return 0;
}

  function getGroupBlockOffset(groupId: string): number {
    if (!currentGroupProjectionState) {
      return 0;
    }

    const layout = groupDragLayoutRef.current;
    if (!layout) {
      return 0;
    }

    const currentRow = layout.groups.find((group) => group.groupId === groupId);
    if (!currentRow || groupId === currentGroupProjectionState.draggedGroupId) {
      return 0;
    }

    const previewTop = currentGroupProjectionState.projection.previewTopByGroupId[groupId];
    if (typeof previewTop !== 'number') {
      return 0;
    }

    return previewTop - currentRow.top;
  }

  function getRenderTasks(groupId: string): TaskItem[] {
    const projectedOrder = currentTaskProjectionState?.projection.taskIdsByGroup[groupId];
    if (projectedOrder) {
      return sortItemsByIdOrder(
        sortTasks(book.tasks.filter((task) => task.groupId === groupId)),
        projectedOrder
      );
    }

    return sortItemsByIdOrder(
      sortTasks(book.tasks.filter((task) => task.groupId === groupId)),
      optimisticOrder?.bookId === book.id ? optimisticOrder.taskIdsByGroup[groupId] : undefined
    );
  }

  function getTaskRenderItems(groupId: string, tasks: TaskItem[]) {
    if (!currentTaskProjectionState) {
      return tasks.map((task) => ({ kind: 'task' as const, taskId: task.id }));
    }

    return buildTaskRenderItems(
      tasks.map((task) => task.id),
      {
        groupId,
        draggedTaskId: currentTaskProjectionState.draggedTaskId,
        draggedHeight: currentTaskProjectionState.draggedHeight,
        dropSlotIndexByGroup: currentTaskProjectionState.projection.dropSlotIndexByGroup
      }
    );
  }

  function renderDragPreview() {
    if (!dragPreview) {
      return null;
    }

    if (dragPreview.kind === 'task') {
      const task = book.tasks.find((candidate) => candidate.id === dragPreview.taskId);
      if (!task) {
        return null;
      }

      const bodyText = getTaskBodyText(task);
      const meta = getTaskMeta(task);
      return createPortal(
        <div className="drag-layer" style={{ ['--task-font-scale' as string]: String(taskFontScale) }}>
          <div
            className="drag-preview drag-preview-task"
            style={{
              width: dragPreview.width,
              transform: `translate3d(${dragPreview.x}px, ${dragPreview.y}px, 0)`
            }}
          >
            <div className={`task-row drag-preview-row`} data-display-mode={task.displayMode}>
              <span className={`task-status ${task.completed ? 'done' : ''}`} />
              <div className="task-main">
                <div className="task-title-line">
                  <strong className="task-title">{task.title || TEXT.misc.unnamedTask}</strong>
                  {task.deadline ? <span className="task-deadline">{task.deadline}</span> : null}
                </div>
                {bodyText ? <p className={`task-body ${task.displayMode === 'title-full' ? 'full' : 'summary'}`}>{bodyText}</p> : null}
                {meta.length > 0 ? (
                  <div className="task-meta">
                    {meta.map((item) => (
                      <span key={item.key} className="task-meta-item">
                        <span className="task-meta-label">{item.label}</span>
                        <span className="task-meta-value">{item.value}</span>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>,
        document.body
      );
    }

    const group = orderedGroups.find((candidate) => candidate.id === dragPreview.groupId);
    if (!group) {
      return null;
    }

    const groupTasks = sortTasks(book.tasks.filter((task) => task.groupId === group.id));
    return createPortal(
      <div className="drag-layer">
        <div
          className="drag-preview drag-preview-group"
          style={{
            width: dragPreview.width,
            minHeight: dragPreview.height,
            transform: `translate3d(${dragPreview.x}px, ${dragPreview.y}px, 0)`
          }}
        >
          <div className="group-head group-head-preview">
            <div className="group-head-main">
              <span className="drag-handle group-drag-handle drag-handle-static" aria-hidden="true">
                <DragGripIcon />
              </span>
              <div className="group-title-line">
                <h2>{group.title}</h2>
                <span>{getTaskCountLabel(groupTasks.length)}</span>
              </div>
            </div>
          </div>
          <div className="group-divider" />
        </div>
      </div>,
      document.body
    );
  }

  async function createTaskInGroup(groupId: string) {
    const created = createTaskInBook(book, systemGroupIdsRef.current, groupId);
    systemGroupIdsRef.current = created.systemGroupIds;
    setDraft(created.draft);
    await bridge.saveBook(
      stampBook({
        ...created.book,
        uiState: {
          ...created.book.uiState,
          page: 'edit',
          activeTaskId: null
        }
      })
    );
  }

  async function returnFromSettings() {
    if (draft) {
      await navigateTo('edit', draft.isNew ? null : draft.taskId);
      return;
    }

    await navigateTo('list', null);
  }

  function renderSettingsSheet() {
    return (
      <div className="sheet settings-sheet no-drag">
        <div className="sheet-toolbar">
          <div className="segmented-control">
            <button
              className={book.uiState.settingsTab === 'appearance' ? 'active' : ''}
              onClick={() => void saveBook((draftBook) => ({ ...draftBook, uiState: { ...draftBook.uiState, settingsTab: 'appearance' } }))}
              type="button"
            >
              {TEXT.manager.sections.appearance}
            </button>
            <button
              className={book.uiState.settingsTab === 'behavior' ? 'active' : ''}
              onClick={() => void saveBook((draftBook) => ({ ...draftBook, uiState: { ...draftBook.uiState, settingsTab: 'behavior' } }))}
              type="button"
            >
              {TEXT.manager.sections.behavior}
            </button>
            <button
              className={book.uiState.settingsTab === 'templates' ? 'active' : ''}
              onClick={() => void saveBook((draftBook) => ({ ...draftBook, uiState: { ...draftBook.uiState, settingsTab: 'templates' } }))}
              type="button"
            >
              {TEXT.manager.sections.templates}
            </button>
          </div>
          <button className="secondary-button" onClick={() => void returnFromSettings()} type="button">
            {TEXT.book.buttons.back}
          </button>
        </div>

        {book.uiState.settingsTab === 'appearance' ? (
          <div className="field-grid">
            <FieldRow label={TEXT.book.fields.opacity} value={`${Math.round(book.appearance.opacity * 100)}%`}>
              <input
                max="1"
                min="0.4"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    appearance: { ...draftBook.appearance, opacity: Number(event.target.value) }
                  }))
                }
                step="0.01"
                type="range"
                value={book.appearance.opacity}
              />
            </FieldRow>

            <FieldRow label={TEXT.book.fields.alwaysOnTop}>
              <label className="toggle-field">
                <input
                  checked={book.appearance.alwaysOnTop}
                  onChange={(event) =>
                    void saveBook((draftBook) => ({
                      ...draftBook,
                      appearance: { ...draftBook.appearance, alwaysOnTop: event.target.checked }
                    }))
                  }
                  type="checkbox"
                />
                <span>{book.appearance.alwaysOnTop ? TEXT.options.alwaysOnTop.on : TEXT.options.alwaysOnTop.off}</span>
              </label>
            </FieldRow>

            <FieldRow label={TEXT.book.fields.tintHue} value={`${book.appearance.tintHue}`}>
              <input
                max="240"
                min="180"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    appearance: { ...draftBook.appearance, tintHue: Number(event.target.value) }
                  }))
                }
                step="1"
                type="range"
                value={book.appearance.tintHue}
              />
            </FieldRow>

            <FieldRow label={TEXT.book.fields.tintStrength} value={`${Math.round(book.appearance.tintStrength * 100)}%`}>
              <input
                max="1"
                min="0"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    appearance: { ...draftBook.appearance, tintStrength: Number(event.target.value) }
                  }))
                }
                step="0.01"
                type="range"
                value={book.appearance.tintStrength}
              />
            </FieldRow>

            <FieldRow label={TEXT.book.fields.density}>
              <select
                className="text-input"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    appearance: {
                      ...draftBook.appearance,
                      density: event.target.value as TodoBook['appearance']['density']
                    }
                  }))
                }
                value={book.appearance.density}
              >
                <option value="compact">{TEXT.options.density.compact}</option>
                <option value="airy">{TEXT.options.density.airy}</option>
              </select>
            </FieldRow>

            <FieldRow label={TEXT.book.fields.taskFontScale} value={`${Math.round(taskFontScale * 100)}%`}>
              <input
                max="1.4"
                min="0.85"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    appearance: { ...draftBook.appearance, taskFontScale: Number(event.target.value) }
                  }))
                }
                step="0.05"
                type="range"
                value={taskFontScale}
              />
            </FieldRow>
          </div>
        ) : book.uiState.settingsTab === 'behavior' ? (
          <div className="field-grid">
            <FieldRow label={TEXT.book.fields.expandedGap} value={`${book.behavior.expandedGap}px`}>
              <input
                max="48"
                min="8"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    behavior: { ...draftBook.behavior, expandedGap: Number(event.target.value) }
                  }))
                }
                step="1"
                type="range"
                value={book.behavior.expandedGap}
              />
            </FieldRow>

            <FieldRow label={TEXT.book.fields.edgePeekThickness} value={`${book.behavior.edgePeekThickness}px`}>
              <input
                max="28"
                min="6"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    behavior: { ...draftBook.behavior, edgePeekThickness: Number(event.target.value) }
                  }))
                }
                step="1"
                type="range"
                value={book.behavior.edgePeekThickness}
              />
            </FieldRow>

            <FieldRow label={TEXT.book.fields.edgeTriggerDistance} value={`${edgeTriggerDistance}px`}>
              <input
                max="64"
                min="1"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    behavior: { ...draftBook.behavior, edgeTriggerDistance: Number(event.target.value) }
                  }))
                }
                step="1"
                type="range"
                value={edgeTriggerDistance}
              />
            </FieldRow>

            <DeveloperRightHandleOffsetField
              book={book}
              value={rightHandleOffsetPx}
              onChange={(nextValue) =>
                void saveBook((draftBook) => ({
                  ...draftBook,
                  behavior: { ...draftBook.behavior, rightHandleOffsetPx: ensureRightHandleOffsetPx(nextValue) }
                }))
              }
            />

            <FieldRow label={TEXT.book.fields.handleLength} value={`${book.behavior.handleLength}px`}>
              <input
                max="220"
                min="48"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    behavior: { ...draftBook.behavior, handleLength: Number(event.target.value) }
                  }))
                }
                step="1"
                type="range"
                value={book.behavior.handleLength}
              />
            </FieldRow>

            <FieldRow label={TEXT.book.fields.autoHideDelayMs} value={`${book.behavior.autoHideDelayMs}ms`}>
              <input
                max="1400"
                min="160"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    behavior: { ...draftBook.behavior, autoHideDelayMs: Number(event.target.value) }
                  }))
                }
                step="20"
                type="range"
                value={book.behavior.autoHideDelayMs}
              />
            </FieldRow>

            <FieldRow label={TEXT.book.fields.taskClickAction}>
              <select
                className="text-input"
                onChange={(event) =>
                  void saveBook((draftBook) => ({
                    ...draftBook,
                    behavior: {
                      ...draftBook.behavior,
                      taskClickAction: event.target.value as TodoBook['behavior']['taskClickAction']
                    }
                  }))
                }
                value={normalizeTaskClickAction(book.behavior.taskClickAction)}
              >
                <option value="open-detail">{TEXT.options.taskClickAction['open-detail']}</option>
                <option value="copy-field">{TEXT.options.taskClickAction['copy-field']}</option>
                <option value="none">{TEXT.options.taskClickAction.none}</option>
              </select>
            </FieldRow>
          </div>
        ) : (
          <TemplateLists
            includeStructure={includeStructure}
            onApplyBook={(sourceBook) => void applyFromBook(sourceBook)}
            onApplyTemplate={(template) => void applyTemplate(template)}
            onIncludeStructureChange={setIncludeStructure}
            onSaveTemplate={() => void saveTemplate()}
            onTemplateNameChange={setTemplateName}
            selectedBook={book}
            snapshot={snapshot}
            templateName={templateName}
          />
        )}
      </div>
    );
  }

  function renderEditorSheet() {
    if (!draft) {
      return null;
    }

    return (
      <div className="sheet editor-sheet no-drag">
        <FieldRow label={TEXT.book.fields.title}>
          <input
            className="text-input editor-title-input"
            onChange={(event) => setDraft((current) => (current ? { ...current, title: event.target.value } : current))}
            value={draft.title}
          />
        </FieldRow>

        <div className="editor-command-bar">
          <button className="primary-button save-button" onClick={() => void saveDraft('back')} type="button">
            <span className="save-glyph" aria-hidden="true" />
            {TEXT.book.buttons.save}
          </button>
          {!draft.isNew ? (
            <button className="danger-button" onClick={() => void removeTask(draft.taskId)} type="button">
              {TEXT.book.buttons.delete}
            </button>
          ) : null}
          <button className="secondary-button" onClick={() => void backFromEditor()} type="button">
            {TEXT.book.buttons.back}
          </button>
        </div>

        <div className="editor-stack">
          <FieldRow label={TEXT.book.fields.deadline}>
            <input
              className="text-input"
              onChange={(event) => setDraft((current) => (current ? { ...current, deadline: event.target.value } : current))}
              type="date"
              value={draft.deadline}
            />
          </FieldRow>

          <FieldRow label={TEXT.book.fields.body}>
            <textarea
              className="text-area editor-body-input"
              onChange={(event) => setDraft((current) => (current ? { ...current, body: event.target.value } : current))}
              rows={7}
              value={draft.body}
            />
          </FieldRow>

          <FieldRow label={TEXT.book.fields.notes}>
            <textarea
              className="text-area editor-notes-input"
              onChange={(event) => setDraft((current) => (current ? { ...current, notes: event.target.value } : current))}
              rows={5}
              value={draft.notes}
            />
          </FieldRow>

          <FieldRow label={TEXT.book.fields.group}>
            <select
              className="text-input"
              onChange={(event) => setDraft((current) => (current ? { ...current, groupId: event.target.value } : current))}
              value={draft.groupId}
            >
              {orderedGroups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.title}
                </option>
              ))}
            </select>
          </FieldRow>

          <FieldRow label={TEXT.book.fields.displayMode}>
            <select
              className="text-input"
              onChange={(event) =>
                setDraft((current) =>
                  current
                    ? {
                        ...current,
                        displayMode: event.target.value as TaskItem['displayMode']
                      }
                    : current
                )
              }
              value={draft.displayMode}
            >
              <option value="title-only">{TEXT.options.displayMode['title-only']}</option>
              <option value="title-summary">{TEXT.options.displayMode['title-summary']}</option>
              <option value="title-full">{TEXT.options.displayMode['title-full']}</option>
            </select>
          </FieldRow>
        </div>
      </div>
    );
  }

  function renderListSheet() {
    return (
      <>
        <div className="book-toolbar no-drag">
          <SectionTitle title={TEXT.book.listTitle} meta={getTaskCountLabel(book.tasks.length)} />
          <div className="inline-actions">
            <button className="primary-button" onClick={() => void createTask()} type="button">
              {TEXT.book.buttons.newTask}
            </button>
            <button className="secondary-button" onClick={() => void createGroup()} type="button">
              {TEXT.book.buttons.newGroup}
            </button>
          </div>
        </div>

        <div className="group-list no-drag">
          {orderedGroups.map((group) => {
            const tasks = getRenderTasks(group.id);
            const renderItems = getTaskRenderItems(group.id, tasks);
            const taskById = new Map(tasks.map((task) => [task.id, task]));
            const isRenaming = renamingGroupId === group.id;
            const isGroupDropBefore =
              dropSettling?.kind !== 'group' && groupDropTarget?.groupId === group.id && groupDropTarget.position === 'before';
            const isGroupDropAfter =
              dropSettling?.kind !== 'group' && groupDropTarget?.groupId === group.id && groupDropTarget.position === 'after';
            const isCompletedGroup = group.id === systemGroupIds.completedId;
            const groupOffset = getGroupBlockOffset(group.id);

            return (
              <section
                key={group.id}
                className={`group-block ${isGroupDropBefore ? 'drop-before' : ''} ${isGroupDropAfter ? 'drop-after' : ''} ${
                  dropSettling?.kind !== 'group' && dragState?.kind === 'group' && dragState.groupId === group.id ? 'drag-source' : ''
                }`}
                data-group-drop-id={group.id}
                style={{
                  transform: groupOffset ? `translate3d(0, ${groupOffset}px, 0)` : undefined
                }}
              >
                <div className="group-head">
                  <div className="group-head-main">
                    {!isCompletedGroup ? (
                      <button
                        aria-label={TEXT.book.taskActions.drag}
                        className="drag-handle group-drag-handle"
                        onClick={(event) => event.stopPropagation()}
                        onPointerDown={(event) => startGroupDrag(event, group.id)}
                        title={TEXT.book.taskActions.drag}
                        type="button"
                      >
                        <DragGripIcon />
                      </button>
                    ) : (
                      <span className="group-drag-spacer" />
                    )}

                    {isRenaming ? (
                      <input
                        autoFocus
                        className="text-input group-title-input"
                        onBlur={() => void commitRenameGroup()}
                        onChange={(event) => setGroupTitleDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            void commitRenameGroup();
                          }
                          if (event.key === 'Escape') {
                            setRenamingGroupId(null);
                            setGroupTitleDraft('');
                          }
                        }}
                        value={groupTitleDraft}
                      />
                    ) : (
                      <>
                        <button className="title-edit-trigger group-title-edit no-drag" onClick={() => startRenameGroup(group)} type="button">
                          <div className="group-title-line">
                            <h2>{group.title}</h2>
                            <span>{getTaskCountLabel(tasks.length)}</span>
                          </div>
                        </button>
                        <div className="group-actions">
                          {!isCompletedGroup ? (
                            <button className="mini-button group-action-button" onClick={() => void createTaskInGroup(group.id)} type="button">
                              {TEXT.book.buttons.newTaskInGroup}
                            </button>
                          ) : null}
                          <button
                            className="mini-button group-action-button group-action-danger"
                            onClick={() => setDialog({ type: 'delete-group', groupId: group.id, title: group.title })}
                            type="button"
                          >
                            {TEXT.book.buttons.delete}
                          </button>
                          <button className="mini-button group-action-button" onClick={() => void orderGroupByDeadline(group.id)} type="button">
                            {TEXT.book.buttons.sortByDeadline}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="group-divider" />

                <div className="task-stack" data-task-drop-group-id={group.id}>
                  {renderItems.length === 0 ? (
                    <div className="empty-row">{TEXT.book.emptyTasks}</div>
                  ) : (
                    renderItems.map((item) => {
                      if (item.kind === 'drop-slot') {
                        return (
                          <article
                            key={`drop-slot-${group.id}-${item.taskId}`}
                            aria-hidden="true"
                            className="task-row task-drop-slot"
                            style={{ height: `${item.height}px` }}
                          >
                            <div className="task-drop-slot-fill" />
                          </article>
                        );
                      }

                      const task = taskById.get(item.taskId);
                      if (!task) {
                        return null;
                      }
                      const bodyText = getTaskBodyText(task);
                      const meta = getTaskMeta(task);
                      const taskOffset = getTaskRowOffset(group.id, task.id);

                      return (
                        <article
                          key={task.id}
                          className="task-row"
                          data-display-mode={task.displayMode}
                          data-task-drop-group-id={group.id}
                          data-task-drop-task-id={task.id}
                          onClick={(event) => void handleTaskClick(task, event)}
                          style={{
                            transform: taskOffset ? `translate3d(0, ${taskOffset}px, 0)` : undefined
                          }}
                        >
                          <button
                            className={`task-status ${task.completed ? 'done' : ''}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              void toggleComplete(task.id);
                            }}
                            title={TEXT.book.taskActions.complete}
                            type="button"
                          />

                          <div className="task-main">
                            <div className="task-title-line">
                              <strong className="task-title" data-task-copy-field="title">
                                {task.title || TEXT.misc.unnamedTask}
                              </strong>
                              {task.deadline ? (
                                <span className="task-deadline" data-task-copy-field="deadline" title={task.deadline}>
                                  {task.deadline}
                                </span>
                              ) : null}
                            </div>
                            {bodyText ? (
                              <p
                                className={`task-body ${task.displayMode === 'title-full' ? 'full' : 'summary'}`}
                                data-task-copy-field="body"
                              >
                                {bodyText}
                              </p>
                            ) : null}
                            {meta.length > 0 ? (
                              <div className="task-meta">
                                {meta.map((item) => (
                                  <span
                                    key={item.key}
                                    className="task-meta-item"
                                    data-task-copy-field={item.key === 'notes' ? 'notes' : undefined}
                                  >
                                    <span className="task-meta-label">{item.label}</span>
                                    <span className="task-meta-value">{item.value}</span>
                                  </span>
                                ))}
                              </div>
                            ) : null}
                          </div>

                          <div className="task-actions">
                            <button
                              className="mini-button task-action-optional"
                              onClick={(event) => {
                                event.stopPropagation();
                                void copyTaskWithToast(task);
                              }}
                              type="button"
                            >
                              {TEXT.book.taskActions.copy}
                            </button>
                            <button
                              className="mini-button task-action-optional"
                              onClick={(event) => {
                                event.stopPropagation();
                                void openTask(task.id);
                              }}
                              type="button"
                            >
                              {TEXT.book.taskActions.edit}
                            </button>
                            <button
                              aria-label={TEXT.book.taskActions.drag}
                              className="drag-handle task-drag-handle"
                              onClick={(event) => event.stopPropagation()}
                              onPointerDown={(event) => startTaskDrag(event, task.id)}
                              title={TEXT.book.taskActions.drag}
                              type="button"
                            >
                              <DragGripIcon />
                            </button>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </>
    );
  }

  return (
    <div className={`book-window ${book.appearance.density === 'compact' ? 'is-compact' : ''}`}>
      <div
        className="book-frame surface"
        style={{
          ['--book-tint' as string]: headerTint,
          ['--book-opacity' as string]: String(book.appearance.opacity),
          ['--task-font-scale' as string]: String(taskFontScale)
        }}
      >
        <header className="book-header window-drag">
          <div className="title-stack">
            <p className="brand-mark">{bridgeMode === 'mock' ? `${TEXT.brand} / ${TEXT.misc.mock}` : TEXT.brand}</p>
            {isRenamingHeader ? (
              <input
                autoFocus
                className="text-input book-title-input no-drag"
                onBlur={() => void commitHeaderRename()}
                onChange={(event) => setBookTitleDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    void commitHeaderRename();
                  }
                  if (event.key === 'Escape') {
                    cancelHeaderRename();
                  }
                }}
                placeholder={TEXT.misc.unnamedBook}
                value={bookTitleDraft}
              />
            ) : (
              <button className="title-edit-trigger book-title-trigger no-drag" onClick={() => setIsRenamingHeader(true)} type="button">
                <h1>{book.name || TEXT.misc.unnamedBook}</h1>
              </button>
            )}
          </div>

          <div className="header-actions no-drag">
            {book.uiState.page === 'settings' ? (
              <button className="secondary-button" onClick={() => void returnFromSettings()} type="button">
                {TEXT.book.buttons.back}
              </button>
            ) : (
              <>
                <button className="secondary-button" onClick={() => void bridge.showManager()} type="button">
                  {TEXT.book.buttons.manager}
                </button>
                <button
                  className="secondary-button"
                  onClick={() =>
                    void saveBook((draftBook) => ({
                      ...draftBook,
                      uiState: {
                        ...draftBook.uiState,
                        page: draftBook.uiState.page === 'settings' ? 'list' : 'settings'
                      }
                    }))
                  }
                  type="button"
                >
                  {TEXT.book.buttons.settings}
                </button>
                <button className="secondary-button" onClick={() => void bridge.hideBook(book.id)} type="button">
                  {TEXT.book.buttons.close}
                </button>
              </>
            )}
          </div>
        </header>

        <section className="book-content no-drag">
          {book.uiState.page === 'settings' ? renderSettingsSheet() : book.uiState.page === 'edit' && draft ? renderEditorSheet() : renderListSheet()}
        </section>

        {copyToastToken ? (
          <div key={copyToastToken} className="copy-toast-layer no-drag">
            <div className="copy-toast surface">{TEXT.book.copyFeedback.success}</div>
          </div>
        ) : null}

        {dialog?.type === 'unsaved' ? (
          <ConfirmDialog
            actions={[
              {
                label: TEXT.book.unsavedDialog.saveAndBack,
                tone: 'primary',
                onClick: () => void saveDraft('back')
              },
              {
                label: TEXT.book.unsavedDialog.discard,
                tone: 'secondary',
                onClick: () => void discardDraftAndBack()
              },
              {
                label: TEXT.book.unsavedDialog.cancel,
                tone: 'secondary',
                onClick: () => setDialog(null)
              }
            ]}
            body={TEXT.book.unsavedDialog.body}
            title={TEXT.book.unsavedDialog.title}
          />
        ) : null}

        {dialog?.type === 'delete-group' ? (
          <ConfirmDialog
            actions={[
              {
                label: TEXT.book.buttons.deleteGroup,
                tone: 'danger',
                onClick: () => void deleteGroup(dialog.groupId)
              },
              {
                label: TEXT.book.buttons.cancel,
                tone: 'secondary',
                onClick: () => setDialog(null)
              }
            ]}
            body={`删除“${dialog.title || TEXT.misc.unnamedGroup}”会同时删除该分组下的全部任务。`}
            title="确认删除分组"
          />
        ) : null}

        {renderDragPreview()}
      </div>
    </div>
  );
}

function HandleWindow({
  snapshot,
  context,
  bridge
}: {
  snapshot: AppSnapshot;
  context: LaunchContext;
  bridge: TodoBookBridge;
}) {
  const book = snapshot.books.find((candidate) => candidate.id === context.bookId) ?? null;
  const edge = book?.windowState.dockEdge ?? 'left';
  const axis = edge === 'left' || edge === 'right' ? 'vertical' : 'horizontal';
  const trackThickness = resolveHandleTrackThickness(book?.behavior.edgePeekThickness);

  return (
    <div
      aria-label={`${book?.name ?? TEXT.brand} ${TEXT.misc.handleLabel}`}
      className={`handle-window ${axis} ${edge}`}
      style={{
        ['--handle-track-thickness' as string]: `${trackThickness}px`
      }}
    >
      <div className="handle-hitbox">
        <div
          className="handle-track"
          onPointerEnter={() => {
            if (context.bookId) {
              void bridge.revealBookFromHandle(context.bookId);
            }
          }}
        />
      </div>
    </div>
  );
}

function BridgeMissingScreen() {
  return (
    <div className="boot-screen">
      <div className="surface loading-panel">
        <div className="title-stack">
          <p className="brand-mark">{TEXT.brand}</p>
          <h1>{TEXT.errors.title}</h1>
        </div>
        <p className="lead-copy">{TEXT.errors.body}</p>
        <p className="hint-copy">{TEXT.errors.hint}</p>
        <button className="primary-button" onClick={() => window.location.reload()} type="button">
          {TEXT.errors.action}
        </button>
      </div>
    </div>
  );
}

function App() {
  const { bridge, bridgeMode, context, snapshot } = useAppBridge();

  React.useEffect(() => {
    document.body.dataset.windowKind = context?.kind ?? (bridgeMode === 'missing' ? 'error' : 'loading');
  }, [bridgeMode, context]);

  if (bridgeMode === 'missing') {
    return <BridgeMissingScreen />;
  }

  if (!bridge || !context || !snapshot) {
    return (
      <div className="boot-screen">
        <div className="surface loading-panel">
          <div className="title-stack">
            <p className="brand-mark">{TEXT.brand}</p>
            <h1>{TEXT.loading.title}</h1>
          </div>
          <p className="lead-copy">{TEXT.loading.body}</p>
        </div>
      </div>
    );
  }

  if (context.kind === 'manager') {
    return <ManagerWindow bridge={bridge} bridgeMode={bridgeMode} snapshot={snapshot} />;
  }

  if (context.kind === 'handle') {
    return <HandleWindow bridge={bridge} context={context} snapshot={snapshot} />;
  }

  return <BookWindow bridge={bridge} bridgeMode={bridgeMode} context={context} snapshot={snapshot} />;
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
