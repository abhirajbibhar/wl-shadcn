import type { Db } from './sqlite';
import {
  HttpError,
  type BookRecord,
  type LibraryRecord,
  type Metadata,
  type PageProgress,
  type ReadStatus,
  type ShelfRecord,
  type UserRecord
} from '../api/types';
import { canSeeLibraryId } from './accounts';

/* -------------------------------- libraries -------------------------------- */

interface LibraryRow {
  id: number;
  name: string;
  icon: string | null;
  icon_type: string | null;
  created_on: string;
}
const toLibrary = (r: LibraryRow): LibraryRecord => ({
  id: r.id,
  name: r.name,
  icon: r.icon,
  iconType: r.icon_type as LibraryRecord['iconType'],
  createdOn: r.created_on
});

export const libraries = {
  list: (db: Db): LibraryRecord[] => db.all<LibraryRow>('SELECT * FROM libraries ORDER BY id').map(toLibrary),

  byId(db: Db, id: number): LibraryRecord | undefined {
    const r = db.get<LibraryRow>('SELECT * FROM libraries WHERE id = ?', id);
    return r && toLibrary(r);
  },

  bookCount: (db: Db, id: number): number =>
    db.get<{ n: number }>('SELECT COUNT(*) AS n FROM books WHERE library_id = ?', id)!.n,

  bookCounts(db: Db): Map<number, number> {
    return new Map(db.all<{ library_id: number; n: number }>('SELECT library_id, COUNT(*) AS n FROM books GROUP BY library_id').map(r => [r.library_id, r.n]));
  },

  create(db: Db, input: { id?: number; name: string; icon?: string | null; iconType?: string | null; createdOn?: string }): LibraryRecord {
    try {
      const { id } = db.run(
        'INSERT INTO libraries (id, name, icon, icon_type, created_on) VALUES (?, ?, ?, ?, ?)',
        input.id,
        input.name,
        input.icon ?? null,
        input.iconType ?? null,
        input.createdOn ?? new Date().toISOString()
      );
      return libraries.byId(db, id)!;
    } catch (error) {
      if (error instanceof Error && /UNIQUE/i.test(error.message)) {
        throw new HttpError(409, 'A library with this name already exists');
      }
      throw error;
    }
  },

  update(db: Db, id: number, patch: { name?: string; icon?: string | null; iconType?: string | null }): LibraryRecord {
    const lib = libraries.byId(db, id);
    if (!lib) throw new HttpError(404, 'Library not found');
    db.run(
      'UPDATE libraries SET name = ?, icon = ?, icon_type = ? WHERE id = ?',
      patch.name ?? lib.name,
      patch.icon === undefined ? lib.icon : patch.icon,
      patch.iconType === undefined ? lib.iconType : patch.iconType,
      id
    );
    return libraries.byId(db, id)!;
  },

  /** Deletes the library and its books (cascade). Returns the books so their files can be removed. */
  remove(db: Db, id: number): BookRow[] {
    return db.tx(() => {
      if (!libraries.byId(db, id)) throw new HttpError(404, 'Library not found');
      const removed = db.all<BookRow>('SELECT * FROM books WHERE library_id = ?', id);
      db.run('DELETE FROM libraries WHERE id = ?', id);
      // Drop the library from any user's explicit library list.
      for (const u of db.all<{ id: number; assigned_library_ids: string }>('SELECT id, assigned_library_ids FROM users WHERE assigned_library_ids IS NOT NULL')) {
        const ids = (JSON.parse(u.assigned_library_ids) as number[]).filter(x => x !== id);
        db.run('UPDATE users SET assigned_library_ids = ? WHERE id = ?', JSON.stringify(ids), u.id);
      }
      return removed;
    });
  }
};

/* ---------------------------------- shelves ---------------------------------- */

interface ShelfRow {
  id: number;
  user_id: number;
  name: string;
  icon: string | null;
  icon_type: string | null;
  public_shelf: number;
  created_on: string;
}
const toShelf = (r: ShelfRow): ShelfRecord => ({
  id: r.id,
  name: r.name,
  icon: r.icon,
  iconType: r.icon_type as ShelfRecord['iconType'],
  userId: r.user_id,
  publicShelf: r.public_shelf === 1,
  createdOn: r.created_on
});

