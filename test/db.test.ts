import { describe, expect, it } from 'vitest';
import { Db, openDb, users, books, libraries, notes } from '../src/server/db';
import { MIGRATIONS, SCHEMA_VERSION } from '../src/server/db/schema';
import { DEFAULT_PERMISSIONS } from '../src/server/api/types';

const mkUser = (db: Db, username: string) =>
  users.create(db, { username, name: username, email: `${username}@x.test`, passwordHash: 'x', permissions: { ...DEFAULT_PERMISSIONS }, assignedLibraryIds: null });

describe('database', () => {
  it('migrates a fresh database to the latest version and is safe to open again', () => {
    const db = openDb(':memory:');
    expect(db.get<{ user_version: number }>('PRAGMA user_version')!.user_version).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe(MIGRATIONS.length);
    const tables = db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").map(t => t.name);
    for (const t of ['users', 'books', 'user_books', 'notes', 'quotes', 'notebook_entries', 'reading_activity', 'annotation_sets', 'rooms', 'room_members', 'room_annotations', 'room_comments', 'room_invites']) {
      expect(tables).toContain(t);
    }
  });

  it('enforces foreign keys and cascades deletes', () => {
    const db = openDb(':memory:');
    const u = mkUser(db, 'ann');
    const lib = libraries.create(db, { name: 'L' });
    const book = books.create(db, { libraryId: lib.id, fileName: 'a.pdf', metadata: { title: 'A' } });
    notes.create(db, u.id, { bookId: book.id, type: 'note', quote: '', text: 'hi', color: 'yellow', createdAt: 'n', updatedAt: 'n' });
    books.saveProgress(db, u.id, book.id, { page: 3, percentage: 30 }, 'n');
    expect(() => db.run('INSERT INTO books (library_id, added_on, file_name, metadata) VALUES (999, ?, ?, ?)', 'n', 'x.pdf', '{}')).toThrow(/FOREIGN KEY/i);

    books.remove(db, [book.id]);
    expect(db.get('SELECT 1 FROM notes')).toBeUndefined();
    expect(db.get('SELECT 1 FROM user_books')).toBeUndefined();
    users.remove(db, u.id);
    expect(users.count(db)).toBe(0);
  });

  it('rolls a failed transaction back completely', () => {
    const db = openDb(':memory:');
    expect(() =>
      db.tx(() => {
        libraries.create(db, { name: 'Will vanish' });
        libraries.create(db, { name: 'will vanish' }); // duplicate (case-insensitive) -> throws
      })
    ).toThrow(/already exists/);
    expect(libraries.list(db)).toHaveLength(0);
  });

  it('keeps reading state per user, not on the shared book', () => {
    const db = openDb(':memory:');
    const a = mkUser(db, 'a');
    const b = mkUser(db, 'b');
    const lib = libraries.create(db, { name: 'L' });
    const book = books.create(db, { libraryId: lib.id, fileName: 'a.pdf', metadata: {} });
    books.saveProgress(db, a.id, book.id, { page: 50, percentage: 50 }, 'now');
    books.setStatus(db, a.id, book.id, 'READ', 'now');
    expect(books.forUser(db, a, book.id)).toMatchObject({ readStatus: 'READ', pdfProgress: { page: 50 } });
    expect(books.forUser(db, b, book.id)).toMatchObject({ readStatus: 'UNSET' });
    expect(books.forUser(db, b, book.id)!.pdfProgress).toBeUndefined();
  });

  it('treats usernames case-insensitively and rejects duplicates', () => {
    const db = openDb(':memory:');
    mkUser(db, 'Ann');
    expect(() => mkUser(db, 'ann')).toThrow(/already exists/);
    expect(users.byUsername(db, 'ANN')?.username).toBe('ann');
  });

  it('persists to a file and reopens with its data', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const dir = mkdtempSync(path.join(tmpdir(), 'libris-'));
    try {
      const file = path.join(dir, 'nested', 'libris.db');
      const one = openDb(file);
      mkUser(one, 'persisted');
      one.close();
      const two = openDb(file);
      expect(users.byUsername(two, 'persisted')).toBeDefined();
      two.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
