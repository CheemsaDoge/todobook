import type { DockEdge, Rect } from './types';

export interface DockingConfig {
  gap: number;
  peekThickness: number;
  handleLength: number;
  edgePadding?: number;
}

const DEFAULT_EDGE_PADDING = 8;
const MIN_HANDLE_LENGTH = 36;

interface DockCandidate {
  edge: Exclude<DockEdge, null>;
  gap: number;
  distance: number;
  overflow: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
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

export function getClosestDockEdge(bounds: Rect, workArea: Rect): Exclude<DockEdge, null> {
  const candidates = getDockCandidates(bounds, workArea);
  const overflowMatch = candidates.filter((candidate) => candidate.overflow > 0).sort(compareByOverflow)[0];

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
  const overflowMatch = candidates.filter((candidate) => candidate.overflow > 0).sort(compareByOverflow)[0];
  if (overflowMatch) {
    return overflowMatch.edge;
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
      const y = projectHandleStart(
        expandedBounds.y,
        expandedBounds.height,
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
      const y = projectHandleStart(
        expandedBounds.y,
        expandedBounds.height,
        handleLength,
        workArea.y,
        workArea.height,
        edgePadding
      );
      return {
        x: workArea.x + workArea.width - config.peekThickness,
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
        y: workArea.y + workArea.height - config.peekThickness,
        width: handleLength,
        height: config.peekThickness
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
