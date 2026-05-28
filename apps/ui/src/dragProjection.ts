export type TaskDropTarget = {
  groupId: string;
  taskId: string | null;
  position: 'before' | 'after' | 'end';
};

export type GroupDropTarget = {
  groupId: string;
  position: 'before' | 'after';
};

export type TaskDragLayout = {
  groups: Array<{ groupId: string; top: number; bottom: number }>;
  rows: Array<{ taskId: string; groupId: string; top: number; height: number }>;
};

export type GroupDragLayout = {
  groups: Array<{ groupId: string; top: number; height: number }>;
};

export type TaskDragProjection = {
  taskIdsByGroup: Record<string, string[]>;
  previewTopByTaskId: Record<string, number>;
  renderTopByTaskId: Record<string, number>;
  sourceGapIndexByGroup: Record<string, number | null>;
  dropSlotIndexByGroup: Record<string, number | null>;
};

export type GroupDragProjection = {
  groupIds: string[];
  previewTopByGroupId: Record<string, number>;
};

export type TaskRenderItem =
  | { kind: 'task'; taskId: string }
  | { kind: 'drop-slot'; taskId: string; height: number };

function getTaskInsertIndex(taskIds: string[], target: TaskDropTarget): number {
  if (target.taskId === null || target.position === 'end') {
    return taskIds.length;
  }

  const targetIndex = taskIds.indexOf(target.taskId);
  if (targetIndex === -1) {
    return taskIds.length;
  }

  return target.position === 'before' ? targetIndex : targetIndex + 1;
}

