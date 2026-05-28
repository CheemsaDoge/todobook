import { describe, expect, it } from 'vitest';
import {
  buildTaskRenderItems,
  projectGroupDrag,
  projectTaskDrag
} from './dragProjection';

describe('task drag projection', () => {
  it('keeps preview order and top map aligned when dragging downward in the same group', () => {
    const projection = projectTaskDrag(
      {
        groups: [{ groupId: 'g1', top: 100, bottom: 220 }],
        rows: [
          { taskId: 't1', groupId: 'g1', top: 100, height: 30 },
          { taskId: 't2', groupId: 'g1', top: 130, height: 40 },
          { taskId: 't3', groupId: 'g1', top: 170, height: 20 }
        ]
      },
      {
        draggedTaskId: 't1',
        sourceGroupId: 'g1',
        draggedHeight: 30,
        target: { groupId: 'g1', taskId: 't3', position: 'after' }
      }
    );

    expect(projection.taskIdsByGroup.g1).toEqual(['t2', 't3', 't1']);
    expect(projection.previewTopByTaskId.t2).toBe(100);
    expect(projection.previewTopByTaskId.t3).toBe(140);
    expect(projection.previewTopByTaskId.t1).toBe(160);
    expect(projection.renderTopByTaskId.t2).toBe(130);
    expect(projection.renderTopByTaskId.t3).toBe(170);
    expect(projection.sourceGapIndexByGroup.g1).toBe(0);
    expect(projection.dropSlotIndexByGroup.g1).toBe(2);
  });

  it('projects cross-group insertion without mutating unrelated groups', () => {
    const projection = projectTaskDrag(
      {
        groups: [
          { groupId: 'g1', top: 80, bottom: 160 },
          { groupId: 'g2', top: 200, bottom: 280 }
        ],
        rows: [
          { taskId: 'a', groupId: 'g1', top: 80, height: 24 },
          { taskId: 'b', groupId: 'g1', top: 104, height: 28 },
          { taskId: 'c', groupId: 'g2', top: 200, height: 32 }
        ]
      },
      {
        draggedTaskId: 'b',
        sourceGroupId: 'g1',
        draggedHeight: 28,
        target: { groupId: 'g2', taskId: 'c', position: 'before' }
      }
    );

    expect(projection.taskIdsByGroup.g1).toEqual(['a']);
    expect(projection.taskIdsByGroup.g2).toEqual(['b', 'c']);
    expect(projection.previewTopByTaskId.a).toBe(80);
    expect(projection.previewTopByTaskId.b).toBe(200);
    expect(projection.previewTopByTaskId.c).toBe(228);
    expect(projection.renderTopByTaskId.a).toBe(80);
    expect(projection.renderTopByTaskId.c).toBe(228);
    expect(projection.sourceGapIndexByGroup.g1).toBe(1);
    expect(projection.dropSlotIndexByGroup.g2).toBe(0);
  });

  it('tracks rendered top positions with source gaps and drop slots using the same spacing as the captured layout', () => {
    const projection = projectTaskDrag(
      {
        groups: [{ groupId: 'g1', top: 100, bottom: 260 }],
        rows: [
          { taskId: 'a', groupId: 'g1', top: 100, height: 30 },
          { taskId: 'b', groupId: 'g1', top: 131, height: 40 },
          { taskId: 'c', groupId: 'g1', top: 172, height: 20 }
        ]
      },
      {
        draggedTaskId: 'a',
        sourceGroupId: 'g1',
        draggedHeight: 30,
        target: { groupId: 'g1', taskId: 'c', position: 'after' }
      }
    );

    expect(projection.previewTopByTaskId.b).toBe(100);
    expect(projection.previewTopByTaskId.c).toBe(141);
    expect(projection.renderTopByTaskId.b).toBe(131);
    expect(projection.renderTopByTaskId.c).toBe(172);
  });

  it('renders only a target drop slot and leaves the source position collapsed', () => {
    const items = buildTaskRenderItems(['t2', 't3', 't1'], {
      groupId: 'g1',
      draggedTaskId: 't1',
      draggedHeight: 30,
      dropSlotIndexByGroup: { g1: 1 }
    });

    expect(items).toEqual([
      { kind: 'task', taskId: 't2' },
      { kind: 'drop-slot', taskId: 't1', height: 30 },
      { kind: 'task', taskId: 't3' }
    ]);
  });
});

describe('group drag projection', () => {
  it('produces the final order before clearing preview state', () => {
    const projection = projectGroupDrag(
      {
        groups: [
          { groupId: 'g1', top: 100, height: 40 },
          { groupId: 'g2', top: 140, height: 48 },
          { groupId: 'g3', top: 188, height: 36 }
        ]
      },
      {
        draggedGroupId: 'g1',
        draggedHeight: 40,
        target: { groupId: 'g3', position: 'after' }
      }
    );

    expect(projection.groupIds).toEqual(['g2', 'g3', 'g1']);
    expect(projection.previewTopByGroupId.g2).toBe(100);
    expect(projection.previewTopByGroupId.g3).toBe(148);
    expect(projection.previewTopByGroupId.g1).toBe(184);
  });
});
