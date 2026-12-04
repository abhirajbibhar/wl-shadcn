import type { ReadStatus } from '../api/types';
import type { LucideIcon } from 'lucide-react';
import {
  Circle,
  BookOpen,
  RefreshCw,
  CheckCircle,
  Receipt,
  PauseCircle,
  XCircle,
  StepBack
} from 'lucide-react';

export function formatFileSize(sizeKb?: number): string {
  if (!sizeKb || sizeKb <= 0) return '';
  if (sizeKb < 1024) return `${sizeKb} KB`;
  const mb = sizeKb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export const READ_STATUS_LABELS: Record<ReadStatus, string> = {
  UNSET: 'Unset',
  UNREAD: 'Unread',
  READING: 'Reading',
  RE_READING: 'Re-reading',
  READ: 'Read',
  PARTIALLY_READ: 'Partially Read',
  PAUSED: 'Paused',
  WONT_READ: "Won't Read",
  ABANDONED: 'Abandoned'
};

export const READ_STATUS_ICONS: Record<ReadStatus, LucideIcon> = {
  UNSET: Circle,
  UNREAD: Circle,
  READING: BookOpen,
  RE_READING: RefreshCw,
  READ: CheckCircle,
  PARTIALLY_READ: Receipt,
  PAUSED: PauseCircle,
  WONT_READ: XCircle,
  ABANDONED: StepBack
};

export const READ_STATUS_OPTIONS = Object.entries(READ_STATUS_LABELS).map(([value, label]) => ({ value, label }));

/** "1 book", "2 books". */
export const bookCount = (n: number): string => `${n} ${n === 1 ? 'book' : 'books'}`;
