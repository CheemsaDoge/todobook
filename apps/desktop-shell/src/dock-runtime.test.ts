import { detectDockEdge } from '@todobook/core';
import { describe, expect, it } from 'vitest';
import {
  getExpandedDockHoverDecision,
  getDockDetectionThreshold,
  hasActiveDockRuntimeCandidate,
  shouldClearDockRuntimeState
} from './dock-runtime';

describe('dock runtime lifecycle', () => {
  it('keeps a settling dock candidate even when snapshot state has not persisted yet', () => {
    const state = {
      isOpen: true,
      collapsed: false,
      liveDockEdge: null,
      settledDockEdge: null,
      hasSettleTimer: true,
      hasCollapseTimer: false
    } as const;

    expect(hasActiveDockRuntimeCandidate(state)).toBe(true);
    expect(shouldClearDockRuntimeState(state)).toBe(false);
  });

  it('clears runtime state only after the book is open, not collapsed, and has no live or settled dock activity', () => {
    const state = {
      isOpen: true,
      collapsed: false,
      liveDockEdge: null,
      settledDockEdge: null,
      hasSettleTimer: false,
      hasCollapseTimer: false
    } as const;

    expect(hasActiveDockRuntimeCandidate(state)).toBe(false);
    expect(shouldClearDockRuntimeState(state)).toBe(true);
  });

  it('widens dock detection enough to keep expanded docked windows eligible for auto-collapse', () => {
    expect(getDockDetectionThreshold(10)).toBe(48);
    expect(getDockDetectionThreshold(48)).toBe(64);
    expect(getDockDetectionThreshold(72)).toBe(88);
  });

  it('treats visually edge-aligned windows as docked during settle even when bounds are still slightly inset', () => {
    const workArea = { x: 0, y: 0, width: 1920, height: 1080 };

    expect(detectDockEdge({ x: 45, y: 140, width: 420, height: 640 }, workArea, getDockDetectionThreshold(18))).toBe('left');
  });

  it('does not endlessly refresh sticky keepalive after the pointer has already left the hover zones', () => {
    expect(
      getExpandedDockHoverDecision({
        insideHoverZone: false,
        insideHandleHover: false,
        stickyActive: true
      })
    ).toEqual({
      keepExpanded: true,
      refreshSticky: false
    });
  });

  it('refreshes sticky keepalive only while the pointer is actually inside the hover zones', () => {
    expect(
      getExpandedDockHoverDecision({
        insideHoverZone: true,
        insideHandleHover: false,
        stickyActive: true
      })
    ).toEqual({
      keepExpanded: true,
      refreshSticky: true
    });
  });
});
