import { Hono } from 'hono';
import { AppEnv } from '../context';
import { MAX_SIDECAR_BYTES, cleanHighlight, type SidecarHighlight } from '../annotations';
import { annotations, books, notes } from '../../db';
import { BookRecord, HttpError } from '../types';

export function registerAnnotationRoutes(app: Hono<AppEnv>): void {
  const accessible = (c: { get: (k: 'user' | 'db') => any }, id: number): BookRecord => {
    const record = books.raw(c.get('db'), id);
    if (!record || !books.canAccess(c.get('db'), c.get('user'), record)) throw new HttpError(404, 'Book not found');
    return record;
  };

  // The signed-in reader's own annotations for a book.
  app.get('/api/v1/books/:id/annotations', c => {
    const record = accessible(c, Number(c.req.param('id')));
    return c.json(annotations.get(c.get('db'), c.get('user').id, record.id, record.fileName));
  });

  /**
   * Save the reader's annotations. `baseUpdatedAt` is the version the client
   * last loaded/saved; if it has moved on (another device saved) the write is
   * refused with 409 and the current copy, so nothing is lost silently.
   */
  app.put('/api/v1/books/:id/annotations', async c => {
    const record = accessible(c, Number(c.req.param('id')));
    const text = await c.req.text();
    if (text.length > MAX_SIDECAR_BYTES) throw new HttpError(413, 'Annotations are too large to save');
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text);
    } catch {
      throw new HttpError(400, 'Body must be JSON');
    }
    if (!Array.isArray(body.annotations)) throw new HttpError(400, 'annotations must be an array');
    const highlights = (Array.isArray(body.highlights) ? body.highlights : [])
      .map(cleanHighlight)
      .filter((h): h is SidecarHighlight => h !== null);

    const result = annotations.save(c.get('db'), c.get('user').id, record.id, record.fileName, {
      base: typeof body.baseUpdatedAt === 'string' ? body.baseUpdatedAt : null,
      pageCount: Number.isInteger(body.pageCount) && (body.pageCount as number) > 0 ? (body.pageCount as number) : undefined,
      annotations: body.annotations,
      highlights
    });
    if (!result.ok) return c.json({ message: 'These annotations changed on another device', current: result.current }, 409);
    return c.json(result.saved);
  });

  /**
   * Turn PDF highlights/notes into entries on the Notes page. Idempotent: each
   * annotation is imported once, and notes the reader deleted stay deleted.
   */
  app.post('/api/v1/notes/import-annotations', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const bookIds =
      body.bookId !== undefined
        ? [accessible(c, Number(body.bookId)).id]
        : annotations.bookIdsWithHighlights(db, user.id).filter(id => books.accessibleIds(db, user).has(id));
    return c.json({ ...notes.importFromAnnotations(db, user.id, bookIds), books: bookIds.length });
  });
}
