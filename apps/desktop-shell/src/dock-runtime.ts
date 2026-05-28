import type { DockEdge } from '@todobook/core';

export interface DockRuntimeLifecycleState {
  isOpen: boolean;
  collapsed: boolean;
  liveDockEdge: DockEdge;
  settledDockEdge: DockEdge;
  hasSettleTimer: boolean;
  hasCollapseTimer: boolean;
}

export interface ExpandedDockHoverDecision {
  keepExpanded: boolean;
  refreshSticky: boolean;
}

const BASE_DOCK_THRESHOLD = 48;
const DOCK_THRESHOLD_PADDING = 16;

export function hasActiveDockRuntimeCandidate(state: DockRuntimeLifecycleState): boolean {
  if (!state.isOpen) {
    return false;
  }

  return Boolean(
    state.collapsed ||
    state.liveDockEdge ||
    state.settledDockEdge ||
    state.hasSettleTimer ||
    state.hasCollapseTimer
  );
}

export function shouldClearDockRuntimeState(state: DockRuntimeLifecycleState): boolean {
  if (!state.isOpen) {
    return true;
  }

  return !hasActiveDockRuntimeCandidate(state);
}

export function getDockDetectionThreshold(expandedGap: number): number {
  return Math.max(BASE_DOCK_THRESHOLD, Math.round(expandedGap) + DOCK_THRESHOLD_PADDING);
}

export function getExpandedDockHoverDecision(input: {
  insideHoverZone: boolean;
  insideHandleHover: boolean;
  stickyActive: boolean;
}): ExpandedDockHoverDecision {
  if (input.insideHoverZone || input.insideHandleHover) {
    return {
      keepExpanded: true,
      refreshSticky: true
    };
  }

  if (input.stickyActive) {
    return {
      keepExpanded: true,
      refreshSticky: false
    };
  }

  return {
    keepExpanded: false,
    refreshSticky: false
  };
}
