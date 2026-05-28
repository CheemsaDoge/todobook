import { describe, expect, it } from 'vitest';
import {
  applyTemplateSnapshot,
  buildBookExportBundle,
  buildExportBundle,
  clampOpacity,
  createDefaultBook,
  createDefaultSnapshot,
  DEFAULT_RIGHT_HANDLE_OFFSET_PX,
  detectDockEdge,
  formatTaskForClipboard,
  getClosestDockEdge,
  getCollapsedBounds,
  getHandleInteractionBounds,
  getHandleWindowBounds,
  getExpandedBounds,
  hydrateSnapshotFromBundle,
  migrateSnapshot,
  resolveHandleTrackThickness,
  resolveHandleTriggerDistance,
  resolveHandleVisibleThickness,
  snapshotSettingsFromBook
} from './index';

describe('clipboard formatting', () => {
  it('includes title, body, deadline, and notes when present', () => {
    const book = createDefaultBook();
    const [task] = book.tasks;

    const text = formatTaskForClipboard(task);

    expect(text).toContain('标题：');
    expect(text).toContain('正文：');
    expect(text).toContain('备注：');
  });
});

describe('template snapshots', () => {
  it('preserves settings and group structure without carrying tasks', () => {
    const book = createDefaultBook();
    const snapshot = snapshotSettingsFromBook(book, true);

    const applied = applyTemplateSnapshot(book, snapshot, { preserveTasks: false });

    expect(applied.appearance.opacity).toBe(book.appearance.opacity);
    expect(applied.groups).toHaveLength(book.groups.length);
    expect(applied.tasks).toHaveLength(0);
  });

  it('keeps the shared task font scale in the snapshot appearance', () => {
    const book = createDefaultBook();
    const snapshot = snapshotSettingsFromBook(book, true);

    expect(snapshot.appearance.taskFontScale).toBe(1);
  });
});

describe('export bundle hydration', () => {
  it('round-trips a full snapshot bundle', () => {
    const snapshot = createDefaultSnapshot();

    const bundle = buildExportBundle(snapshot);
    const hydrated = hydrateSnapshotFromBundle(bundle);

    expect(hydrated.books).toHaveLength(snapshot.books.length);
    expect(hydrated.templates).toHaveLength(snapshot.templates.length);
  });

  it('preserves restoreGroupId across export and hydration', () => {
    const snapshot = createDefaultSnapshot();
    snapshot.books[0].tasks[0].restoreGroupId = snapshot.books[0].groups[1]?.id ?? null;

    const bundle = buildExportBundle(snapshot);
    const hydrated = hydrateSnapshotFromBundle(bundle);

    expect(hydrated.books[0].tasks[0].restoreGroupId).toBe(snapshot.books[0].groups[1]?.id ?? null);
  });

  it('exports a single book bundle', () => {
    const snapshot = createDefaultSnapshot();

    const bundle = buildBookExportBundle(snapshot.books[0], snapshot);

    expect(bundle.scope).toBe('book');
    expect(bundle.books).toHaveLength(1);
  });
});

