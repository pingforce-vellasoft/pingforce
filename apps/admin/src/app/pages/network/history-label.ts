import { ConnectionHistoryEntry } from '../../core/services/network.service';

const ACTION_LABELS: Record<string, string> = {
  CREATED: 'Created',
  UPDATED: 'Details changed',
  MOVED: 'Moved',
  SPLIT: 'Split with a junction',
  MERGED: 'Merged into another connection',
  MERGE_RECEIVED: 'Another connection was merged into this one',
  DISCONNECTED: 'Disconnected',
  RECONNECTED: 'Reconnected',
};

const readable = (status: string): string =>
  status.replace(/_/g, ' ').toLowerCase();

/** One line for the history list, e.g. "Details changed: active → faulty". */
export function historyLabel(entry: ConnectionHistoryEntry): string {
  const label = ACTION_LABELS[entry.action] ?? readable(entry.action);
  const { previousStatus: from, newStatus: to } = entry;
  return entry.action === 'UPDATED' && from && to && from !== to
    ? `${label}: ${readable(from)} → ${readable(to)}`
    : label;
}
