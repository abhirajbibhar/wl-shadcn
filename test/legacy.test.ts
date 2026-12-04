import { beforeEach, describe, expect, it } from 'vitest';
import app from '../src/server/api/index';
import { hashPassword } from '../src/server/api/auth';
import { serializeEntry } from '../src/server/api/notebook';
import { getDb } from '../src/server/api/context';
import { needsLegacyImport } from '../src/server/db/legacy';
import { DEFAULT_PERMISSIONS } from '../src/server/api/types';
import { MockR2Bucket, asBucket } from './mock-r2';

let bucket: MockR2Bucket;
let env: Record<string, unknown>;

const call = (path: string, token: string, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  return app.request(path, { ...init, headers }, env);
};
const login = async (username: string): Promise<string> => {
  const res = await app.request('/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: 'password123' }) }, env);
  expect(res.status).toBe(200);
  return ((await res.json()) as { accessToken: string }).accessToken;
};
const put = (key: string, value: unknown) => bucket.put(key, typeof value === 'string' ? value : JSON.stringify(value));

/** Write a data folder exactly as the pre-database version laid it out. */
async function seedLegacy() {
  const hash = await hashPassword('password123');
  const admin = { id: 1, username: 'admin', name: 'Admin', email: 'a@x.test', passwordHash: hash, permissions: { ...DEFAULT_PERMISSIONS, admin: true, canUpload: true, canDownload: true, canDeleteBook: true, canManageLibrary: true, canManageUsers: true }, assignedLibraryIds: null, createdOn: '2026-01-01T00:00:00.000Z', tokenVersion: 3 };
  const sam = { id: 2, username: 'sam', name: 'Sam', email: 's@x.test', passwordHash: hash, permissions: { ...DEFAULT_PERMISSIONS }, assignedLibraryIds: [2], createdOn: '2026-01-02T00:00:00.000Z' };
  await put('data/index.json', {
    schemaVersion: 1,
    counters: { user: 2, library: 2, shelf: 1, book: 3 },
    users: [admin, sam],
    libraries: [
      { id: 1, name: 'General', icon: 'pi pi-book', iconType: 'PRIME_NG', createdOn: '2026-01-01T00:00:00.000Z' },
      { id: 2, name: 'Shared', icon: 'pi pi-book', iconType: 'PRIME_NG', createdOn: '2026-01-01T00:00:00.000Z' }
    ],
    shelves: [{ id: 1, name: 'Favourites', userId: 1, publicShelf: false, createdOn: '2026-01-03T00:00:00.000Z' }],
    books: [
      { id: 1, libraryId: 1, addedOn: '2026-02-01T00:00:00.000Z', fileName: 'Dune.pdf', fileKey: 'files/1/Dune.pdf', bookType: 'PDF', metadata: { title: 'Dune', authors: ['Frank Herbert'] }, shelves: [1], readStatus: 'READING', pdfProgress: { page: 42, percentage: 40 }, lastReadTime: '2026-03-01T10:00:00.000Z', personalRating: 9 },
      { id: 2, libraryId: 2, addedOn: '2026-02-02T00:00:00.000Z', fileName: 'Emma.pdf', fileKey: 'files/2/Emma.pdf', bookType: 'PDF', metadata: { title: 'Emma' }, shelves: [], readStatus: 'READ', dateFinished: '2026-03-02T00:00:00.000Z', pdfProgress: { page: 10, percentage: 100 } },
      { id: 3, libraryId: 1, addedOn: '2026-02-03T00:00:00.000Z', fileName: 'Plain.pdf', bookType: 'PDF', metadata: { title: 'Plain' }, shelves: [], readStatus: 'UNSET' }
    ]
  });
  await put('files/1/Dune.pdf', 'pdf-bytes');
  // Annotation sidecar beside the book.
  await put('files/1/Dune.annotation.json', { schemaVersion: 1, bookId: 1, fileName: 'Dune.pdf', updatedAt: '2026-03-01T09:00:00.000Z', pageCount: 100, annotations: [{ annotation: { id: 'a1' } }], highlights: [{ id: 'a1', kind: 'highlight', page: 7, text: 'Fear is the mind-killer', comment: 'yes', color: '#ffff00' }] });
  // User 1: notes (ids restart per user), a quote pointing at note 2, activity, notebook.
  await put('data/users/1/notes.json', {
    nextId: 3,
    items: [
      { id: 1, bookId: 1, type: 'note', quote: '', text: 'First', color: 'yellow', createdAt: '2026-03-01T00:00:00.000Z', updatedAt: '2026-03-01T00:00:00.000Z' },
      { id: 2, bookId: 1, type: 'highlight', quote: 'Fear is the mind-killer', text: '', color: 'pink', location: '7', createdAt: '2026-03-02T00:00:00.000Z', updatedAt: '2026-03-02T00:00:00.000Z', source: { kind: 'pdf', annotationId: 'a1' } },
      { id: 3, bookId: 99, type: 'note', quote: '', text: 'On a book that no longer exists', color: 'yellow', createdAt: '2026-03-03T00:00:00.000Z', updatedAt: '2026-03-03T00:00:00.000Z' }
    ],
    dismissed: ['pdf:1:old-annotation']
  });
  await put('data/users/1/quotes.json', {
    nextId: 2,
    items: [{ id: 1, text: 'Fear is the mind-killer', author: 'Frank Herbert', source: 'Dune', bookId: 1, tags: ['x'], favorite: true, origin: 'note', noteId: 2, createdAt: '2026-03-02T00:00:00.000Z', updatedAt: '2026-03-02T00:00:00.000Z' }]
  });
  await put('data/users/1/activity.json', { days: { '2026-03-01': { seconds: 600, books: { '1': { seconds: 600, startPct: 30, endPct: 40 } } } }, last: { bookId: 1, at: 1772000000000 } });
  // A Markdown day with a hand-written section the app doesn't know about...
  const day = { date: '2026-10-28', todos: [{ id: 't', text: 'Read', done: true }], mood: 'good' as const, reflection: 'Imported', thoughts: '', bookNotes: [], updatedAt: '' };
  await put('data/users/1/notebook/2026-W44/28-10-2026.md', `${serializeEntry(day)}\n## Gratitude\n\nA quiet evening.\n`);
  // ...and a pre-Markdown month document; the .md day must win over the .json day.
  await put('data/users/1/notebook/2026-09.json', { days: { '2026-09-21': { date: '2026-09-21', todos: [], mood: 'low', reflection: 'Legacy month', thoughts: '', updatedAt: '' }, '2026-10-28': { date: '2026-10-28', todos: [], mood: null, reflection: 'SHOULD LOSE', thoughts: '', updatedAt: '' } } });
}

beforeEach(async () => {
  bucket = new MockR2Bucket();
  env = { Library: asBucket(bucket), ENVIRONMENT: 'development', JWT_SECRET: 'test-jwt-secret' };
  await seedLegacy();
});

describe('importing data from the pre-database format', () => {
  it('detects legacy data and imports it once, on first start', async () => {
    const db = await getDb(env as never);
    expect(await needsLegacyImport(db, asBucket(bucket))).toBe(false); // already imported by getDb
    const meta = db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'legacy_import'");
    expect(JSON.parse(meta!.value)).toMatchObject({ users: 2, libraries: 2, books: 3, shelves: 1 });
  });

  it('keeps accounts, passwords, permissions and library assignments', async () => {
    const admin = await login('admin');
    const users = (await (await call('/api/v1/users', admin)).json()) as { username: string; assignedLibraryIds: number[] | null; permissions: { admin: boolean } }[];
    expect(users.map(u => u.username)).toEqual(['admin', 'sam']);
    expect(users[1].assignedLibraryIds).toEqual([2]);
    expect(users[0].permissions.admin).toBe(true);
    // The old tokenVersion carried over, so sessions stay valid / revoked exactly as before.
    const sam = await login('sam');
    const visible = (await (await call('/api/v1/books', sam)).json()) as { id: number }[];
    expect(visible.map(b => b.id)).toEqual([2]); // only the "Shared" library
  });

  it('copies shared reading state to each reader, who then owns their own copy', async () => {
    const admin = await login('admin');
    const books = (await (await call('/api/v1/books', admin)).json()) as { id: number; readStatus: string; pdfProgress?: { page: number }; personalRating?: number; shelves: { name: string }[] }[];
    const dune = books.find(b => b.id === 1)!;
    expect(dune).toMatchObject({ readStatus: 'READING', pdfProgress: { page: 42, percentage: 40 }, personalRating: 9 });
    expect(dune.shelves.map(s => s.name)).toEqual(['Favourites']);

    // Sam also got Emma's old status, but changing it no longer changes Admin's.
    const sam = await login('sam');
    const before = (await (await call('/api/v1/books/2', sam)).json()) as { readStatus: string };
    expect(before.readStatus).toBe('READ');
    await call('/api/v1/books/status', sam, { method: 'POST', body: JSON.stringify({ bookIds: [2], status: 'READING' }) });
    expect(((await (await call('/api/v1/books/2', admin)).json()) as { readStatus: string }).readStatus).toBe('READ');
  });

  it('imports notes (dropping ones for deleted books) and re-links quotes to their note', async () => {
    const admin = await login('admin');
    const notes = (await (await call('/api/v1/notes', admin)).json()) as { id: number; text: string; quote: string; source?: unknown }[];
    expect(notes.map(n => n.text || n.quote).sort()).toEqual(['First', 'Fear is the mind-killer'].sort());
    const highlight = notes.find(n => n.quote)!;
    const quotes = (await (await call('/api/v1/quotes', admin)).json()) as { noteId?: number; tags: string[]; favorite: boolean }[];
    expect(quotes).toHaveLength(1);
    expect(quotes[0]).toMatchObject({ noteId: highlight.id, tags: ['x'], favorite: true });

    // The already-imported highlight and the dismissed one are not imported again.
    const again = (await (await call('/api/v1/notes/import-annotations', admin, { method: 'POST', body: '{}' })).json()) as { imported: number };
    expect(again.imported).toBe(0);
  });

  it('imports the notebook, preserving hand-written sections and preferring Markdown over the old month file', async () => {
    const admin = await login('admin');
    const day = (await (await call('/api/v1/notebook/2026-10-28', admin)).json()) as { reflection: string; todos: { text: string }[] };
    expect(day.reflection).toBe('Imported');
    expect(day.todos[0].text).toBe('Read');
    const md = await (await call('/api/v1/notebook/2026-10-28/markdown', admin)).text();
    expect(md).toContain('## Gratitude');
    expect(md).toContain('A quiet evening.');
    expect(((await (await call('/api/v1/notebook/2026-09-21', admin)).json()) as { reflection: string }).reflection).toBe('Legacy month');
  });

  it('imports reading activity and annotations', async () => {
    const admin = await login('admin');
    const { days } = (await (await call('/api/v1/activity', admin)).json()) as { days: Record<string, { seconds: number; books: Record<string, { endPct: number }> }> };
    expect(days['2026-03-01']).toMatchObject({ seconds: 600 });
    expect(days['2026-03-01'].books['1'].endPct).toBe(40);

    const sidecar = (await (await call('/api/v1/books/1/annotations', admin)).json()) as { updatedAt: string; highlights: { text: string }[]; annotations: unknown[] };
    expect(sidecar.updatedAt).toBe('2026-03-01T09:00:00.000Z');
    expect(sidecar.highlights[0].text).toBe('Fear is the mind-killer');
    expect(sidecar.annotations).toHaveLength(1);
    expect(((await (await call('/api/v1/books/1', admin)).json()) as { annotationCount: number }).annotationCount).toBe(1);
  });

  it('leaves every original file exactly as it was (they are the backup)', async () => {
    const before = bucket.keys().sort();
    const admin = await login('admin');
    await call('/api/v1/notes', admin); // exercise the API after the import
    const after = bucket.keys().sort();
    expect(after).toEqual(before);
    expect(await (await bucket.get('data/index.json')).text()).toContain('"Dune.pdf"');
  });

  it('does not import again once the database has data', async () => {
    const admin = await login('admin');
    await call('/api/v1/quotes', admin, { method: 'POST', body: JSON.stringify({ text: 'New quote' }) });
    const db = await getDb(env as never);
    expect(await needsLegacyImport(db, asBucket(bucket))).toBe(false);
    expect(((await (await call('/api/v1/quotes', admin)).json()) as unknown[]).length).toBe(2);
  });

  it('starts empty and bootstraps normally when there is no legacy data', async () => {
    const fresh = new MockR2Bucket();
    const freshEnv = { Library: asBucket(fresh), ENVIRONMENT: 'development', JWT_SECRET: 's', ADMIN_USER: 'root', ADMIN_PASSWORD: 'password123' };
    const res = await app.request('/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'root', password: 'password123' }) }, freshEnv);
    expect(res.status).toBe(200);
  });
});
