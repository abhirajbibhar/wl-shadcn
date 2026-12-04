import { Hono } from 'hono';
import { AppEnv } from '../context';
import { activity, books, notebook, notes, type Db } from '../../db';
import { HttpError, type UserRecord } from '../types';
import { DATE_RE, notebookKey, serializeEntry, type BookNote, type NotebookEntry } from '../notebook';
import { MOODS, NOTE_COLORS, type Mood, type NoteColor, type NoteType, type TodoItem } from '../userData';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const MAX_QUOTE = 5000;
const MAX_TEXT = 5000;
const MAX_TODOS = 100;
const MAX_TODO_TEXT = 300;
const MAX_LONG_TEXT = 20000;
const MAX_BOOK_NOTES = 50;

const asString = (value: unknown, max: number, field: string): string => {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be a string`);
  if (value.length > max) throw new HttpError(400, `${field} is too long (max ${max} characters)`);
  return value;
};

function parseTodos(value: unknown): TodoItem[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new HttpError(400, 'todos must be an array');
  if (value.length > MAX_TODOS) throw new HttpError(400, `At most ${MAX_TODOS} to-dos per day`);
  return value.map((raw, index) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const text = asString(item.text, MAX_TODO_TEXT, 'todo text').replace(/\s*\n\s*/g, ' ').trim();
    if (!text) throw new HttpError(400, 'to-do text cannot be empty');
    const id = typeof item.id === 'string' && item.id.length <= 64 && item.id ? item.id : `t${index}-${Date.now()}`;
    return { id, text, done: item.done === true };
  });
}

function parseBookNotes(value: unknown, db: Db, user: UserRecord): BookNote[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, 'bookNotes must be an array');
  if (value.length > MAX_BOOK_NOTES) throw new HttpError(400, `At most ${MAX_BOOK_NOTES} book notes per day`);
  const seen = new Set<number>();
  const out: BookNote[] = [];
  for (const raw of value) {
    const item = (raw ?? {}) as Record<string, unknown>;
    const bookId = Number(item.bookId);
    if (!Number.isInteger(bookId) || bookId <= 0) throw new HttpError(400, 'bookNotes[].bookId is required');
    if (seen.has(bookId)) continue;
    seen.add(bookId);
    const book = books.raw(db, bookId);
    if (book && !books.canAccess(db, user, book)) throw new HttpError(404, 'Book not found');
    // A removed book keeps the title it had when the remark was written.
    const title = book ? (book.metadata.title ?? book.fileName) : asString(item.title, 300, 'bookNotes[].title').trim();
    out.push({ bookId, title, text: asString(item.text, MAX_LONG_TEXT, 'bookNotes[].text') });
  }
  return out;
}

export function registerJournalRoutes(app: Hono<AppEnv>): void {
  /* ----------------------------- notes & highlights ----------------------------- */

  app.get('/api/v1/notes', c => {
    const db = c.get('db');
    const user = c.get('user');
    const visible = books.accessibleIds(db, user);
    const bookId = c.req.query('bookId') ? Number(c.req.query('bookId')) : undefined;
    const type = c.req.query('type');
    return c.json(notes.list(db, user.id, { bookId, type }).filter(n => visible.has(n.bookId)));
  });

  app.post('/api/v1/notes', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const body = await c.req.json().catch(() => ({}));
    const bookId = Number(body.bookId);
    if (!Number.isInteger(bookId)) throw new HttpError(400, 'bookId is required');
    const book = books.raw(db, bookId);
    if (!book || !books.canAccess(db, user, book)) throw new HttpError(404, 'Book not found');

    const type: NoteType = body.type === 'highlight' ? 'highlight' : 'note';
    const quote = asString(body.quote, MAX_QUOTE, 'quote').trim();
    const text = asString(body.text, MAX_TEXT, 'text').trim();
    if (!quote && !text) throw new HttpError(400, 'Provide a quote or a note');
    if (type === 'highlight' && !quote) throw new HttpError(400, 'A highlight needs the highlighted text');
    const color = (NOTE_COLORS as readonly string[]).includes(body.color) ? (body.color as NoteColor) : 'yellow';
    const percentage =
      typeof body.percentage === 'number' && Number.isFinite(body.percentage) ? Math.min(100, Math.max(0, body.percentage)) : undefined;
    const now = new Date().toISOString();

    const created = notes.create(db, user.id, {
      bookId,
      type,
      quote,
      text,
      color,
      location: typeof body.location === 'string' ? body.location.slice(0, 500) : undefined,
      chapter: typeof body.chapter === 'string' ? body.chapter.slice(0, 300) : undefined,
      percentage,
      createdAt: now,
      updatedAt: now
    });
    return c.json(created, 201);
  });

  app.put('/api/v1/notes/:id', async c => {
    const body = await c.req.json().catch(() => ({}));
    const updated = notes.update(c.get('db'), c.get('user').id, Number(c.req.param('id')), {
      quote: body.quote !== undefined ? asString(body.quote, MAX_QUOTE, 'quote').trim() : undefined,
      text: body.text !== undefined ? asString(body.text, MAX_TEXT, 'text').trim() : undefined,
      color: (NOTE_COLORS as readonly string[]).includes(body.color) ? body.color : undefined
    });
    return c.json(updated);
  });

  app.delete('/api/v1/notes/:id', c => {
    notes.remove(c.get('db'), c.get('user').id, Number(c.req.param('id')));
    return c.body(null, 204);
  });

  /* --------------------------------- notebook ---------------------------------- */

  // Days with an entry in a month, as light summaries.
  app.get('/api/v1/notebook', c => {
    const month = c.req.query('month') ?? '';
    if (!MONTH_RE.test(month)) throw new HttpError(400, 'month must be YYYY-MM');
    return c.json({ month, days: notebook.month(c.get('db'), c.get('user').id, month) });
  });

  app.get('/api/v1/notebook/:date', c => {
    const date = c.req.param('date');
    if (!DATE_RE.test(date)) throw new HttpError(400, 'date must be YYYY-MM-DD');
    return c.json(notebook.day(c.get('db'), c.get('user').id, date).entry);
  });

  // The day as Markdown, for "Download .md".
  app.get('/api/v1/notebook/:date/markdown', c => {
    const user = c.get('user');
    const date = c.req.param('date');
    if (!DATE_RE.test(date)) throw new HttpError(400, 'date must be YYYY-MM-DD');
    const { entry, exists, extra } = notebook.day(c.get('db'), user.id, date);
    if (!exists) throw new HttpError(404, 'No notebook entry for this day');
    return new Response(serializeEntry(entry, extra), {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${notebookKey(user.id, date).split('/').pop()}"`
      }
    });
  });

  app.put('/api/v1/notebook/:date', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const date = c.req.param('date');
    if (!DATE_RE.test(date)) throw new HttpError(400, 'date must be YYYY-MM-DD');
    const body = await c.req.json().catch(() => ({}));
    const entry: NotebookEntry = {
      date,
      todos: parseTodos(body.todos),
      mood: (MOODS as readonly string[]).includes(body.mood) ? (body.mood as Mood) : null,
      reflection: asString(body.reflection, MAX_LONG_TEXT, 'reflection'),
      thoughts: asString(body.thoughts, MAX_LONG_TEXT, 'thoughts'),
      bookNotes: parseBookNotes(body.bookNotes, db, user),
      updatedAt: new Date().toISOString()
    };
    notebook.save(db, user.id, entry);
    return c.json(entry);
  });

  /* --------------------------------- activity ---------------------------------- */

  app.get('/api/v1/activity', c => c.json({ days: activity.read(c.get('db'), c.get('user').id).days }));
}
