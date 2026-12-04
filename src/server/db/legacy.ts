/**
 * One-time import of data written by the pre-database version of Web Libris:
 *
 *   data/index.json                          users, libraries, shelves, books
 *   data/users/<id>/notes.json, quotes.json, activity.json
 *   data/users/<id>/notebook/<week>/<day>.md (or the older <month>.json)
 *   files/<book>/<name>.annotation.json      annotation sidecars
 *
 * It runs once, inside ONE transaction (all or nothing), the first time a
 * database with no users meets a data folder that has an index. The old files
 * are never modified or deleted, so they remain a ready-made backup.
 *
 * The old format kept reading progress, status, rating and annotations on the
 * *shared* book, visible to everyone. To keep what each person saw, those
 * values are copied to every user who can see the book's library.
 */
import type { R2Bucket, R2Objects } from '../r2';
import type { Db } from './sqlite';
import { dateFromKey, notebookPrefix, parseEntry, type NotebookEntry } from '../api/notebook';
import { annotationKey } from '../api/store';
import type { AnnotationSidecar } from '../api/annotations';
import type { AppIndex, UserRecord } from '../api/types';
import type { ActivityDoc, LegacyNotebookMonthDoc, NotesDoc, QuotesDoc } from '../api/userData';
import { canSeeLibraryId } from './accounts';
import { notebook } from './journal';

export interface LegacyImportResult {
  users: number;
  libraries: number;
  books: number;
  shelves: number;
  notes: number;
  quotes: number;
  notebookDays: number;
  activityDays: number;
  annotationSets: number;
}

const INDEX_KEY = 'data/index.json';
const META_KEY = 'legacy_import';

async function readJson<T>(bucket: R2Bucket, key: string): Promise<T | null> {
  const object = await bucket.get(key);
  if (!object) return null;
  try {
    return await object.json<T>();
  } catch {
    return null;
  }
}

