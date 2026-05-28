import { nowIso } from './defaults';
import type { BookTemplate, SettingsSnapshot, TaskGroup, TodoBook } from './types';

export function snapshotSettingsFromBook(book: TodoBook, includeStructure: boolean): SettingsSnapshot {
  return {
    appearance: { ...book.appearance },
    behavior: { ...book.behavior },
    includeStructure,
    groups: includeStructure
      ? book.groups
          .map((group) => ({
            id: group.id,
            title: group.title,
            sortOrder: group.sortOrder
          }))
          .sort((left, right) => left.sortOrder - right.sortOrder)
      : []
  };
}

export function createTemplateFromBook(book: TodoBook, name: string, includeStructure: boolean): BookTemplate {
  const timestamp = nowIso();

  return {
    id: `template-${book.id}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    snapshot: snapshotSettingsFromBook(book, includeStructure),
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

export function applyTemplateSnapshot(
  book: TodoBook,
  snapshot: SettingsSnapshot,
  options: { preserveTasks: boolean }
): TodoBook {
  const timestamp = nowIso();
  const nextGroups: TaskGroup[] =
    snapshot.includeStructure && !options.preserveTasks
      ? snapshot.groups.map((group) => ({
          id: `group-${Math.random().toString(36).slice(2, 8)}`,
          title: group.title,
          collapsed: false,
          sortOrder: group.sortOrder
        }))
      : book.groups;

  return {
    ...book,
    appearance: { ...snapshot.appearance },
    behavior: { ...snapshot.behavior },
    groups: nextGroups,
    tasks: options.preserveTasks ? book.tasks : [],
    updatedAt: timestamp
  };
}