export const shelves = {
  /** Shelves this user may see: their own, public ones, or all for an admin. */
  listFor(db: Db, user: UserRecord): ShelfRecord[] {
    const rows = user.permissions.admin
      ? db.all<ShelfRow>('SELECT * FROM shelves ORDER BY id')
      : db.all<ShelfRow>('SELECT * FROM shelves WHERE user_id = ? OR public_shelf = 1 ORDER BY id', user.id);
    return rows.map(toShelf);
  },

  byId(db: Db, id: number): ShelfRecord | undefined {
    const r = db.get<ShelfRow>('SELECT * FROM shelves WHERE id = ?', id);
    return r && toShelf(r);
  },

  bookCount: (db: Db, id: number): number =>
    db.get<{ n: number }>('SELECT COUNT(*) AS n FROM shelf_books WHERE shelf_id = ?', id)!.n,

  bookCounts(db: Db): Map<number, number> {
    return new Map(db.all<{ shelf_id: number; n: number }>('SELECT shelf_id, COUNT(*) AS n FROM shelf_books GROUP BY shelf_id').map(r => [r.shelf_id, r.n]));
  },

  create(db: Db, input: { id?: number; userId: number; name: string; icon?: string | null; iconType?: string | null; publicShelf?: boolean; createdOn?: string }): ShelfRecord {
    const { id } = db.run(
      'INSERT INTO shelves (id, user_id, name, icon, icon_type, public_shelf, created_on) VALUES (?, ?, ?, ?, ?, ?, ?)',
      input.id,
      input.userId,
      input.name,
      input.icon ?? null,
      input.iconType ?? null,
      input.publicShelf ?? false,
      input.createdOn ?? new Date().toISOString()
    );
    return shelves.byId(db, id)!;
  },

  update(db: Db, id: number, patch: { name?: string; icon?: string | null; iconType?: string | null; publicShelf?: boolean }): ShelfRecord {
    const s = shelves.byId(db, id)!;
    db.run(
      'UPDATE shelves SET name = ?, icon = ?, icon_type = ?, public_shelf = ? WHERE id = ?',
      patch.name ?? s.name,
      patch.icon === undefined ? s.icon : patch.icon,
      patch.iconType === undefined ? s.iconType : patch.iconType,
      patch.publicShelf ?? s.publicShelf ?? false,
      id
    );
    return shelves.byId(db, id)!;
  },

  remove: (db: Db, id: number): void => {
    db.run('DELETE FROM shelves WHERE id = ?', id);
  },

  /** Add and remove a set of books to/from shelves in one go. */
  assign(db: Db, bookIds: number[], toAssign: number[], toUnassign: number[]): void {
    db.tx(() => {
      for (const bookId of bookIds) {
        for (const shelfId of toUnassign) db.run('DELETE FROM shelf_books WHERE shelf_id = ? AND book_id = ?', shelfId, bookId);
        for (const shelfId of toAssign) db.run('INSERT OR IGNORE INTO shelf_books (shelf_id, book_id) VALUES (?, ?)', shelfId, bookId);
      }
    });
  }
};

/* ----------------------------------- books ----------------------------------- */

export interface BookRow {
  id: number;
  library_id: number;
  added_on: string;
  file_name: string;
  file_key: string | null;
  file_size_kb: number | null;
  book_type: string;
  metadata: string;
  cover_ext: string | null;
  cover_updated_on: string | null;
  // joined from user_books (null when the user has no state for the book yet)
  read_status?: string | null;
  read_status_modified_time?: string | null;
  date_finished?: string | null;
  personal_rating?: number | null;
  progress_page?: number | null;
  progress_pct?: number | null;
  last_read_time?: string | null;
  annotation_count?: number | null;
}

