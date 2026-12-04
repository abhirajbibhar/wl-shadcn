import { Hono } from 'hono';
import { AppEnv } from '../context';
import { toCsv } from '../csv';
import { books, notes, quotes } from '../../db';
import { HttpError } from '../types';

const MAX_TEXT = 5000;
const str = (v: unknown, max: number, field: string): string => {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') throw new HttpError(400, `${field} must be a string`);
  if (v.length > max) throw new HttpError(400, `${field} is too long (max ${max} characters)`);
  return v.trim();
};
const tagsOf = (v: unknown): string[] => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new HttpError(400, 'tags must be an array');
  return [...new Set(v.filter((t): t is string => typeof t === 'string').map(t => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20);
};

export function registerQuoteRoutes(app: Hono<AppEnv>): void {
  app.get('/api/v1/quotes', c => c.json(quotes.list(c.get('db'), c.get('user').id)));

  // Download the whole collection. JSON is the stored form; CSV opens in any spreadsheet.
  app.get('/api/v1/quotes/export', c => {
    const db = c.get('db');
    const user = c.get('user');
    const format = c.req.query('format') === 'json' ? 'json' : 'csv';
    const titles = new Map(books.all(db).map(b => [b.id, b.metadata.title ?? b.fileName]));
    const items = [...quotes.list(db, user.id)].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (format === 'json') {
      return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), quotes: items }, null, 2), {
        headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="quotes.json"' }
      });
    }
    const csv = toCsv(
      ['id', 'quote', 'author', 'source', 'book', 'location', 'tags', 'favorite', 'added'],
      items.map(q => [q.id, q.text, q.author, q.source, q.bookId ? titles.get(q.bookId) : '', q.location, q.tags.join('; '), q.favorite, q.createdAt])
    );
    return new Response('\ufeff' + csv, {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="quotes.csv"' }
    });
  });

  app.post('/api/v1/quotes', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const text = str(body.text, MAX_TEXT, 'text');
    if (!text) throw new HttpError(400, 'A quote needs some text');
    let bookId: number | undefined;
    if (body.bookId !== undefined && body.bookId !== null) {
      bookId = Number(body.bookId);
      const book = books.raw(db, bookId);
      if (!book || !books.canAccess(db, user, book)) throw new HttpError(404, 'Book not found');
    }
    const now = new Date().toISOString();
    const created = quotes.create(db, user.id, {
      text,
      author: str(body.author, 300, 'author'),
      source: str(body.source, 300, 'source'),
      bookId,
      location: str(body.location, 100, 'location') || undefined,
      tags: tagsOf(body.tags),
      favorite: body.favorite === true,
      origin: 'manual',
      createdAt: now,
      updatedAt: now
    });
    return c.json(created, 201);
  });

  /** Add highlights/notes from the Notes page as quotes. Without `noteIds`, every highlight not yet quoted. */
  app.post('/api/v1/quotes/from-notes', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const wanted = Array.isArray(body.noteIds) ? new Set<number>(body.noteIds.map(Number)) : null;
    const visible = books.accessibleIds(db, user);
    const now = new Date().toISOString();

    const result = db.tx(() => {
      let added = 0;
      let skipped = 0;
      for (const note of notes.list(db, user.id).reverse()) {
        if (wanted ? !wanted.has(note.id) : note.type !== 'highlight') continue;
        const book = visible.has(note.bookId) ? books.raw(db, note.bookId) : undefined;
        if (!book || !note.quote.trim() || quotes.hasNote(db, user.id, note.id)) {
          skipped++;
          continue;
        }
        quotes.create(db, user.id, {
          text: note.quote.trim(),
          author: book.metadata.authors?.[0] ?? '',
          source: book.metadata.title ?? book.fileName,
          bookId: book.id,
          location: note.location,
          tags: [],
          favorite: false,
          origin: 'note',
          noteId: note.id,
          createdAt: now,
          updatedAt: now
        });
        added++;
      }
      return { added, skipped };
    });
    return c.json(result);
  });

  app.put('/api/v1/quotes/:id', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const id = Number(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));
    const q = quotes.byId(db, user.id, id);
    if (!q) throw new HttpError(404, 'Quote not found');

    if (body.text !== undefined) q.text = str(body.text, MAX_TEXT, 'text');
    if (!q.text) throw new HttpError(400, 'A quote needs some text');
    if (body.author !== undefined) q.author = str(body.author, 300, 'author');
    if (body.source !== undefined) q.source = str(body.source, 300, 'source');
    if (body.location !== undefined) q.location = str(body.location, 100, 'location') || undefined;
    if (body.tags !== undefined) q.tags = tagsOf(body.tags);
    if (body.bookId === null) q.bookId = undefined;
    else if (body.bookId !== undefined) {
      const book = books.raw(db, Number(body.bookId));
      if (!book || !books.canAccess(db, user, book)) throw new HttpError(404, 'Book not found');
      q.bookId = book.id;
    }
    if (typeof body.favorite === 'boolean') q.favorite = body.favorite;
    q.updatedAt = new Date().toISOString();
    return c.json(quotes.save(db, user.id, q));
  });

  app.delete('/api/v1/quotes/:id', c => {
    if (!quotes.remove(c.get('db'), c.get('user').id, Number(c.req.param('id')))) throw new HttpError(404, 'Quote not found');
    return c.body(null, 204);
  });
}
