import { Hono } from 'hono';
import { hasPermission, requirePermission } from '../auth';
import { AppEnv, canSeeLibrary } from '../context';
import { activity, books, libraries, shelves, type Db } from '../../db';
import { BookDto, toBookDto } from '../dto';
import { bookStorageKeys, coverKey, fileKey, resolveFileKey } from '../store';
import { resolveTimeZone } from '../userData';
import {
  BOOK_EXTENSIONS,
  BookRecord,
  HttpError,
  Metadata,
  PageProgress,
  READ_STATUSES,
  ReadStatus,
  UserRecord
} from '../types';

const EXT_OF = (fileName: string) => (fileName.split('.').pop() ?? '').toLowerCase();

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf'
};

const COVER_EXT_PREFERENCE = ['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif'];

const METADATA_STRING_KEYS = [
  'title',
  'subtitle',
  'description',
  'seriesName',
  'publisher',
  'publishedDate',
  'isbn13',
  'isbn10',
  'language'
] as const;

const METADATA_STRING_ARRAY_KEYS = ['authors', 'categories', 'tags', 'moods'] as const;

const METADATA_NUMBER_KEYS = ['seriesNumber', 'seriesTotal', 'pageCount'] as const;

function pickMetadata(input: Record<string, unknown> | undefined | null): Metadata {
  if (!input || typeof input !== 'object') return {};
  const metadata: Metadata = {};
  for (const key of METADATA_STRING_KEYS) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) metadata[key] = value.trim();
  }
  for (const key of METADATA_STRING_ARRAY_KEYS) {
    const value = input[key];
    if (Array.isArray(value)) {
      const items = value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
      if (items.length > 0) metadata[key] = items;
    }
  }
  for (const key of METADATA_NUMBER_KEYS) {
    const value = input[key];
    if (typeof value === 'number' && Number.isFinite(value)) metadata[key] = value;
    else if (value === null) metadata[key] = null;
  }
  return metadata;
}

function asFile(value: File | string | null): File | null {
  return value && typeof value === 'object' && 'name' in value ? value : null;
}

/** A book as the API shows it to `user`: their own progress, status, rating and visible shelves. */
function buildBook(db: Db, user: UserRecord, record: BookRecord): BookDto {
  const libraryName = libraries.byId(db, record.libraryId)?.name ?? 'Unknown';
  const visible = new Map(shelves.listFor(db, user).map(s => [s.id, s]));
  return toBookDto(
    record,
    libraryName,
    record.shelves.map(id => visible.get(id)).filter((s): s is NonNullable<typeof s> => !!s)
  );
}

function clampPercentage(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new HttpError(400, `${field}.percentage must be a number`);
  }
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

function normalizePageProgress(value: unknown, field: string): PageProgress | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object') throw new HttpError(400, `${field} must be an object`);
  const input = value as Record<string, unknown>;
  if (typeof input.page !== 'number' || !Number.isInteger(input.page) || input.page < 1) {
    throw new HttpError(400, `${field}.page must be a positive integer`);
  }
  return { page: input.page, percentage: clampPercentage(input.percentage, field) };
}