describe('windowing geometry', () => {
  const workArea = { x: 0, y: 0, width: 1920, height: 1080 };

  it('detects nearby edges', () => {
    expect(detectDockEdge({ x: 4, y: 100, width: 420, height: 640 }, workArea)).toBe('left');
    expect(detectDockEdge({ x: 1500, y: 100, width: 420, height: 640 }, workArea)).toBe('right');
  });

  it('prefers side docks over bottom when both side and bottom are in range', () => {
    expect(detectDockEdge({ x: 18, y: 405, width: 420, height: 640 }, workArea, 48)).toBe('left');
    expect(detectDockEdge({ x: 1482, y: 405, width: 420, height: 640 }, workArea, 48)).toBe('right');
  });

  it('prefers side docks over bottom when both edges overflow at the same time', () => {
    expect(detectDockEdge({ x: -6, y: 470, width: 420, height: 640 }, workArea, 48)).toBe('left');
    expect(detectDockEdge({ x: 1508, y: 470, width: 420, height: 640 }, workArea, 48)).toBe('right');
  });

  it('falls back to the closest edge when the window is not within threshold', () => {
    expect(getClosestDockEdge({ x: 150, y: 90, width: 420, height: 640 }, workArea)).toBe('top');
  });

  it('computes expanded and collapsed bounds', () => {
    const expanded = getExpandedBounds(
      { x: 0, y: 100, width: 420, height: 640 },
      workArea,
      'left',
      18
    );
    const collapsed = getCollapsedBounds(expanded, workArea, 'left', {
      gap: 18,
      peekThickness: 16,
      handleLength: 96
    });

    expect(expanded.x).toBe(18);
    expect(collapsed.width).toBe(16);
    expect(collapsed.height).toBe(96);
  });

  it('aligns vertical handles to the expanded top edge for side docks', () => {
    const collapsed = getCollapsedBounds(
      { x: 1490, y: 260, width: 420, height: 640 },
      workArea,
      'right',
      {
        gap: 18,
        peekThickness: 8,
        handleLength: 108
      }
    );

    expect(collapsed.x).toBe(workArea.width - 8);
    expect(collapsed.y).toBe(260);
    expect(collapsed.height).toBe(108);
  });

  it('applies the configurable right-handle offset to the actual visible bounds', () => {
    const collapsed = getCollapsedBounds(
      { x: 1490, y: 260, width: 420, height: 640 },
      workArea,
      'right',
      {
        gap: 18,
        peekThickness: 8,
        handleLength: 108,
        rightOffsetPx: -3
      }
    );

    expect(collapsed.x).toBe(workArea.width - 8 - 3);
    expect(collapsed.y).toBe(260);
  });

  it('keeps the visible right handle window width fixed to the visible strip', () => {
    const visible = getCollapsedBounds(
      { x: 1490, y: 260, width: 420, height: 640 },
      workArea,
      'right',
      {
        gap: 18,
        peekThickness: 8,
        handleLength: 108
      }
    );
    const hitWindow = getHandleWindowBounds(visible, workArea, 'right', 18);

    expect(hitWindow.width).toBe(visible.width);
    expect(hitWindow.x).toBe(visible.x);
    expect(hitWindow.x + hitWindow.width).toBe(workArea.width);
    expect(hitWindow.y).toBe(visible.y);
    expect(hitWindow.height).toBe(visible.height);
  });

  it('keeps rendered handle width near the old thin baseline while separating hit distance', () => {
    expect(resolveHandleTrackThickness(10)).toBe(2);
    expect(resolveHandleVisibleThickness(10)).toBe(4);
    expect(resolveHandleTriggerDistance(1)).toBe(1);
  });

  it('anchors the interaction strip to the actual edge instead of the whole visible window', () => {
    const interaction = getHandleInteractionBounds(
      { x: 1916, y: 260, width: 4, height: 108 },
      'right',
      2,
      1
    );

    expect(interaction).toEqual({
      x: 1917,
      y: 260,
      width: 3,
      height: 108
    });
  });

  it('lets trigger distance extend inward beyond the visible strip width', () => {
    const interaction = getHandleInteractionBounds(
      { x: 1916, y: 260, width: 4, height: 108 },
      'right',
      2,
      10
    );

    expect(interaction).toEqual({
      x: 1908,
      y: 260,
      width: 12,
      height: 108
    });
  });

  it('offsets the bottom handle 17px downward from the work area edge', () => {
    const collapsed = getCollapsedBounds(
      { x: 620, y: 388, width: 420, height: 640 },
      workArea,
      'bottom',
      {
        gap: 18,
        peekThickness: 8,
        handleLength: 108
      }
    );

    expect(collapsed.x).toBe(776);
    expect(collapsed.y).toBe(workArea.height - 8 + 17);
    expect(collapsed.width).toBe(108);
    expect(collapsed.height).toBe(8);
  });

  it('clamps opacity into supported range', () => {
    expect(clampOpacity(0.1)).toBe(0.4);
    expect(clampOpacity(0.8)).toBe(0.8);
    expect(clampOpacity(1.4)).toBe(1);
  });
});

describe('default book behavior', () => {
  it('starts in open-detail click mode with a shared task font scale and trigger distance', () => {
    const book = createDefaultBook();

    expect(book.behavior.taskClickAction).toBe('open-detail');
    expect(book.behavior.edgeTriggerDistance).toBe(18);
    expect(book.behavior.rightHandleOffsetPx).toBe(DEFAULT_RIGHT_HANDLE_OFFSET_PX);
    expect(book.appearance.taskFontScale).toBe(1);
    expect(book.tasks[0]?.restoreGroupId ?? null).toBe(null);
  });
});

describe('snapshot migrations', () => {
  it('fills missing launch-at-login preferences from defaults', () => {
    const snapshot = createDefaultSnapshot();
    const legacySnapshot = {
      ...snapshot,
      preferences: {
        themeMode: snapshot.preferences.themeMode,
        managerBounds: snapshot.preferences.managerBounds
      }
    };

    const migrated = migrateSnapshot(legacySnapshot as typeof snapshot);

    expect(migrated.preferences.launchAtLogin).toBe(false);
    expect(migrated.preferences.autoCheckUpdates).toBe(true);
    expect(migrated.preferences.autoInstallUpdates).toBe(false);
    expect(migrated.preferences.updateManifestUrl).toBe('');
  });

  it('normalizes legacy right handle offsets to the current default', () => {
    const snapshot = createDefaultSnapshot();
    snapshot.version = 1;
    snapshot.books[0].behavior.rightHandleOffsetPx = 0;
    snapshot.templates[0].snapshot.behavior.rightHandleOffsetPx = 7;

    const migrated = migrateSnapshot(snapshot);

    expect(migrated.version).toBe(2);
    expect(migrated.books.every((book) => book.behavior.rightHandleOffsetPx === DEFAULT_RIGHT_HANDLE_OFFSET_PX)).toBe(true);
    expect(
      migrated.templates.every(
        (template) => template.snapshot.behavior.rightHandleOffsetPx === DEFAULT_RIGHT_HANDLE_OFFSET_PX
      )
    ).toBe(true);
  });

  it('preserves explicit right handle offsets in current snapshots', () => {
    const snapshot = createDefaultSnapshot();
    snapshot.version = 2;
    snapshot.books[0].behavior.rightHandleOffsetPx = -12;
    snapshot.templates[0].snapshot.behavior.rightHandleOffsetPx = -18;

    const migrated = migrateSnapshot(snapshot);

    expect(migrated.books[0].behavior.rightHandleOffsetPx).toBe(-12);
    expect(migrated.templates[0].snapshot.behavior.rightHandleOffsetPx).toBe(-18);
  });
});