function getGroupItemGap(rows: Array<{ top: number; height: number }>): number {
  if (rows.length < 2) {
    return 0;
  }

  const gaps = rows
    .slice(0, -1)
    .map((row, index) => rows[index + 1]!.top - (row.top + row.height))
    .filter((gap) => gap >= 0);

  if (gaps.length === 0) {
    return 0;
  }

  const sorted = [...gaps].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function recordSequenceTopMap(
  sequence: Array<{ taskId: string | null; height: number }>,
  startTop: number,
  gap: number,
  target: Record<string, number>
): void {
  let cursorTop = startTop;

  sequence.forEach((item, index) => {
    if (item.taskId) {
      target[item.taskId] = cursorTop;
    }
    cursorTop += item.height;
    if (index < sequence.length - 1) {
      cursorTop += gap;
    }
  });
}

export function projectTaskDrag(
  layout: TaskDragLayout,
  options: {
    draggedTaskId: string;
    sourceGroupId: string;
    draggedHeight: number;
    target: TaskDropTarget;
  }
): TaskDragProjection {
  const rowsByGroup = new Map<string, Array<{ taskId: string; top: number; height: number }>>();
  for (const row of layout.rows) {
    const bucket = rowsByGroup.get(row.groupId) ?? [];
    bucket.push({ taskId: row.taskId, top: row.top, height: row.height });
    rowsByGroup.set(row.groupId, bucket);
  }

  const taskIdsByGroup: Record<string, string[]> = {};
  const previewTopByTaskId: Record<string, number> = {};
  const renderTopByTaskId: Record<string, number> = {};
  const sourceGapIndexByGroup: Record<string, number | null> = {};
  const dropSlotIndexByGroup: Record<string, number | null> = {};

  for (const group of layout.groups) {
    const rows = [...(rowsByGroup.get(group.groupId) ?? [])].sort((left, right) => left.top - right.top);
    const originalIds = rows.map((row) => row.taskId);
    const remainingIds = originalIds.filter((taskId) => taskId !== options.draggedTaskId);
    const rowGap = getGroupItemGap(rows);
    let previewIds = originalIds;
    let dropSlotIndex: number | null = null;

    if (group.groupId === options.sourceGroupId && group.groupId === options.target.groupId) {
      const insertIndex = getTaskInsertIndex(remainingIds, options.target);
      previewIds = [
        ...remainingIds.slice(0, insertIndex),
        options.draggedTaskId,
        ...remainingIds.slice(insertIndex)
      ];
      dropSlotIndex = insertIndex;
    } else if (group.groupId === options.sourceGroupId) {
      previewIds = remainingIds;
    } else if (group.groupId === options.target.groupId) {
      const insertIndex = getTaskInsertIndex(originalIds, options.target);
      previewIds = [
        ...originalIds.slice(0, insertIndex),
        options.draggedTaskId,
        ...originalIds.slice(insertIndex)
      ];
      dropSlotIndex = insertIndex;
    }

    taskIdsByGroup[group.groupId] = previewIds;
    const sourceIndex = originalIds.indexOf(options.draggedTaskId);
    sourceGapIndexByGroup[group.groupId] =
      group.groupId === options.sourceGroupId
        ? sourceIndex >= 0 ? sourceIndex : null
        : null;
    dropSlotIndexByGroup[group.groupId] = group.groupId === options.target.groupId ? dropSlotIndex : null;
    if (rows.length === 0) {
      continue;
    }

    const rowById = new Map(rows.map((row) => [row.taskId, row]));
    recordSequenceTopMap(
      previewIds.map((taskId) => ({
        taskId,
        height: taskId === options.draggedTaskId ? options.draggedHeight : rowById.get(taskId)?.height ?? options.draggedHeight
      })),
      rows[0].top,
      rowGap,
      previewTopByTaskId
    );

    const renderSequence: Array<{ taskId: string | null; height: number }> = [];
    for (let index = 0; index <= remainingIds.length; index += 1) {
      if (group.groupId === options.sourceGroupId && sourceGapIndexByGroup[group.groupId] === index) {
        renderSequence.push({
          taskId: null,
          height: options.draggedHeight
        });
      }

      if (dropSlotIndexByGroup[group.groupId] === index) {
        renderSequence.push({
          taskId: null,
          height: options.draggedHeight
        });
      }

      if (index < remainingIds.length) {
        const taskId = remainingIds[index]!;
        renderSequence.push({
          taskId,
          height: rowById.get(taskId)?.height ?? options.draggedHeight
        });
      }
    }

    recordSequenceTopMap(renderSequence, rows[0].top, rowGap, renderTopByTaskId);
  }

  return {
    taskIdsByGroup,
    previewTopByTaskId,
    renderTopByTaskId,
    sourceGapIndexByGroup,
    dropSlotIndexByGroup
  };
}

export function buildTaskRenderItems(
  taskIds: string[],
  options: {
    groupId: string;
    draggedTaskId: string;
    draggedHeight: number;
    dropSlotIndexByGroup: Record<string, number | null>;
  }
): TaskRenderItem[] {
  const baseItems = taskIds
    .filter((taskId) => taskId !== options.draggedTaskId)
    .map<TaskRenderItem>((taskId) => ({ kind: 'task', taskId }));
  const dropSlotIndex = options.dropSlotIndexByGroup[options.groupId];
  const renderItems: TaskRenderItem[] = [];

  for (let index = 0; index <= baseItems.length; index += 1) {
    if (dropSlotIndex === index) {
      renderItems.push({
        kind: 'drop-slot',
        taskId: options.draggedTaskId,
        height: options.draggedHeight
      });
    }

    if (index < baseItems.length) {
      renderItems.push(baseItems[index]!);
    }
  }

  return renderItems;
}

function getGroupInsertIndex(groupIds: string[], target: GroupDropTarget): number {
  const targetIndex = groupIds.indexOf(target.groupId);
  if (targetIndex === -1) {
    return groupIds.length;
  }

  return target.position === 'before' ? targetIndex : targetIndex + 1;
}

export function projectGroupDrag(
  layout: GroupDragLayout,
  options: {
    draggedGroupId: string;
    draggedHeight: number;
    target: GroupDropTarget;
  }
): GroupDragProjection {
  const rows = [...layout.groups].sort((left, right) => left.top - right.top);
  const originalIds = rows.map((group) => group.groupId);
  const remainingIds = originalIds.filter((groupId) => groupId !== options.draggedGroupId);
  const insertIndex = getGroupInsertIndex(remainingIds, options.target);
  const groupIds = [
    ...remainingIds.slice(0, insertIndex),
    options.draggedGroupId,
    ...remainingIds.slice(insertIndex)
  ];

  const rowById = new Map(rows.map((row) => [row.groupId, row]));
  const previewTopByGroupId: Record<string, number> = {};
  let cursorTop = rows[0]?.top ?? 0;

  for (const groupId of groupIds) {
    previewTopByGroupId[groupId] = cursorTop;
    const rowHeight = groupId === options.draggedGroupId ? options.draggedHeight : rowById.get(groupId)?.height;
    if (typeof rowHeight === 'number') {
      cursorTop += rowHeight;
    }
  }

  return {
    groupIds,
    previewTopByGroupId
  };
}
