/**
 * Per-user documents (notes, notebook, reading activity). They live in their
 * own R2 objects instead of the shared library index so years of journal
 * entries never bloat the file every request has to read.
 */
/**
 * Shapes for per-user data. The live data is in SQLite (see ../db); the *Doc
 * interfaces below describe the old JSON files and are only read by the
 * one-time legacy importer.
 */

export type NoteType = 'highlight' | 'note';
export const NOTE_COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export interface NoteRecord {
  id: number;
  bookId: number;
  type: NoteType;
  /** Highlighted passage (for highlights) or a quote attached to a note. */
  quote: string;
  /** The reader's own comment. */
  text: string;
  color: NoteColor;
  /** Reader position: page number as text. */
  location?: string;
  chapter?: string;
  /** 0-100 position in the book when the note was made. */
  percentage?: number;
  /** Set when the note was imported from a PDF annotation (dedup key). */
  source?: { kind: 'pdf'; annotationId: string };
  createdAt: string;
  updatedAt: string;
}

export interface NotesDoc {
  nextId: number;
  items: NoteRecord[];
  /** Import keys of notes the reader deleted, so re-importing doesn't bring them back. */
  dismissed?: string[];
}

export const sourceKey = (bookId: number, annotationId: string) => `pdf:${bookId}:${annotationId}`;

export interface QuoteRecord {
  id: number;
  text: string;
  author: string;
  /** Free-text origin (book title, article, speech…). */
  source: string;
  bookId?: number;
  location?: string;
  tags: string[];
  favorite: boolean;
  origin: 'manual' | 'note';
  noteId?: number;
  createdAt: string;
  updatedAt: string;
}

export interface QuotesDoc {
  nextId: number;
  items: QuoteRecord[];
}

export type Mood = 'great' | 'good' | 'okay' | 'low';
export const MOODS: readonly Mood[] = ['great', 'good', 'okay', 'low'];

export interface TodoItem {
  id: string;
  text: string;
  done: boolean;
}

/**
 * Pre-Markdown notebook format (one JSON doc per month). Only read, to migrate
 * old entries into per-day `.md` files — see notebookStore.ts.
 */
export interface LegacyNotebookEntry {
  date: string;
  todos: TodoItem[];
  mood: Mood | null;
  reflection: string;
  thoughts: string;
  updatedAt: string;
}

export interface LegacyNotebookMonthDoc {
  days: Record<string, LegacyNotebookEntry>;
}

export interface BookDayActivity {
  /** Estimated active reading time that day on this book. */
  seconds: number;
  /** Position (0-100) the first and latest saves of the day landed on. */
  startPct: number;
  endPct: number;
}

export interface ActivityDay {
  seconds: number;
  books: Record<string, BookDayActivity>;
}

export interface ActivityDoc {
  days: Record<string, ActivityDay>;
  /** Last progress save, used to estimate time between saves. */
  last?: { bookId: number; at: number };
}

/** Resolve a usable IANA time zone from the client header, then Cloudflare's guess. */
export function resolveTimeZone(...candidates: (string | undefined | null)[]): string {
  for (const tz of candidates) {
    if (!tz) continue;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      return tz;
    } catch {
      // try the next candidate
    }
  }
  return 'UTC';
}

/** YYYY-MM-DD for an instant in the given time zone. */
export function localDate(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(ms);
}