async function listAll(bucket: R2Bucket, prefix: string): Promise<{ key: string; uploaded: Date }[]> {
  const out: { key: string; uploaded: Date }[] = [];
  let cursor: string | undefined;
  do {
    const page: R2Objects = await bucket.list({ prefix, cursor });
    for (const o of page.objects) out.push({ key: o.key, uploaded: new Date(o.uploaded) });
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return out;
}

/** True when there is an old index to import and nothing has been imported yet. */
export async function needsLegacyImport(db: Db, bucket: R2Bucket): Promise<boolean> {
  if (db.get('SELECT 1 FROM meta WHERE key = ?', META_KEY)) return false;
  if (db.get('SELECT 1 FROM users LIMIT 1')) return false;
  return (await bucket.head(INDEX_KEY)) !== null;
}

export async function importLegacy(db: Db, bucket: R2Bucket): Promise<LegacyImportResult> {
  const index = await readJson<AppIndex>(bucket, INDEX_KEY);
  if (!index) throw new Error('No legacy index to import');

  // Read everything first (async), then write it all in one synchronous transaction.
  const perUser = new Map<
    number,
    { notes: NotesDoc | null; quotes: QuotesDoc | null; activity: ActivityDoc | null; days: { entry: NotebookEntry; extra: string }[] }
  >();
  for (const user of index.users) {
    const base = `data/users/${user.id}`;
    const days = new Map<string, { entry: NotebookEntry; extra: string }>();
    for (const { key, uploaded } of await listAll(bucket, notebookPrefix(user.id))) {
      if (key.endsWith('.md')) {
        const date = dateFromKey(key);
        const object = date ? await bucket.get(key) : null;
        if (date && object) {
          const { entry, extra } = parseEntry(date, await object.text(), uploaded.toISOString());
          days.set(date, { entry, extra });
        }
      }
    }
    // Pre-Markdown months: only fill days that have no .md.
    for (const { key } of await listAll(bucket, notebookPrefix(user.id))) {
      if (!/\/\d{4}-\d{2}\.json$/.test(key)) continue;
      const doc = await readJson<LegacyNotebookMonthDoc>(bucket, key);
      for (const [date, legacy] of Object.entries(doc?.days ?? {})) {
        if (days.has(date)) continue;
        days.set(date, { entry: { ...legacy, date, bookNotes: [] }, extra: '' });
      }
    }
    perUser.set(user.id, {
      notes: await readJson<NotesDoc>(bucket, `${base}/notes.json`),
      quotes: await readJson<QuotesDoc>(bucket, `${base}/quotes.json`),
      activity: await readJson<ActivityDoc>(bucket, `${base}/activity.json`),
      days: [...days.values()]
    });
  }
  const sidecars = new Map<number, AnnotationSidecar>();
  for (const book of index.books) {
    const sidecar = await readJson<AnnotationSidecar>(bucket, annotationKey(book));
    if (sidecar && Array.isArray(sidecar.annotations) && sidecar.updatedAt) sidecars.set(book.id, sidecar);
  }

  const result: LegacyImportResult = {
    users: 0, libraries: 0, books: 0, shelves: 0, notes: 0, quotes: 0, notebookDays: 0, activityDays: 0, annotationSets: 0
  };

  db.tx(() => {
    for (const lib of index.libraries) {
      db.run('INSERT INTO libraries (id, name, icon, icon_type, created_on) VALUES (?, ?, ?, ?, ?)', lib.id, lib.name, lib.icon, lib.iconType, lib.createdOn);
      result.libraries++;
    }
    for (const u of index.users) {
      db.run(
        `INSERT INTO users (id, username, name, email, password_hash, permissions, assigned_library_ids, token_version, is_guest, created_on)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        u.id, u.username.toLowerCase(), u.name, u.email, u.passwordHash, JSON.stringify(u.permissions),
        u.assignedLibraryIds === null ? null : JSON.stringify(u.assignedLibraryIds), u.tokenVersion ?? 0, u.createdOn
      );
      result.users++;
    }
    for (const b of index.books) {
      db.run(
        `INSERT INTO books (id, library_id, added_on, file_name, file_key, file_size_kb, book_type, metadata, cover_ext, cover_updated_on)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        b.id, b.libraryId, b.addedOn, b.fileName, b.fileKey, b.fileSizeKb, b.bookType ?? 'PDF', JSON.stringify(b.metadata ?? {}), b.coverExt, b.coverUpdatedOn
      );
      result.books++;
    }
    const shelfIds = new Set<number>();
    for (const s of index.shelves) {
      if (!index.users.some(u => u.id === s.userId)) continue;
      db.run('INSERT INTO shelves (id, user_id, name, icon, icon_type, public_shelf, created_on) VALUES (?, ?, ?, ?, ?, ?, ?)', s.id, s.userId, s.name, s.icon, s.iconType, s.publicShelf ?? false, s.createdOn);
      shelfIds.add(s.id);
      result.shelves++;
    }

    const viewersOf = (libraryId: number): UserRecord[] => index.users.filter(u => canSeeLibraryId(u, libraryId));
    for (const b of index.books) {
      for (const shelfId of b.shelves ?? []) {
        if (shelfIds.has(shelfId)) db.run('INSERT OR IGNORE INTO shelf_books (shelf_id, book_id) VALUES (?, ?)', shelfId, b.id);
      }
      const hasState = (b.readStatus && b.readStatus !== 'UNSET') || b.personalRating != null || b.pdfProgress || b.lastReadTime || b.dateFinished;
      if (hasState) {
        for (const u of viewersOf(b.libraryId)) {
          db.run(
            `INSERT INTO user_books (user_id, book_id, read_status, read_status_modified_time, date_finished, personal_rating, progress_page, progress_pct, last_read_time)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            u.id, b.id, b.readStatus ?? 'UNSET', b.readStatusModifiedTime, b.dateFinished, b.personalRating, b.pdfProgress?.page, b.pdfProgress?.percentage, b.lastReadTime
          );
        }
      }
      const sidecar = sidecars.get(b.id);
      if (sidecar) {
        for (const u of viewersOf(b.libraryId)) {
          db.run('INSERT INTO annotation_sets (user_id, book_id, updated_at, page_count, annotations) VALUES (?, ?, ?, ?, ?)', u.id, b.id, sidecar.updatedAt, sidecar.pageCount, JSON.stringify(sidecar.annotations));
          for (const h of sidecar.highlights ?? []) {
            db.run('INSERT OR REPLACE INTO annotation_highlights (user_id, book_id, id, kind, page, text, comment, color, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', u.id, b.id, h.id, h.kind, h.page, h.text ?? '', h.comment ?? '', h.color, h.createdAt);
          }
          result.annotationSets++;
        }
      }
    }

    const bookExists = (id: number | undefined) => id !== undefined && index.books.some(b => b.id === id);
    for (const [userId, docs] of perUser) {
      // Old note ids were only unique per user; map them so quotes still point at their note.
      const noteIdMap = new Map<number, number>();
      for (const n of docs.notes?.items ?? []) {
        if (!bookExists(n.bookId)) continue;
        const r = db.run(
          `INSERT INTO notes (user_id, book_id, type, quote, text, color, location, chapter, percentage, source_annotation_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          userId, n.bookId, n.type, n.quote ?? '', n.text ?? '', n.color ?? 'yellow', n.location, n.chapter, n.percentage, n.source?.annotationId, n.createdAt, n.updatedAt
        );
        noteIdMap.set(n.id, r.id);
        result.notes++;
      }
      for (const key of docs.notes?.dismissed ?? []) {
        const m = key.match(/^pdf:(\d+):(.+)$/);
        if (m) db.run('INSERT OR IGNORE INTO dismissed_imports (user_id, book_id, annotation_id) VALUES (?, ?, ?)', userId, Number(m[1]), m[2]);
      }
      for (const q of docs.quotes?.items ?? []) {
        db.run(
          `INSERT INTO quotes (user_id, text, author, source, book_id, location, tags, favorite, origin, note_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          userId, q.text, q.author ?? '', q.source ?? '', bookExists(q.bookId) ? q.bookId : null, q.location, JSON.stringify(q.tags ?? []), q.favorite ?? false,
          q.origin ?? 'manual', q.noteId !== undefined ? noteIdMap.get(q.noteId) : null, q.createdAt, q.updatedAt
        );
        result.quotes++;
      }
      for (const { entry, extra } of docs.days) {
        notebook.save(db, userId, entry, extra);
        result.notebookDays++;
      }
      for (const [date, day] of Object.entries(docs.activity?.days ?? {})) {
        for (const [bookId, a] of Object.entries(day.books ?? {})) {
          db.run('INSERT OR REPLACE INTO reading_activity (user_id, date, book_id, seconds, start_pct, end_pct) VALUES (?, ?, ?, ?, ?, ?)', userId, date, Number(bookId), a.seconds, a.startPct, a.endPct);
        }
        result.activityDays++;
      }
      if (docs.activity?.last) {
        db.run('INSERT OR REPLACE INTO reading_cursor (user_id, book_id, at) VALUES (?, ?, ?)', userId, docs.activity.last.bookId, docs.activity.last.at);
      }
    }

    db.run('INSERT INTO meta (key, value) VALUES (?, ?)', META_KEY, JSON.stringify({ at: new Date().toISOString(), ...result }));
  });

  return result;
}
