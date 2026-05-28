import type { DockEdge, Rect } from './types';

export interface DockingConfig {
  gap: number;
  peekThickness: number;
  handleLength: number;
  edgePadding?: number;
  rightOffsetPx?: number;
}

const DEFAULT_EDGE_PADDING = 8;
const MIN_HANDLE_LENGTH = 36;
const BOTTOM_HANDLE_OFFSET = 17;
const DEFAULT_HANDLE_TRACK_THICKNESS_INPUT = 10;
const MIN_HANDLE_TRACK_THICKNESS = 1;
const MAX_HANDLE_TRACK_THICKNESS = 6;
const HANDLE_VISIBLE_WINDOW_PADDING = 2;
const MIN_HANDLE_VISIBLE_THICKNESS = 4;
const MAX_HANDLE_VISIBLE_THICKNESS = 8;
const DEFAULT_HANDLE_TRIGGER_DISTANCE = 18;
const MAX_HANDLE_TRIGGER_DISTANCE = 64;

interface DockCandidate {
  edge: Exclude<DockEdge, null>;
  gap: number;
  distance: number;
  overflow: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function resolveHandleTrackThickness(peekThickness: number | undefined): number {
  const raw =
    typeof peekThickness === 'number' && Number.isFinite(peekThickness)
      ? peekThickness
      : DEFAULT_HANDLE_TRACK_THICKNESS_INPUT;
  return clamp(Math.round(raw / 5), MIN_HANDLE_TRACK_THICKNESS, MAX_HANDLE_TRACK_THICKNESS);
}

export function resolveHandleVisibleThickness(peekThickness: number | undefined): number {
  return clamp(
    resolveHandleTrackThickness(peekThickness) + HANDLE_VISIBLE_WINDOW_PADDING,
    MIN_HANDLE_VISIBLE_THICKNESS,
    MAX_HANDLE_VISIBLE_THICKNESS
  );
}

export function resolveHandleTriggerDistance(distance: number | undefined): number {
  const raw =
    typeof distance === 'number' && Number.isFinite(distance) ? distance : DEFAULT_HANDLE_TRIGGER_DISTANCE;
  return clamp(Math.round(raw), 1, MAX_HANDLE_TRIGGER_DISTANCE);
}

function resolveHandleLength(requested: number, limit: number, edgePadding: number): number {
  const maxLength = Math.max(MIN_HANDLE_LENGTH, Math.floor(limit - edgePadding * 2));
  return clamp(Math.round(requested), MIN_HANDLE_LENGTH, maxLength);
}

function getDockCandidates(bounds: Rect, workArea: Rect): DockCandidate[] {
  const workAreaRight = workArea.x + workArea.width;
  const workAreaBottom = workArea.y + workArea.height;
  const boundsRight = bounds.x + bounds.width;
  const boundsBottom = bounds.y + bounds.height;

  const gaps = [
    { edge: 'left', gap: bounds.x - workArea.x },
    { edge: 'right', gap: workAreaRight - boundsRight },
    { edge: 'top', gap: bounds.y - workArea.y },
    { edge: 'bottom', gap: workAreaBottom - boundsBottom }
  ] as const;

  return gaps.map((candidate) => ({
    edge: candidate.edge,
    gap: candidate.gap,
    distance: Math.abs(candidate.gap),
    overflow: Math.max(0, -candidate.gap)
  }));
}

function compareByDistance(left: DockCandidate, right: DockCandidate): number {
  return left.distance - right.distance;
}

function compareByOverflow(left: DockCandidate, right: DockCandidate): number {
  if (left.overflow !== right.overflow) {
    return right.overflow - left.overflow;
  }

  return compareByDistance(left, right);
}

function pickPreferredSideOverBottom(
  candidates: DockCandidate[],
  predicate: (candidate: DockCandidate) => boolean
): DockCandidate | null {
  const sideMatch = candidates
    .filter((candidate) => (candidate.edge === 'left' || candidate.edge === 'right') && predicate(candidate))
    .sort(compareByOverflow)[0];
  const bottomMatch = candidates
    .filter((candidate) => candidate.edge === 'bottom' && predicate(candidate))
    .sort(compareByOverflow)[0];

  if (sideMatch && bottomMatch) {
    return sideMatch;
  }

  return null;
}

function projectHandleStart(
  expandedStart: number,
  expandedSize: number,
  handleLength: number,
  workAreaStart: number,
  workAreaSize: number,
  edgePadding: number
): number {
  return clamp(
    Math.round(expandedStart + expandedSize / 2 - handleLength / 2),
    workAreaStart + edgePadding,
    workAreaStart + workAreaSize - handleLength - edgePadding
  );
}

function alignHandleStart(
  expandedStart: number,
  handleLength: number,
  workAreaStart: number,
  workAreaSize: number,
  edgePadding: number
): number {
  return clamp(
    Math.round(expandedStart),
    workAreaStart + edgePadding,
    workAreaStart + workAreaSize - handleLength - edgePadding
  );
}

export function getClosestDockEdge(bounds: Rect, workArea: Rect): Exclude<DockEdge, null> {
  const candidates = getDockCandidates(bounds, workArea);
  const preferredSideOverflow = pickPreferredSideOverBottom(candidates, (candidate) => candidate.overflow > 0);
  const overflowMatch = candidates.filter((candidate) => candidate.overflow > 0).sort(compareByOverflow)[0];

  if (preferredSideOverflow) {
    return preferredSideOverflow.edge;
  }

  if (overflowMatch) {
    return overflowMatch.edge;
  }

  return candidates.slice().sort(compareByDistance)[0].edge;
}

export function clampOpacity(value: number): number {
  return Math.min(1, Math.max(0.4, value));
}

export function detectDockEdge(bounds: Rect, workArea: Rect, threshold = 36): DockEdge {
  const candidates = getDockCandidates(bounds, workArea);
  const preferredSideOverflow = pickPreferredSideOverBottom(candidates, (candidate) => candidate.overflow > 0);
  const overflowMatch = candidates.filter((candidate) => candidate.overflow > 0).sort(compareByOverflow)[0];
  if (preferredSideOverflow) {
    return preferredSideOverflow.edge;
  }

  if (overflowMatch) {
    return overflowMatch.edge;
  }

  const preferredSideThreshold = pickPreferredSideOverBottom(candidates, (candidate) => candidate.distance <= threshold);
  if (preferredSideThreshold) {
    return preferredSideThreshold.edge;
  }

  return (
    candidates
      .filter((candidate) => candidate.distance <= threshold)
      .sort(compareByDistance)[0]
      ?.edge ?? null
  );
}

export function getExpandedBounds(bounds: Rect, workArea: Rect, edge: DockEdge, gap: number): Rect {
  if (!edge) {
    return bounds;
  }

  switch (edge) {
    case 'left':
      return { ...bounds, x: workArea.x + gap };
    case 'right':
      return { ...bounds, x: workArea.x + workArea.width - bounds.width - gap };
    case 'top':
      return { ...bounds, y: workArea.y + gap };
    case 'bottom':
      return { ...bounds, y: workArea.y + workArea.height - bounds.height - gap };
    default:
      return bounds;
  }
}

export function getCollapsedBounds(
  expandedBounds: Rect,
  workArea: Rect,
  edge: Exclude<DockEdge, null>,
  config: DockingConfig
): Rect {
  const edgePadding = config.edgePadding ?? DEFAULT_EDGE_PADDING;

  switch (edge) {
    case 'left': {
      const handleLength = resolveHandleLength(config.handleLength, workArea.height, edgePadding);
      const y = alignHandleStart(
        expandedBounds.y,
        handleLength,
        workArea.y,
        workArea.height,
        edgePadding
      );
      return {
        x: workArea.x,
        y,
        width: config.peekThickness,
        height: handleLength
      };
    }
    case 'right': {
      const handleLength = resolveHandleLength(config.handleLength, workArea.height, edgePadding);
      const y = alignHandleStart(
        expandedBounds.y,
        handleLength,
        workArea.y,
        workArea.height,
        edgePadding
      );
      return {
        x: workArea.x + workArea.width - config.peekThickness + (config.rightOffsetPx ?? 0),
        y,
        width: config.peekThickness,
        height: handleLength
      };
    }
    case 'top': {
      const handleLength = resolveHandleLength(config.handleLength, workArea.width, edgePadding);
      const x = projectHandleStart(
        expandedBounds.x,
        expandedBounds.width,
        handleLength,
        workArea.x,
        workArea.width,
        edgePadding
      );
      return {
        x,
        y: workArea.y,
        width: handleLength,
        height: config.peekThickness
      };
    }
    case 'bottom': {
      const handleLength = resolveHandleLength(config.handleLength, workArea.width, edgePadding);
      const x = projectHandleStart(
        expandedBounds.x,
        expandedBounds.width,
        handleLength,
        workArea.x,
        workArea.width,
        edgePadding
      );
      return {
        x,
        y: workArea.y + workArea.height - config.peekThickness + BOTTOM_HANDLE_OFFSET,
        width: handleLength,
        height: config.peekThickness
      };
    }
  }
}

export function getHandleWindowBounds(
  visibleBounds: Rect,
  _workArea: Rect,
  _edge: Exclude<DockEdge, null>,
  _hitThickness: number
): Rect {
  return visibleBounds;
}

export function getHandleInteractionBounds(
  visibleBounds: Rect,
  edge: Exclude<DockEdge, null>,
  trackThickness: number,
  triggerDistance: number
): Rect {
  const interactionThickness = Math.max(
    1,
    Math.round(trackThickness) + Math.max(1, Math.round(triggerDistance))
  );

  switch (edge) {
    case 'left': {
      const width = interactionThickness;
      return {
        ...visibleBounds,
        width
      };
    }
    case 'right': {
      const width = interactionThickness;
      return {
        ...visibleBounds,
        x: visibleBounds.x + visibleBounds.width - width,
        width
      };
    }
    case 'top': {
      const height = interactionThickness;
      return {
        ...visibleBounds,
        height
      };
    }
    case 'bottom': {
      const height = interactionThickness;
      return {
        ...visibleBounds,
        y: visibleBounds.y + visibleBounds.height - height,
        height
      };
    }
  }
}

export function inflateRect(bounds: Rect, amount: number): Rect {
  return {
    x: bounds.x - amount,
    y: bounds.y - amount,
    width: bounds.width + amount * 2,
    height: bounds.height + amount * 2
  };
}

export function pointInsideRect(point: { x: number; y: number }, rect: Rect): boolean {
  return point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
}
