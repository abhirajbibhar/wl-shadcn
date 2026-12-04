/** Everything a reader writes for themselves: notes, quotes, notebook, reading activity, annotations. */
import type { Db } from './sqlite';
import { HttpError } from '../api/types';
import {
  isEmptyEntry,
  summarize,
  type NotebookEntry,
  type NotebookSummary
} from '../api/notebook';
import {
  localDate,
  type ActivityDoc,
  type Mood,
  type NoteColor,
  type NoteRecord,
  type NoteType,
  type QuoteRecord,
  type TodoItem
} from '../api/userData';
import { nearestNoteColor, type AnnotationSidecar, type SidecarHighlight } from '../api/annotations';

const json = <T>(text: string | null | undefined, fallback: T): T => {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

/* ---------------------------------- notes ---------------------------------- */

interface NoteRow {
  id: number;
  book_id: number;
  type: string;
  quote: string;
  text: string;
  color: string;
  location: string | null;
  chapter: string | null;
  percentage: number | null;
  source_annotation_id: string | null;
  created_at: string;
  updated_at: string;
}
const toNote = (r: NoteRow): NoteRecord => ({
  id: r.id,
  bookId: r.book_id,
  type: r.type as NoteType,
  quote: r.quote,
  text: r.text,
  color: r.color as NoteColor,
  location: r.location ?? undefined,
  chapter: r.chapter ?? undefined,
  percentage: r.percentage ?? undefined,
  ...(r.source_annotation_id ? { source: { kind: 'pdf' as const, annotationId: r.source_annotation_id } } : {}),
  createdAt: r.created_at,
  updatedAt: r.updated_at
});

export const notes = {
  /** Newest first. Notes on books the user can no longer see are filtered by the caller via `visible`. */
  list(db: Db, userId: number, opts: { bookId?: number; type?: string } = {}): NoteRecord[] {
    return db
      .all<NoteRow>('SELECT * FROM notes WHERE user_id = ? ORDER BY created_at DESC, id DESC', userId)
      .filter(n => (opts.bookId === undefined || n.book_id === opts.bookId) && (!opts.type || n.type === opts.type))
      .map(toNote);
  },

  byId(db: Db, userId: number, id: number): NoteRecord | undefined {
    const r = db.get<NoteRow>('SELECT * FROM notes WHERE user_id = ? AND id = ?', userId, id);
    return r && toNote(r);
  },

  create(db: Db, userId: number, n: Omit<NoteRecord, 'id' | 'source'> & { sourceAnnotationId?: string }): NoteRecord {
    const { id } = db.run(
      `INSERT INTO notes (user_id, book_id, type, quote, text, color, location, chapter, percentage, source_annotation_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId, n.bookId, n.type, n.quote, n.text, n.color, n.location, n.chapter, n.percentage, n.sourceAnnotationId, n.createdAt, n.updatedAt
    );
    return notes.byId(db, userId, id)!;
  },

  update(db: Db, userId: number, id: number, patch: { quote?: string; text?: string; color?: NoteColor }): NoteRecord {
    const note = notes.byId(db, userId, id);
    if (!note) throw new HttpError(404, 'Note not found');
    const quote = patch.quote ?? note.quote;
    const text = patch.text ?? note.text;
    if (!quote && !text) throw new HttpError(400, 'A note cannot be empty');
    db.run(
      'UPDATE notes SET quote = ?, text = ?, color = ?, updated_at = ? WHERE user_id = ? AND id = ?',
      quote, text, patch.color ?? note.color, new Date().toISOString(), userId, id
    );
    return notes.byId(db, userId, id)!;
  },

  remove(db: Db, userId: number, id: number): void {
    db.tx(() => {
      const note = notes.byId(db, userId, id);
      if (!note) throw new HttpError(404, 'Note not found');
      // Remember imported notes that were deleted so the next import doesn't revive them.
      if (note.source) {
        db.run('INSERT OR IGNORE INTO dismissed_imports (user_id, book_id, annotation_id) VALUES (?, ?, ?)', userId, note.bookId, note.source.annotationId);
      }
      db.run('DELETE FROM notes WHERE user_id = ? AND id = ?', userId, id);
    });
  },

  /**
   * Turn a reader's PDF highlights into notes. Idempotent: each annotation is
   * imported once, and notes the reader deleted stay deleted.
   */
  importFromAnnotations(db: Db, userId: number, bookIds: number[]): { imported: number; skipped: number } {
    return db.tx(() => {
      let imported = 0;
      let skipped = 0;
      const now = new Date().toISOString();
      for (const bookId of bookIds) {
        const sidecar = annotations.get(db, userId, bookId);
        for (const h of sidecar.highlights) {
          const known =
            db.get('SELECT 1 FROM dismissed_imports WHERE user_id = ? AND book_id = ? AND annotation_id = ?', userId, bookId, h.id) ||
            db.get('SELECT 1 FROM notes WHERE user_id = ? AND book_id = ? AND source_annotation_id = ?', userId, bookId, h.id);
          const isMarkup = h.kind === 'highlight' || h.kind === 'underline' || h.kind === 'squiggly';
          const usable = isMarkup ? Boolean(h.text) : Boolean(h.comment || h.text);
          if (known || !usable) {
            skipped++;
            continue;
          }
          const created = h.createdAt ?? now;
          notes.create(db, userId, {
            bookId,
            type: isMarkup ? 'highlight' : 'note',
            quote: isMarkup ? h.text : '',
            text: isMarkup ? h.comment : h.comment || h.text,
            color: nearestNoteColor(h.color),
            location: String(h.page),
            percentage: sidecar.pageCount ? Math.min(100, Math.round((h.page / sidecar.pageCount) * 1000) / 10) : undefined,
            sourceAnnotationId: h.id,
            createdAt: created,
            updatedAt: created
          });
          imported++;
        }
      }
      return { imported, skipped };
    });
  }
};

/* ---------------------------------- quotes ---------------------------------- */

interface QuoteRow {
  id: number;
  text: string;
  author: string;
  source: string;
  book_id: number | null;
  location: string | null;
  tags: string;
  favorite: number;
  origin: string;
  note_id: number | null;
  created_at: string;
  updated_at: string;
}
const toQuote = (r: QuoteRow): QuoteRecord => ({
  id: r.id,
  text: r.text,
  author: r.author,
  source: r.source,
  bookId: r.book_id ?? undefined,
  location: r.location ?? undefined,
  tags: json<string[]>(r.tags, []),
  favorite: r.favorite === 1,
  origin: r.origin as QuoteRecord['origin'],
  noteId: r.note_id ?? undefined,
  createdAt: r.created_at,
  updatedAt: r.updated_at
});

export const quotes = {
  list: (db: Db, userId: number): QuoteRecord[] =>
    db.all<QuoteRow>('SELECT * FROM quotes WHERE user_id = ? ORDER BY created_at DESC, id DESC', userId).map(toQuote),

  byId(db: Db, userId: number, id: number): QuoteRecord | undefined {
    const r = db.get<QuoteRow>('SELECT * FROM quotes WHERE user_id = ? AND id = ?', userId, id);
    return r && toQuote(r);
  },

  create(db: Db, userId: number, q: Omit<QuoteRecord, 'id'>): QuoteRecord {
    const { id } = db.run(
      `INSERT INTO quotes (user_id, text, author, source, book_id, location, tags, favorite, origin, note_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId, q.text, q.author, q.source, q.bookId, q.location, JSON.stringify(q.tags), q.favorite, q.origin, q.noteId, q.createdAt, q.updatedAt
    );
    return quotes.byId(db, userId, id)!;
  },

  save(db: Db, userId: number, q: QuoteRecord): QuoteRecord {
    db.run(
      `UPDATE quotes SET text = ?, author = ?, source = ?, book_id = ?, location = ?, tags = ?, favorite = ?, updated_at = ?
       WHERE user_id = ? AND id = ?`,
      q.text, q.author, q.source, q.bookId, q.location, JSON.stringify(q.tags), q.favorite, q.updatedAt, userId, q.id
    );
    return quotes.byId(db, userId, q.id)!;
  },

  remove(db: Db, userId: number, id: number): boolean {
    return db.run('DELETE FROM quotes WHERE user_id = ? AND id = ?', userId, id).changes > 0;
  },

  hasNote: (db: Db, userId: number, noteId: number): boolean =>
    !!db.get('SELECT 1 FROM quotes WHERE user_id = ? AND note_id = ?', userId, noteId)
};

/* --------------------------------- notebook --------------------------------- */

interface NotebookRow {
  date: string;
  mood: string | null;
  reflection: string;
  thoughts: string;
  todos: string;
  book_notes: string;
  extra: string;
  updated_at: string;
}
const toEntry = (r: NotebookRow): NotebookEntry => ({
  date: r.date,
  todos: json<TodoItem[]>(r.todos, []),
  mood: r.mood as Mood | null,
  reflection: r.reflection,
  thoughts: r.thoughts,
  bookNotes: json(r.book_notes, []),
  updatedAt: r.updated_at
});

export const emptyEntry = (date: string): NotebookEntry => ({
  date,
  todos: [],
  mood: null,
  reflection: '',
  thoughts: '',
  bookNotes: [],
  updatedAt: ''
});

export const notebook = {
  /** `exists` is false for a day with nothing saved. `extra` is hand-written Markdown to preserve. */
  day(db: Db, userId: number, date: string): { entry: NotebookEntry; exists: boolean; extra: string } {
    const r = db.get<NotebookRow>('SELECT * FROM notebook_entries WHERE user_id = ? AND date = ?', userId, date);
    return r ? { entry: toEntry(r), exists: true, extra: r.extra } : { entry: emptyEntry(date), exists: false, extra: '' };
  },

  /** An entry with nothing in it removes the row instead of leaving an empty note behind. */
  save(db: Db, userId: number, entry: NotebookEntry, extra?: string): NotebookEntry {
    const existing = notebook.day(db, userId, entry.date);
    const keep = extra ?? existing.extra;
    if (isEmptyEntry(entry) && !keep.trim()) {
      db.run('DELETE FROM notebook_entries WHERE user_id = ? AND date = ?', userId, entry.date);
      return entry;
    }
    db.run(
      `INSERT INTO notebook_entries (user_id, date, mood, reflection, thoughts, todos, book_notes, extra, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, date) DO UPDATE SET mood = excluded.mood, reflection = excluded.reflection,
         thoughts = excluded.thoughts, todos = excluded.todos, book_notes = excluded.book_notes,
         extra = excluded.extra, updated_at = excluded.updated_at`,
      userId, entry.date, entry.mood, entry.reflection, entry.thoughts, JSON.stringify(entry.todos), JSON.stringify(entry.bookNotes), keep, entry.updatedAt
    );
    return entry;
  },

  /** One light summary per day that has an entry in `month` (YYYY-MM). */
  month(db: Db, userId: number, month: string): Record<string, NotebookSummary> {
    const days: Record<string, NotebookSummary> = {};
    for (const r of db.all<NotebookRow>('SELECT * FROM notebook_entries WHERE user_id = ? AND date LIKE ? ORDER BY date', userId, `${month}-%`)) {
      days[r.date] = summarize(toEntry(r));
    }
    return days;
  }
};

/* -------------------------------- reading activity -------------------------------- */

/** Longest gap between two saves that still counts as continuous reading. */
const MAX_GAP_SECONDS = 5 * 60;

export const activity = {
  /** Record one progress save in the user's reading log. */
  record(db: Db, userId: number, bookId: number, percentage: number, timeZone: string, now: number = Date.now()): void {
    db.tx(() => {
      const date = localDate(now, timeZone);
      const cursor = db.get<{ book_id: number; at: number }>('SELECT book_id, at FROM reading_cursor WHERE user_id = ?', userId);
      let elapsed = 0;
      if (cursor && cursor.book_id === bookId) {
        const gap = Math.round((now - cursor.at) / 1000);
        if (gap > 0) elapsed = Math.min(gap, MAX_GAP_SECONDS);
      }
      db.run(
        `INSERT INTO reading_activity (user_id, date, book_id, seconds, start_pct, end_pct) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, date, book_id) DO UPDATE SET seconds = seconds + excluded.seconds, end_pct = excluded.end_pct`,
        userId, date, bookId, elapsed, percentage, percentage
      );
      db.run(
        'INSERT INTO reading_cursor (user_id, book_id, at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET book_id = excluded.book_id, at = excluded.at',
        userId, bookId, now
      );
    });
  },

  /** The same shape the app has always served: { days: { 'YYYY-MM-DD': { seconds, books: { id: {...} } } } }. */
  read(db: Db, userId: number): ActivityDoc {
    const doc: ActivityDoc = { days: {} };
    for (const r of db.all<{ date: string; book_id: number; seconds: number; start_pct: number; end_pct: number }>(
      'SELECT date, book_id, seconds, start_pct, end_pct FROM reading_activity WHERE user_id = ? ORDER BY date', userId
    )) {
      const day = (doc.days[r.date] ??= { seconds: 0, books: {} });
      day.books[String(r.book_id)] = { seconds: r.seconds, startPct: r.start_pct, endPct: r.end_pct };
      day.seconds += r.seconds;
    }
    const cursor = db.get<{ book_id: number; at: number }>('SELECT book_id, at FROM reading_cursor WHERE user_id = ?', userId);
    if (cursor) doc.last = { bookId: cursor.book_id, at: cursor.at };
    return doc;
  }
};

/* ------------------------- personal PDF annotations ------------------------- */

export const annotations = {
  /** The reader's annotations for a book, shaped like the old sidecar file. */
  get(db: Db, userId: number, bookId: number, fileName = ''): AnnotationSidecar {
    const set = db.get<{ updated_at: string; page_count: number | null; annotations: string }>(
      'SELECT updated_at, page_count, annotations FROM annotation_sets WHERE user_id = ? AND book_id = ?', userId, bookId
    );
    if (!set) return { schemaVersion: 1, bookId, fileName, updatedAt: null, annotations: [], highlights: [] };
    const highlights = db
      .all<{ id: string; kind: string; page: number; text: string; comment: string; color: string | null; created_at: string | null }>(
        'SELECT id, kind, page, text, comment, color, created_at FROM annotation_highlights WHERE user_id = ? AND book_id = ? ORDER BY page, rowid',
        userId, bookId
      )
      .map(h => ({
        id: h.id,
        kind: h.kind as SidecarHighlight['kind'],
        page: h.page,
        text: h.text,
        comment: h.comment,
        ...(h.color ? { color: h.color } : {}),
        ...(h.created_at ? { createdAt: h.created_at } : {})
      }));
    return {
      schemaVersion: 1,
      bookId,
      fileName,
      updatedAt: set.updated_at,
      ...(set.page_count ? { pageCount: set.page_count } : {}),
      annotations: json<unknown[]>(set.annotations, []),
      highlights
    };
  },

  /**
   * Save the reader's annotations. `base` is the version the client last saw;
   * if it no longer matches (another device saved first) nothing is written and
   * the current copy is returned so the client can merge. Returns the saved copy.
   */
  save(
    db: Db,
    userId: number,
    bookId: number,
    fileName: string,
    input: { base: string | null; pageCount?: number; annotations: unknown[]; highlights: SidecarHighlight[] }
  ): { ok: true; saved: AnnotationSidecar } | { ok: false; current: AnnotationSidecar } {
    return db.tx(() => {
      const current = annotations.get(db, userId, bookId, fileName);
      if (current.updatedAt !== input.base) return { ok: false as const, current };
      // Never hand out a version token equal to the previous one.
      let updatedAt = new Date().toISOString();
      if (updatedAt === current.updatedAt) updatedAt = new Date(Date.now() + 1).toISOString();
      db.run(
        `INSERT INTO annotation_sets (user_id, book_id, updated_at, page_count, annotations) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id, book_id) DO UPDATE SET updated_at = excluded.updated_at,
           page_count = COALESCE(excluded.page_count, page_count), annotations = excluded.annotations`,
        userId, bookId, updatedAt, input.pageCount, JSON.stringify(input.annotations)
      );
      db.run('DELETE FROM annotation_highlights WHERE user_id = ? AND book_id = ?', userId, bookId);
      for (const h of input.highlights) {
        db.run(
          'INSERT OR REPLACE INTO annotation_highlights (user_id, book_id, id, kind, page, text, comment, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          userId, bookId, h.id, h.kind, h.page, h.text, h.comment, h.color, h.createdAt
        );
      }
      return { ok: true as const, saved: annotations.get(db, userId, bookId, fileName) };
    });
  },

  /** Books where this user has at least one highlight (for "import everything"). */
  bookIdsWithHighlights: (db: Db, userId: number): number[] =>
    db.all<{ book_id: number }>('SELECT DISTINCT book_id FROM annotation_highlights WHERE user_id = ?', userId).map(r => r.book_id)
};