function toBook(r: BookRow, shelfIds: number[] = []): BookRecord {
  const book: BookRecord = {
    id: r.id,
    libraryId: r.library_id,
    addedOn: r.added_on,
    fileName: r.file_name,
    fileKey: r.file_key ?? undefined,
    fileSizeKb: r.file_size_kb ?? undefined,
    bookType: r.book_type as BookRecord['bookType'],
    metadata: JSON.parse(r.metadata) as Metadata,
    shelves: shelfIds,
    readStatus: (r.read_status ?? 'UNSET') as ReadStatus,
    readStatusModifiedTime: r.read_status_modified_time ?? undefined,
    dateFinished: r.date_finished ?? undefined,
    personalRating: r.personal_rating ?? undefined,
    lastReadTime: r.last_read_time ?? undefined,
    coverUpdatedOn: r.cover_updated_on ?? undefined,
    coverExt: r.cover_ext ?? undefined,
    annotationCount: r.annotation_count || undefined
  };
  if (r.progress_page != null) {
    book.pdfProgress = { page: r.progress_page, percentage: r.progress_pct ?? 0 };
  }
  return book;
}

const PERSONAL_SELECT = `
  SELECT b.*, ub.read_status, ub.read_status_modified_time, ub.date_finished, ub.personal_rating,
         ub.progress_page, ub.progress_pct, ub.last_read_time,
         (SELECT COUNT(*) FROM annotation_highlights h WHERE h.user_id = ? AND h.book_id = b.id) AS annotation_count
  FROM books b
  LEFT JOIN user_books ub ON ub.book_id = b.id AND ub.user_id = ?`;

/** book id -> ids of the shelves `user` may see that hold it. */
function shelfMap(db: Db, user: UserRecord): Map<number, number[]> {
  const rows = user.permissions.admin
    ? db.all<{ book_id: number; shelf_id: number }>('SELECT book_id, shelf_id FROM shelf_books')
    : db.all<{ book_id: number; shelf_id: number }>(
        `SELECT sb.book_id, sb.shelf_id FROM shelf_books sb JOIN shelves s ON s.id = sb.shelf_id
         WHERE s.user_id = ? OR s.public_shelf = 1`,
        user.id
      );
  const map = new Map<number, number[]>();
  for (const r of rows) map.set(r.book_id, [...(map.get(r.book_id) ?? []), r.shelf_id]);
  return map;
}

