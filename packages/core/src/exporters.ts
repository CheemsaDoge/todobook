import { createDefaultPreferences } from './defaults';
import type { AppSnapshot, ExportBundle, TodoBook } from './types';

export function buildExportBundle(snapshot: AppSnapshot): ExportBundle {
  return {
    version: snapshot.version,
    exportedAt: new Date().toISOString(),
    scope: 'all',
    preferences: snapshot.preferences,
    books: snapshot.books,
    templates: snapshot.templates
  };
}

export function buildBookExportBundle(book: TodoBook, snapshot: AppSnapshot): ExportBundle {
  return {
    version: snapshot.version,
    exportedAt: new Date().toISOString(),
    scope: 'book',
    preferences: null,
    books: [book],
    templates: snapshot.templates.filter((template) => template.id === book.templateSourceId)
  };
}

export function hydrateSnapshotFromBundle(bundle: ExportBundle): AppSnapshot {
  return {
    version: bundle.version,
    preferences: {
      ...createDefaultPreferences(),
      ...(bundle.preferences ?? {})
    },
    books: bundle.books,
    templates: bundle.templates
  };
}
