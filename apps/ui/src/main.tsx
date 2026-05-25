import React from 'react';
import ReactDOM from 'react-dom/client';
import type { AppSnapshot, BookTemplate, LaunchContext, TaskGroup, TaskItem, TodoBook } from '@todobook/core';
import {
  applyTemplateSnapshot,
  createDefaultBook,
  createDefaultSnapshot,
  createTemplateFromBook,
  getTaskPreview
} from '@todobook/core';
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
  | { kind: 'task'; taskId: string }
  | { kind: 'group'; groupId: string }
  | null;

type TaskDropTarget = {
  groupId: string;
  taskId: string | null;
  position: 'before' | 'after' | 'end';
};

type GroupDropTarget = {
  groupId: string;
  position: 'before' | 'after';
};

type DialogState =
  | { type: 'unsaved' }
  | { type: 'delete-group'; groupId: string; title: string }
  | null;

const TEXT = {
  brand: 'TodoBook',
  manager: {
    title: '清单库',
    railTitle: '管理',
    createPlaceholder: '输入清单名称...',
    emptyBooks: '暂无清单数据',
    sections: {
      operations: '操作控制',
      appearance: '视觉配置',
      behavior: '交互逻辑',
      templates: '任务模板'
    },
    actions: {
      create: '新建',
      importAll: '导入数据',
      exportAll: '导出数据',
      show: '显示',
      hide: '隐藏',
      redock: '吸附',
      export: '导出当前',
      delete: '删除',
      close: '关闭'
    }
  },
  book: {
    listTitle: '待办列表',
    detailTitle: '任务属性',
    settingsTitle: '视图参数',
    emptyTasks: '当前清单无活动任务',
    buttons: {
      manager: '清单库',
      settings: '配置',
      close: '关闭',
      back: '返回',
      newTask: '+ 任务',
      newGroup: '+ 分组',
      save: '保存',
      saveAndBack: '保存并返回',
      discard: '不保存',
      cancel: '取消',
      delete: '删除',
      renameGroup: '重命名',
      deleteGroup: '删除分组',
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
      expandedGap: '展开间距',
      edgePeekThickness: '边缘触发宽度',
      handleLength: '句柄长度',
      autoHideDelayMs: '自动隐藏延时',
      taskClickAction: '点击响应'
    },
    taskActions: {
      copy: '复制',
      edit: '编辑',
      drag: '排序',
      complete: '归档'
    },
    taskMetaLabels: {
      deadline: '期',
      notes: '注',
      completedGroup: '已完成',
      inbox: '收件箱'
    },
    unsavedDialog: {
      title: '存在未保存改动',
      body: '当前任务还有未保存内容，返回前请选择处理方式。',
      saveAndBack: '保存并返回',
      discard: '不保存',
      cancel: '取消'
    }
  },
  options: {
    taskClickAction: {
      'open-detail': '进入详情',
      'copy-title': '复制标题',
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

function emitMockSnapshot() {
  const snapshot = structuredClone(mockSnapshot);
  for (const listener of mockListeners) {
    listener(snapshot);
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

function reindexGroups(groups: TaskGroup[], completedId: string | null): TaskGroup[] {
  return sortGroups(groups, completedId).map((group, index) => ({ ...group, sortOrder: index }));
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

function getTaskCountLabel(count: number): string {
  return `${count} ${TEXT.misc.taskCountUnit}`;
}

function getTaskSummary(task: TaskItem): string {
  const body =
    task.displayMode === 'title-full' ? task.body.trim() : task.displayMode === 'title-summary' ? getTaskPreview(task).trim() : '';
  const notes = task.notes.trim();
  return [body, notes].filter(Boolean).join(' / ');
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
  const nextGroups = reindexGroups([inbox, ...book.groups], systemGroupIds.completedId);
  return {
    book: {
      ...book,
      groups: nextGroups,
      tasks: buildTasksFromGroups(nextGroups, new Map(book.groups.map((group) => [group.id, sortTasks(book.tasks.filter((task) => task.groupId === group.id))])), systemGroupIds.completedId)
    },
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
  const nextGroups = reindexGroups([...book.groups, completed], completed.id);
  return {
    book: {
      ...book,
      groups: nextGroups,
      tasks: buildTasksFromGroups(nextGroups, new Map(book.groups.map((group) => [group.id, sortTasks(book.tasks.filter((task) => task.groupId === group.id))])), completed.id)
    },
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

  const orderedGroups = sortGroups(book.groups, systemGroupIds.completedId);
  const groupedTasks = new Map(
    orderedGroups.map((group) => [
      group.id,
      sortTasks(book.tasks.filter((candidate) => candidate.groupId === group.id && candidate.id !== taskId))
    ])
  );
  const targetTasks = [...(groupedTasks.get(target.groupId) ?? [])];
  const movingTask = { ...task, groupId: target.groupId, updatedAt: nowIso() };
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
  const reindexedGroups = reindexGroups(nextGroups, systemGroupIds.completedId === moving.id ? moving.id : systemGroupIds.completedId);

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
    const ensured = ensureInboxGroup(book, systemGroupIds);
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
  systemGroupIds: SystemGroupIds
): { book: TodoBook; systemGroupIds: SystemGroupIds; draft: TaskDraft } {
  const ensured = ensureInboxGroup(book, systemGroupIds);

  return {
    systemGroupIds: ensured.systemGroupIds,
    book: ensured.book,
    draft: {
      bookId: ensured.book.id,
      taskId: createId('task'),
      isNew: true,
      initialGroupId: ensured.groupId,
      title: '',
      deadline: '',
      body: '',
      notes: '',
      displayMode: 'title-summary',
      groupId: ensured.groupId
    }
  };
}

function createGroupInBook(book: TodoBook, systemGroupIds: SystemGroupIds): { book: TodoBook; groupId: string } {
  const nextGroup = createGroupRecord(
    `${TEXT.misc.newGroupPrefix} ${book.groups.length + 1}`,
    book.groups.length
  );
  const nextCompletedId = systemGroupIds.completedId === nextGroup.id ? nextGroup.id : systemGroupIds.completedId;
  const nextGroups = reindexGroups([...book.groups, nextGroup], nextCompletedId);

  return {
    groupId: nextGroup.id,
    book: {
      ...book,
      groups: nextGroups,
      tasks: buildTasksFromGroups(
        nextGroups,
        new Map(nextGroups.map((group) => [group.id, sortTasks(book.tasks.filter((task) => task.groupId === group.id))])),
        systemGroupIds.completedId
      )
    }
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
  const summary = getTaskSummary(task);
  const items: Array<{ key: string; label: string; value: string }> = [];
  if (task.deadline) {
    items.push({
      key: 'deadline',
      label: TEXT.book.taskMetaLabels.deadline,
      value: task.deadline
    });
  }
  if (summary) {
    items.push({
      key: 'notes',
      label: TEXT.book.taskMetaLabels.notes,
      value: summary
    });
  }
  return items;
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
        <section className="surface template-column">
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

        <section className="surface template-column">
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

  const selectedBook = snapshot.books.find((book) => book.id === selectedBookId) ?? snapshot.books[0] ?? null;

  React.useEffect(() => {
    if (!selectedBookId && snapshot.books[0]) {
      setSelectedBookId(snapshot.books[0].id);
      return;
    }

    if (selectedBookId && !snapshot.books.some((book) => book.id === selectedBookId)) {
      setSelectedBookId(snapshot.books[0]?.id ?? null);
    }
  }, [selectedBookId, snapshot.books]);

  async function saveSelectedBook(recipe: (draft: TodoBook) => TodoBook) {
    if (!selectedBook) {
      return;
    }

    const draft = structuredClone(selectedBook);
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

  return (
    <div className="manager-shell">
      <aside className="manager-rail surface">
        <div className="manager-rail-header window-drag">
          <div className="title-stack">
            <p className="brand-mark">{TEXT.brand}</p>
            <h1>{TEXT.manager.title}</h1>
          </div>
          <div className="header-badges no-drag">
            {bridgeMode === 'mock' ? <span className="mode-chip">{TEXT.misc.mock}</span> : null}
          </div>
        </div>

        <div className="rail-tools no-drag">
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
          <div className="inline-actions">
            <button className="primary-button" onClick={() => void createBook()} type="button">
              {TEXT.manager.actions.create}
            </button>
            <button className="secondary-button" onClick={() => void bridge.importBundle()} type="button">
              {TEXT.manager.actions.importAll}
            </button>
            <button className="secondary-button" onClick={() => void bridge.exportAll()} type="button">
              {TEXT.manager.actions.exportAll}
            </button>
          </div>
        </div>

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
      </aside>

      <main className="manager-main">
        {selectedBook ? (
          <div className="manager-stack">
            <section className="surface manager-section">
              <div className="manager-section-header window-drag">
                <div className="title-stack">
                  <p className="brand-mark">{TEXT.manager.railTitle}</p>
                  <h2>{selectedBook.name || TEXT.misc.unnamedBook}</h2>
                </div>
                <button className="secondary-button no-drag" onClick={() => void bridge.hideManager?.()} type="button">
                  {TEXT.manager.actions.close}
                </button>
              </div>

              <div className="manager-grid no-drag">
                <section className="manager-card">
                  <SectionTitle title={TEXT.manager.sections.operations} />
                  <div className="field-stack">
                    <div className="inline-actions">
                      <button className="primary-button" onClick={() => void bridge.showBook(selectedBook.id)} type="button">
                        {TEXT.manager.actions.show}
                      </button>
                      <button className="secondary-button" onClick={() => void bridge.hideBook(selectedBook.id)} type="button">
                        {TEXT.manager.actions.hide}
                      </button>
                      <button className="secondary-button" onClick={() => void bridge.redockBook(selectedBook.id)} type="button">
                        {TEXT.manager.actions.redock}
                      </button>
                    </div>
                    <div className="inline-actions">
                      <button className="secondary-button" onClick={() => void bridge.exportBook(selectedBook.id)} type="button">
                        {TEXT.manager.actions.export}
                      </button>
                      <button className="danger-button" onClick={() => void deleteSelectedBook()} type="button">
                        {TEXT.manager.actions.delete}
                      </button>
                    </div>
                  </div>
                </section>

                <section className="manager-card">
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
                  </div>
                </section>

                <section className="manager-card">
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
                        value={selectedBook.behavior.taskClickAction}
                      >
                        <option value="open-detail">{TEXT.options.taskClickAction['open-detail']}</option>
                        <option value="copy-title">{TEXT.options.taskClickAction['copy-title']}</option>
                        <option value="none">{TEXT.options.taskClickAction.none}</option>
                      </select>
                    </FieldRow>
                  </div>
                </section>

                <section className="manager-card manager-card-wide">
                  <SectionTitle title={TEXT.manager.sections.templates} />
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
              </div>
            </section>
          </div>
        ) : (
          <section className="surface empty-state">
            <p className="brand-mark">{TEXT.brand}</p>
            <h2>{TEXT.manager.emptyBooks}</h2>
          </section>
        )}
      </main>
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
  const [dragState, setDragState] = React.useState<DragState>(null);
  const [taskDropTarget, setTaskDropTarget] = React.useState<TaskDropTarget | null>(null);
  const [groupDropTarget, setGroupDropTarget] = React.useState<GroupDropTarget | null>(null);
  const systemGroupIdsRef = React.useRef<SystemGroupIds>({ inboxId: null, completedId: null });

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

  const systemGroupIds = detectSystemGroupIds(book, systemGroupIdsRef.current);
  systemGroupIdsRef.current = systemGroupIds;

  const orderedGroups = sortGroups(book.groups, systemGroupIds.completedId);
  const activeTask = book.tasks.find((task) => task.id === book.uiState.activeTaskId) ?? null;
  const headerTint = `hsla(${book.appearance.tintHue}, 40%, 68%, ${book.appearance.tintStrength})`;
  const isDraftDirty = isTaskDraftDirty(draft, activeTask);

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

  function persistBook(recipe: (draftBook: TodoBook) => TodoBook) {
    const draftBook = structuredClone(book);
    return bridge.saveBook(stampBook(recipe(draftBook)));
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

  async function handleTaskClick(task: TaskItem) {
    if (dragState) {
      return;
    }

    switch (book.behavior.taskClickAction) {
      case 'copy-title':
        await bridge.copyText(task.title);
        return;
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
    const movesToCompleted = draft.groupId === nextSystem.completedId;
    const leavesCompleted = activeTask.completed && draft.groupId !== nextSystem.completedId;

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
              completed: movesToCompleted ? true : leavesCompleted ? false : task.completed,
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

    if (movesToCompleted && nextSystem.completedId) {
      nextBook = moveTaskInBook(
        nextBook,
        activeTask.id,
        { groupId: nextSystem.completedId, taskId: null, position: 'end' },
        nextSystem
      );
    }

    if (leavesCompleted && draft.groupId) {
      nextBook = moveTaskInBook(nextBook, activeTask.id, { groupId: draft.groupId, taskId: null, position: 'end' }, nextSystem);
    }

    systemGroupIdsRef.current = nextSystem;
    await bridge.saveBook(stampBook(nextBook));
    setDraft((current) =>
      current && activeTask ? buildTaskDraft(book.id, { ...activeTask, ...current, deadline: current.deadline || null }) : current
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

  function startTaskDrag(event: React.DragEvent<HTMLButtonElement>, taskId: string) {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', taskId);
    setDragState({ kind: 'task', taskId });
    setTaskDropTarget(null);
  }

  function startGroupDrag(event: React.DragEvent<HTMLButtonElement>, groupId: string) {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', groupId);
    setDragState({ kind: 'group', groupId });
    setGroupDropTarget(null);
  }

  function handleTaskRowDragOver(event: React.DragEvent<HTMLElement>, groupId: string, taskId: string) {
    if (dragState?.kind !== 'task') {
      return;
    }

    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    setTaskDropTarget({ groupId, taskId, position });
  }

  function handleGroupTaskDragOver(event: React.DragEvent<HTMLElement>, groupId: string) {
    if (dragState?.kind !== 'task') {
      return;
    }

    event.preventDefault();
    setTaskDropTarget({ groupId, taskId: null, position: 'end' });
  }

  async function dropTask() {
    if (dragState?.kind !== 'task' || !taskDropTarget) {
      return;
    }

    const nextBook = moveTaskInBook(book, dragState.taskId, taskDropTarget, systemGroupIdsRef.current);
    setDragState(null);
    setTaskDropTarget(null);
    await bridge.saveBook(stampBook(nextBook));
  }

  function handleGroupDragOver(event: React.DragEvent<HTMLElement>, groupId: string) {
    if (dragState?.kind !== 'group') {
      return;
    }

    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const position = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    setGroupDropTarget({ groupId, position });
  }

  async function dropGroup() {
    if (dragState?.kind !== 'group' || !groupDropTarget) {
      return;
    }

    const nextBook = moveGroupInBook(
      book,
      dragState.groupId,
      groupDropTarget.groupId,
      groupDropTarget.position,
      systemGroupIdsRef.current
    );
    setDragState(null);
    setGroupDropTarget(null);
    await bridge.saveBook(stampBook(nextBook));
  }

  function clearDragState() {
    setDragState(null);
    setTaskDropTarget(null);
    setGroupDropTarget(null);
  }

  function renderSettingsSheet() {
    return (
      <div className="sheet no-drag">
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
          <button className="secondary-button" onClick={() => void navigateTo('list', null)} type="button">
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
                value={book.behavior.taskClickAction}
              >
                <option value="open-detail">{TEXT.options.taskClickAction['open-detail']}</option>
                <option value="copy-title">{TEXT.options.taskClickAction['copy-title']}</option>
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
      <div className="sheet no-drag">
        <div className="editor-header">
          <div className="title-stack">
            <p className="brand-mark">{TEXT.book.detailTitle}</p>
            <h2>{draft.title.trim() || TEXT.misc.unnamedTask}</h2>
          </div>
          <div className="inline-actions">
            <button className="primary-button save-button" onClick={() => void saveDraft('stay')} type="button">
              <span className="save-glyph" aria-hidden="true" />
              {TEXT.book.buttons.save}
            </button>
            <button className="secondary-button" onClick={() => void backFromEditor()} type="button">
              {TEXT.book.buttons.back}
            </button>
          </div>
        </div>

        <div className="editor-grid">
          <FieldRow label={TEXT.book.fields.title}>
            <input
              className="text-input"
              onChange={(event) => setDraft((current) => (current ? { ...current, title: event.target.value } : current))}
              value={draft.title}
            />
          </FieldRow>

          <FieldRow label={TEXT.book.fields.deadline}>
            <input
              className="text-input"
              onChange={(event) => setDraft((current) => (current ? { ...current, deadline: event.target.value } : current))}
              type="date"
              value={draft.deadline}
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

          <FieldRow label={TEXT.book.fields.body}>
            <textarea
              className="text-area"
              onChange={(event) => setDraft((current) => (current ? { ...current, body: event.target.value } : current))}
              rows={7}
              value={draft.body}
            />
          </FieldRow>

          <FieldRow label={TEXT.book.fields.notes}>
            <textarea
              className="text-area"
              onChange={(event) => setDraft((current) => (current ? { ...current, notes: event.target.value } : current))}
              rows={5}
              value={draft.notes}
            />
          </FieldRow>
        </div>

        <div className="editor-footer">
          <button className="danger-button" onClick={() => void removeTask(draft.taskId)} type="button">
            {TEXT.book.buttons.delete}
          </button>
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
            const tasks = sortTasks(book.tasks.filter((task) => task.groupId === group.id));
            const isRenaming = renamingGroupId === group.id;
            const isGroupDropBefore = groupDropTarget?.groupId === group.id && groupDropTarget.position === 'before';
            const isGroupDropAfter = groupDropTarget?.groupId === group.id && groupDropTarget.position === 'after';

            return (
              <section
                key={group.id}
                className={`group-block ${isGroupDropBefore ? 'drop-before' : ''} ${isGroupDropAfter ? 'drop-after' : ''}`}
                onDragOver={(event) => handleGroupDragOver(event, group.id)}
                onDrop={() => void dropGroup()}
              >
                <div className="group-head">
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
                    <div className="group-title-line">
                      <h2>{group.title}</h2>
                      <span>{getTaskCountLabel(tasks.length)}</span>
                    </div>
                  )}

                  <div className="group-actions">
                    <button className="mini-button" onClick={() => startRenameGroup(group)} type="button">
                      {TEXT.book.buttons.renameGroup}
                    </button>
                    <button
                      className="mini-button"
                      onClick={() => setDialog({ type: 'delete-group', groupId: group.id, title: group.title })}
                      type="button"
                    >
                      {TEXT.book.buttons.deleteGroup}
                    </button>
                    <button
                      className="mini-button drag-handle"
                      draggable
                      onDragEnd={clearDragState}
                      onDragStart={(event) => startGroupDrag(event, group.id)}
                      type="button"
                    >
                      {TEXT.book.buttons.drag}
                    </button>
                  </div>
                </div>

                <div
                  className={`task-stack ${taskDropTarget?.groupId === group.id && taskDropTarget.taskId === null ? 'drop-end' : ''}`}
                  onDragOver={(event) => handleGroupTaskDragOver(event, group.id)}
                  onDrop={() => void dropTask()}
                >
                  {tasks.length === 0 ? (
                    <div className="empty-row">{TEXT.book.emptyTasks}</div>
                  ) : (
                    tasks.map((task) => {
                      const meta = getTaskMeta(task);
                      const isDropBefore =
                        taskDropTarget?.groupId === group.id &&
                        taskDropTarget.taskId === task.id &&
                        taskDropTarget.position === 'before';
                      const isDropAfter =
                        taskDropTarget?.groupId === group.id &&
                        taskDropTarget.taskId === task.id &&
                        taskDropTarget.position === 'after';

                      return (
                        <article
                          key={task.id}
                          className={`task-row ${isDropBefore ? 'drop-before' : ''} ${isDropAfter ? 'drop-after' : ''}`}
                          onClick={() => void handleTaskClick(task)}
                          onDragOver={(event) => handleTaskRowDragOver(event, group.id, task.id)}
                          onDrop={() => void dropTask()}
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
                            <div className="task-topline">
                              <strong className="task-title">{task.title || TEXT.misc.unnamedTask}</strong>
                            </div>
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

                          <div className="task-actions">
                            <button
                              className="mini-button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void bridge.copyTask(task);
                              }}
                              type="button"
                            >
                              {TEXT.book.taskActions.copy}
                            </button>
                            <button
                              className="mini-button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void openTask(task.id);
                              }}
                              type="button"
                            >
                              {TEXT.book.taskActions.edit}
                            </button>
                            <button
                              className="mini-button drag-handle"
                              draggable
                              onClick={(event) => event.stopPropagation()}
                              onDragEnd={clearDragState}
                              onDragStart={(event) => startTaskDrag(event, task.id)}
                              type="button"
                            >
                              {TEXT.book.taskActions.drag}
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
      <div className="book-frame surface">
        <header className="book-header window-drag" style={{ ['--book-tint' as string]: headerTint }}>
          <div className="title-stack">
            <p className="brand-mark">{bridgeMode === 'mock' ? `${TEXT.brand} / ${TEXT.misc.mock}` : TEXT.brand}</p>
            <h1>{book.name || TEXT.misc.unnamedBook}</h1>
          </div>

          <div className="header-actions no-drag">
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
          </div>
        </header>

        <section className="book-content no-drag">
          {book.uiState.page === 'settings' ? renderSettingsSheet() : book.uiState.page === 'edit' && draft ? renderEditorSheet() : renderListSheet()}
        </section>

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

  return (
    <div
      aria-label={`${book?.name ?? TEXT.brand} ${TEXT.misc.handleLabel}`}
      className={`handle-window ${axis}`}
      onPointerEnter={() => {
        if (context.bookId) {
          void bridge.revealBookFromHandle(context.bookId);
        }
      }}
    >
      <div className="handle-hitbox">
        <div className="handle-track" />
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