export const books = {
  /** Every book in the libraries `user` can see, with that user's own progress and status. */
  listFor(db: Db, user: UserRecord): BookRecord[] {
    const shelvesOf = shelfMap(db, user);
    return db
      .all<BookRow>(`${PERSONAL_SELECT} ORDER BY b.id`, user.id, user.id)
      .filter(r => canSeeLibraryId(user, r.library_id))
      .map(r => toBook(r, shelvesOf.get(r.id) ?? []));
  },

  /** One book with `user`'s state, or undefined. Does NOT check access; see canAccess. */
  forUser(db: Db, user: UserRecord, id: number): BookRecord | undefined {
    const r = db.get<BookRow>(`${PERSONAL_SELECT} WHERE b.id = ?`, user.id, user.id, id);
    return r && toBook(r, shelfMap(db, user).get(id) ?? []);
  },

  /** The shared record only (no personal state). */
  raw(db: Db, id: number): BookRecord | undefined {
    const r = db.get<BookRow>('SELECT * FROM books WHERE id = ?', id);
    return r && toBook(r);
  },

  /** A book is readable if it is in one of the user's libraries, or in a room they belong to. */
  canAccess(db: Db, user: UserRecord, book: { id: number; libraryId: number }): boolean {
    return canSeeLibraryId(user, book.libraryId) || books.inRoom(db, user.id, book.id);
  },

  /** Ids of every book this user may open: their libraries plus books from rooms they belong to. */
  accessibleIds(db: Db, user: UserRecord): Set<number> {
    const ids = new Set(db.all<{ id: number; library_id: number }>('SELECT id, library_id FROM books').filter(b => canSeeLibraryId(user, b.library_id)).map(b => b.id));
    for (const r of db.all<{ book_id: number }>('SELECT r.book_id FROM rooms r JOIN room_members m ON m.room_id = r.id WHERE m.user_id = ?', user.id)) ids.add(r.book_id);
    return ids;
  },

  /** True when the user belongs to a reading room for this book. */
  inRoom: (db: Db, userId: number, bookId: number): boolean =>
    !!db.get('SELECT 1 FROM rooms r JOIN room_members m ON m.room_id = r.id WHERE r.book_id = ? AND m.user_id = ?', bookId, userId),

  /** Insert a book. `fileKeyFor` runs once the id is known, so the key can contain it. */
  create(
    db: Db,
    input: {
      id?: number;
      libraryId: number;
      fileName: string;
      fileSizeKb?: number;
      metadata: Metadata;
      coverExt?: string;
      addedOn?: string;
      fileKey?: string;
      coverUpdatedOn?: string;
      bookType?: string;
    },
    fileKeyFor?: (id: number) => string
  ): BookRecord {
    return db.tx(() => {
      const addedOn = input.addedOn ?? new Date().toISOString();
      const { id } = db.run(
        `INSERT INTO books (id, library_id, added_on, file_name, file_key, file_size_kb, book_type, metadata, cover_ext, cover_updated_on)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        input.id,
        input.libraryId,
        addedOn,
        input.fileName,
        input.fileKey,
        input.fileSizeKb,
        input.bookType ?? 'PDF',
        JSON.stringify(input.metadata),
        input.coverExt,
        input.coverExt ? (input.coverUpdatedOn ?? addedOn) : input.coverUpdatedOn
      );
      if (fileKeyFor) db.run('UPDATE books SET file_key = ? WHERE id = ?', fileKeyFor(id), id);
      return books.raw(db, id)!;
    });
  },

  setMetadata: (db: Db, id: number, metadata: Metadata): void => {
    db.run('UPDATE books SET metadata = ? WHERE id = ?', JSON.stringify(metadata), id);
  },

  setCover: (db: Db, id: number, ext: string, updatedOn: string): void => {
    db.run('UPDATE books SET cover_ext = ?, cover_updated_on = ? WHERE id = ?', ext, updatedOn, id);
  },

  /** Remove books (their notes, progress, shelves and rooms go with them). */
  remove(db: Db, ids: number[]): void {
    db.tx(() => {
      for (const id of ids) db.run('DELETE FROM books WHERE id = ?', id);
    });
  },

  all: (db: Db): BookRecord[] => db.all<BookRow>('SELECT * FROM books ORDER BY id').map(r => toBook(r)),

  /* ---- per-user state ---- */

  setStatus(db: Db, userId: number, bookId: number, status: ReadStatus, now: string): { readStatusModifiedTime: string; dateFinished?: string } {
    return db.tx(() => {
      const prev = db.get<{ date_finished: string | null }>('SELECT date_finished FROM user_books WHERE user_id = ? AND book_id = ?', userId, bookId);
      let finished = prev?.date_finished ?? null;
      if (status === 'READ') finished = finished ?? now;
      else if (status === 'UNREAD' || status === 'UNSET') finished = null;
      db.run(
        `INSERT INTO user_books (user_id, book_id, read_status, read_status_modified_time, date_finished)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (user_id, book_id) DO UPDATE SET read_status = excluded.read_status,
           read_status_modified_time = excluded.read_status_modified_time, date_finished = excluded.date_finished`,
        userId, bookId, status, now, finished
      );
      return { readStatusModifiedTime: now, dateFinished: finished ?? undefined };
    });
  },

  setRating(db: Db, userId: number, bookId: number, rating: number | null): void {
    db.run(
      `INSERT INTO user_books (user_id, book_id, personal_rating) VALUES (?, ?, ?)
       ON CONFLICT (user_id, book_id) DO UPDATE SET personal_rating = excluded.personal_rating`,
      userId, bookId, rating
    );
  },

  saveProgress(db: Db, userId: number, bookId: number, progress: PageProgress, now: string): void {
    db.run(
      `INSERT INTO user_books (user_id, book_id, progress_page, progress_pct, last_read_time) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, book_id) DO UPDATE SET progress_page = excluded.progress_page,
         progress_pct = excluded.progress_pct, last_read_time = excluded.last_read_time`,
      userId, bookId, progress.page, progress.percentage, now
    );
  }
};
