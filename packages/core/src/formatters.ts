import type { TaskItem } from './types';

function summarize(text: string, limit: number): string {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (normalized.length <= limit) {
    return normalized;
  }

  return `${normalized.slice(0, limit - 3)}...`;
}

export function formatTaskForClipboard(task: TaskItem): string {
  const parts = [`标题：${task.title}`];

  if (task.body.trim()) {
    parts.push(`正文：${task.body.trim()}`);
  }

  if (task.deadline) {
    parts.push(`截止时间：${task.deadline}`);
  }

  if (task.notes.trim()) {
    parts.push(`备注：${task.notes.trim()}`);
  }

  return parts.join('\n');
}

export function getTaskPreview(task: TaskItem): string {
  switch (task.displayMode) {
    case 'title-only':
      return '';
    case 'title-summary':
      return summarize(task.body || task.notes, 120);
    case 'title-full':
      return task.body.trim();
    default:
      return '';
  }
}