export function registerBookRoutes(app: Hono<AppEnv>): void {
  app.get('/api/v1/books', c => {
    const db = c.get('db');
    const user = c.get('user');
    const visibleShelves = new Map(shelves.listFor(db, user).map(s => [s.id, s]));
    const names = new Map(libraries.list(db).map(l => [l.id, l.name]));
    return c.json(
      books.listFor(db, user).map(record =>
        toBookDto(record, names.get(record.libraryId) ?? 'Unknown', record.shelves.map(id => visibleShelves.get(id)).filter((s): s is NonNullable<typeof s> => !!s))
      )
    );
  });

  app.get('/api/v1/books/:id', c => {
    const db = c.get('db');
    const user = c.get('user');
    const record = books.forUser(db, user, Number(c.req.param('id')));
    // A reader in a room for this book may open it even without library access.
    if (!record || !books.canAccess(db, user, record)) throw new HttpError(404, 'Book not found');
    return c.json(buildBook(db, user, record));
  });

  app.patch('/api/v1/books/:id', async c => {
    const db = c.get('db');
    const user = c.get('user');
    requirePermission(user, 'canEditMetadata');
    const id = Number(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));

    const record = books.raw(db, id);
    if (!record || !canSeeLibrary(user, record.libraryId)) throw new HttpError(404, 'Book not found');
    const metadata: Metadata = { ...record.metadata };
    for (const key of METADATA_STRING_KEYS) {
      if (key in body) {
        const value = body[key];
        metadata[key] = typeof value === 'string' && value.trim() ? value.trim() : undefined;
      }
    }
    for (const key of METADATA_STRING_ARRAY_KEYS) {
      if (key in body) {
        const value = body[key];
        metadata[key] = Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : undefined;
      }
    }
    for (const key of METADATA_NUMBER_KEYS) {
      if (key in body) {
        const value = body[key];
        metadata[key] = typeof value === 'number' && Number.isFinite(value) ? value : value === null ? null : undefined;
      }
    }
    books.setMetadata(db, id, metadata);
    return c.json(buildBook(db, user, books.forUser(db, user, id)!));
  });

  app.post('/api/v1/books/status', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const bookIds: number[] = Array.isArray(body.bookIds) ? body.bookIds.map(Number) : [];
    const status = body.status as ReadStatus;
    if (bookIds.length === 0) throw new HttpError(400, 'bookIds is required');
    if (!READ_STATUSES.includes(status)) throw new HttpError(400, 'status is not valid');

    const now = new Date().toISOString();
    const results = db.tx(() => {
      const out: { bookId: number; readStatus: ReadStatus; readStatusModifiedTime: string; dateFinished?: string }[] = [];
      for (const id of bookIds) {
        const record = books.raw(db, id);
        if (!record || !books.canAccess(db, user, record)) continue;
        const r = books.setStatus(db, user.id, id, status, now);
        out.push({ bookId: id, readStatus: status, ...r });
      }
      return out;
    });
    return c.json(results);
  });

  app.put('/api/v1/books/personal-rating', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const ids: number[] = Array.isArray(body.ids) ? body.ids.map(Number) : [];
    const rating = body.rating === null ? null : Number(body.rating);
    if (ids.length === 0) throw new HttpError(400, 'ids is required');
    if (rating !== null && (!Number.isInteger(rating) || rating < 0 || rating > 10)) {
      throw new HttpError(400, 'rating must be an integer between 0 and 10');
    }
    const results = db.tx(() => {
      const out: { bookId: number; personalRating: number | null }[] = [];
      for (const id of ids) {
        const record = books.raw(db, id);
        if (!record || !books.canAccess(db, user, record)) continue;
        books.setRating(db, user.id, id, rating);
        out.push({ bookId: id, personalRating: rating });
      }
      return out;
    });
    return c.json(results);
  });

  /**
   * Persist the signed-in reader's progress for one book. It is personal to
   * them (other readers keep their own), so no edit permission is needed.
   */
  app.post('/api/v1/books/progress', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const bookId = Number(body.bookId);
    if (!Number.isInteger(bookId)) throw new HttpError(400, 'bookId is required');
    const pdfProgress = normalizePageProgress(body.pdfProgress, 'pdfProgress');
    if (!pdfProgress) throw new HttpError(400, 'pdfProgress is required');

    const record = books.raw(db, bookId);
    if (!record || !books.canAccess(db, user, record)) throw new HttpError(404, 'Book not found');
    books.saveProgress(db, user.id, bookId, pdfProgress, new Date().toISOString());

    // Feed the reading-streak calendar. Never let a journal failure lose the progress save.
    try {
      const timeZone = resolveTimeZone(c.req.header('X-Timezone'), (c.req.raw as { cf?: { timezone?: string } }).cf?.timezone);
      activity.record(db, user.id, bookId, pdfProgress.percentage, timeZone);
    } catch (error) {
      console.error('Could not record reading activity:', error);
    }
    return c.json(buildBook(db, user, books.forUser(db, user, bookId)!));
  });

  app.post('/api/v1/books/shelves', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const bookIds: number[] = Array.isArray(body.bookIds) ? body.bookIds.map(Number) : [];
    const toAssign: number[] = Array.isArray(body.shelvesToAssign) ? body.shelvesToAssign.map(Number) : [];
    const toUnassign: number[] = Array.isArray(body.shelvesToUnassign) ? body.shelvesToUnassign.map(Number) : [];
    if (bookIds.length === 0) throw new HttpError(400, 'bookIds is required');

    for (const shelfId of toAssign) {
      const shelf = shelves.byId(db, shelfId);
      if (!shelf) throw new HttpError(404, `Shelf ${shelfId} not found`);
      if (shelf.userId !== user.id && !user.permissions.admin && !shelf.publicShelf) {
        throw new HttpError(403, `You cannot assign books to shelf ${shelfId}`);
      }
    }
    const allowed = bookIds.filter(id => {
      const record = books.raw(db, id);
      return record && canSeeLibrary(user, record.libraryId);
    });
    shelves.assign(db, allowed, toAssign, toUnassign);
    return c.json(allowed.map(id => buildBook(db, user, books.forUser(db, user, id)!)));
  });

  app.delete('/api/v1/books', async c => {
    const db = c.get('db');
    const user = c.get('user');
    requirePermission(user, 'canDeleteBook');
    const ids = (c.req.query('ids') ?? '')
      .split(',')
      .map(s => Number(s.trim()))
      .filter(n => Number.isInteger(n));
    if (ids.length === 0) throw new HttpError(400, 'ids query parameter is required');

    const doomed = ids.map(id => books.raw(db, id)).filter((r): r is BookRecord => !!r && canSeeLibrary(user, r.libraryId));
    books.remove(db, doomed.map(r => r.id));
    const keys = doomed.flatMap(r => bookStorageKeys(r));
    if (keys.length > 0) await c.env.Library.delete(keys);
    return c.json({ deleted: ids, failedFileDeletions: [] });
  });

  app.get('/api/v1/books/:id/file', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const record = books.raw(db, Number(c.req.param('id')));
    if (!record || !books.canAccess(db, user, record)) throw new HttpError(404, 'Book not found');
    // Reading in a room is reading, not downloading: room members may stream the book
    // even without the library download permission.
    const viaLibrary = canSeeLibrary(user, record.libraryId) && hasPermission(user, 'canDownload');
    if (!viaLibrary && !books.inRoom(db, user.id, record.id)) {
      throw new HttpError(403, 'You do not have permission to download books');
    }

    const key = resolveFileKey(record);
    const rangeHeader = c.req.header('Range');
    let range: R2Range | undefined;
    const match = rangeHeader?.match(/^bytes=(\d*)-(\d*)$/);
    if (match) {
      if (match[1] === '' && match[2] !== '') {
        range = { suffix: Number(match[2]) };
      } else if (match[1] !== '') {
        const start = Number(match[1]);
        const end = match[2] === '' ? undefined : Number(match[2]);
        range = end === undefined ? { offset: start } : { offset: start, length: end - start + 1 };
      }
    }

    const object = range ? await c.env.Library.get(key, { range }) : await c.env.Library.get(key);
    if (!object) throw new HttpError(404, 'File not found');

    const headers = new Headers({
      'Content-Type': object.httpMetadata?.contentType ?? MIME_BY_EXT[EXT_OF(record.fileName)] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(record.fileName)}`,
      'Cache-Control': 'private, max-age=3600'
    });

    const body: ReadableStream = object.body;
    const total = object.size;
    let status = 200;
    // Only a client-requested range makes this a partial response; the file store
    // fills in `range` for full reads too, so gate on the parsed header.
    if (range && object.range && 'offset' in object.range) {
      const offset = object.range.offset ?? 0;
      const length = object.range.length ?? total - offset;
      status = 206;
      headers.set('Content-Length', String(length));
      headers.set('Content-Range', `bytes ${offset}-${offset + length - 1}/${total}`);
    } else {
      headers.set('Content-Length', String(total));
    }
    return new Response(body, { status, headers });
  });

  /**
   * Re-link covers that exist in the file store but are missing (or point at the
   * wrong extension) in the database. Covers live at `files/<bookId>/cover.<ext>`;
   * this lists them once and fixes every record that disagrees.
   */
  app.post('/api/v1/books/covers/rescan', async c => {
    requirePermission(c.get('user'), 'canManageLibrary');
    const db = c.get('db');

    const found = new Map<number, { ext: string; uploaded: string }[]>();
    let cursor: string | undefined;
    do {
      const page: R2Objects = await c.env.Library.list({ prefix: 'files/', cursor });
      for (const object of page.objects) {
        const match = object.key.match(/^files\/(\d+)\/cover\.([A-Za-z0-9]+)$/);
        if (!match) continue;
        const id = Number(match[1]);
        const list = found.get(id) ?? [];
        list.push({ ext: match[2].toLowerCase(), uploaded: new Date(object.uploaded).toISOString() });
        found.set(id, list);
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);

    const fixedIds = db.tx(() => {
      const fixed: number[] = [];
      for (const record of books.all(db)) {
        const candidates = found.get(record.id);
        if (!candidates || candidates.length === 0) continue;
        // Keep the recorded cover when it is really there.
        if (record.coverExt && candidates.some(x => x.ext === record.coverExt)) continue;
        const pick = COVER_EXT_PREFERENCE.map(ext => candidates.find(x => x.ext === ext)).find(Boolean) ?? candidates[0];
        books.setCover(db, record.id, pick.ext, record.coverUpdatedOn ?? pick.uploaded);
        fixed.push(record.id);
      }
      return fixed;
    });
    return c.json({ covers: found.size, fixed: fixedIds.length, fixedIds });
  });

  app.get('/api/v1/books/:id/cover', async c => {
    const db = c.get('db');
    const record = books.raw(db, Number(c.req.param('id')));
    if (!record || !books.canAccess(db, c.get('user'), record)) throw new HttpError(404, 'Book not found');

    const object = await c.env.Library.get(coverKey(record.id, record.coverExt ?? 'jpg'));
    if (!object) throw new HttpError(404, 'Cover not found');
    return new Response(object.body, {
      headers: {
        'Content-Type': object.httpMetadata?.contentType ?? 'image/jpeg',
        // The URL is versioned by ?t=<coverUpdatedOn>, so a re-upload gets a brand-new URL.
        'Cache-Control': 'public, max-age=31536000, immutable'
      }
    });
  });

  app.post('/api/v1/files/upload', async c => {
    const db = c.get('db');
    const user = c.get('user');
    requirePermission(user, 'canUpload');

    const form = await c.req.formData().catch(() => null);
    if (!form) throw new HttpError(400, 'Expected multipart form data');
    const file = asFile(form.get('file'));
    if (!file) throw new HttpError(400, 'file is required');

    const libraryId = Number(form.get('libraryId'));
    const cover = asFile(form.get('cover'));
    const metadataRaw = form.get('metadata');
    let metadata: Metadata = {};
    if (typeof metadataRaw === 'string' && metadataRaw.trim()) {
      try {
        metadata = pickMetadata(JSON.parse(metadataRaw));
      } catch {
        throw new HttpError(400, 'metadata is not valid JSON');
      }
    }

    const ext = EXT_OF(file.name);
    const bookType = BOOK_EXTENSIONS[ext];
    if (!bookType) {
      throw new HttpError(400, `Unsupported file type .${ext}. Supported: ${Object.keys(BOOK_EXTENSIONS).join(', ')}`);
    }
    if (!libraries.byId(db, libraryId) || !canSeeLibrary(user, libraryId)) throw new HttpError(404, 'Library not found');
    if (!metadata.title) metadata = { ...metadata, title: file.name.replace(/\.[^.]+$/, '') };

    // Record the book first (the id is needed for the file key), then store the
    // bytes. If storing fails the record is removed again, so the database never
    // points at files that do not exist.
    const created = books.create(
      db,
      {
        libraryId,
        fileName: file.name,
        fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
        metadata,
        coverExt: cover ? EXT_OF(cover.name) || 'jpg' : undefined
      },
      id => fileKey(id, file.name)
    );

    const payloadKey = created.fileKey!;
    const newCoverKey = created.coverExt ? coverKey(created.id, created.coverExt) : undefined;
    try {
      await c.env.Library.put(payloadKey, file, { httpMetadata: { contentType: file.type || MIME_BY_EXT[ext] } });
      if (cover && newCoverKey) {
        await c.env.Library.put(newCoverKey, cover, {
          httpMetadata: { contentType: cover.type || `image/${created.coverExt === 'jpg' || created.coverExt === 'jpeg' ? 'jpeg' : created.coverExt}` }
        });
      }
    } catch (error) {
      books.remove(db, [created.id]);
      await c.env.Library.delete([payloadKey, ...(newCoverKey ? [newCoverKey] : [])]).catch(() => undefined);
      throw error;
    }
    return c.json(buildBook(db, user, books.forUser(db, user, created.id)!), 201);
  });
}
