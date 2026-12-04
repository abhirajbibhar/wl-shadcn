import type { Db } from './sqlite';
import { DEFAULT_PERMISSIONS, HttpError, type Permissions, type UserRecord } from '../api/types';

interface UserRow {
  id: number;
  username: string;
  name: string;
  email: string;
  password_hash: string;
  permissions: string;
  assigned_library_ids: string | null;
  token_version: number;
  is_guest: number;
  created_on: string;
}

const parse = <T>(text: string | null, fallback: T): T => {
  if (text === null) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

function toUser(r: UserRow): UserRecord {
  return {
    id: r.id,
    username: r.username,
    name: r.name,
    email: r.email,
    passwordHash: r.password_hash,
    permissions: { ...DEFAULT_PERMISSIONS, ...parse<Partial<Permissions>>(r.permissions, {}) },
    assignedLibraryIds: r.assigned_library_ids === null ? null : parse<number[]>(r.assigned_library_ids, []),
    createdOn: r.created_on,
    tokenVersion: r.token_version,
    ...(r.is_guest ? { isGuest: true } : {})
  };
}

const isUnique = (error: unknown) => error instanceof Error && /UNIQUE constraint failed/i.test(error.message);

export const users = {
  count: (db: Db): number => db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users')!.n,

  list: (db: Db): UserRecord[] => db.all<UserRow>('SELECT * FROM users ORDER BY id').map(toUser),

  byId(db: Db, id: number): UserRecord | undefined {
    const r = db.get<UserRow>('SELECT * FROM users WHERE id = ?', id);
    return r && toUser(r);
  },

  byUsername(db: Db, username: string): UserRecord | undefined {
    const r = db.get<UserRow>('SELECT * FROM users WHERE username = ?', username.trim().toLowerCase());
    return r && toUser(r);
  },

  adminCount: (db: Db): number =>
    users.list(db).filter(u => u.permissions.admin).length,

  create(
    db: Db,
    input: {
      id?: number;
      username: string;
      name: string;
      email: string;
      passwordHash: string;
      permissions: Permissions;
      assignedLibraryIds: number[] | null;
      isGuest?: boolean;
      tokenVersion?: number;
      createdOn?: string;
    }
  ): UserRecord {
    try {
      const { id } = db.run(
        `INSERT INTO users (id, username, name, email, password_hash, permissions, assigned_library_ids, token_version, is_guest, created_on)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        input.id,
        input.username.trim().toLowerCase(),
        input.name,
        input.email,
        input.passwordHash,
        JSON.stringify(input.permissions),
        input.assignedLibraryIds === null ? null : JSON.stringify(input.assignedLibraryIds),
        input.tokenVersion ?? 0,
        input.isGuest ?? false,
        input.createdOn ?? new Date().toISOString()
      );
      return users.byId(db, id)!;
    } catch (error) {
      if (isUnique(error)) throw new HttpError(409, 'Username already exists');
      throw error;
    }
  },

  update(
    db: Db,
    id: number,
    patch: { name?: string; email?: string; permissions?: Permissions; assignedLibraryIds?: number[] | null }
  ): UserRecord {
    const user = users.byId(db, id);
    if (!user) throw new HttpError(404, 'User not found');
    const next = { ...user, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as UserRecord;
    db.run(
      'UPDATE users SET name = ?, email = ?, permissions = ?, assigned_library_ids = ? WHERE id = ?',
      next.name,
      next.email,
      JSON.stringify(next.permissions),
      next.assignedLibraryIds === null ? null : JSON.stringify(next.assignedLibraryIds),
      id
    );
    return users.byId(db, id)!;
  },

  /** Changing a password also bumps the token version, which signs the user out everywhere. */
  setPassword(db: Db, id: number, passwordHash: string): void {
    const r = db.run('UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', passwordHash, id);
    if (r.changes === 0) throw new HttpError(404, 'User not found');
  },

  bumpTokenVersion: (db: Db, id: number): void => {
    db.run('UPDATE users SET token_version = token_version + 1 WHERE id = ?', id);
  },

  /** Foreign keys remove the user's shelves, notes, quotes, notebook, progress and room memberships. */
  remove: (db: Db, id: number): void => {
    db.run('DELETE FROM users WHERE id = ?', id);
  }
};

export const canSeeLibraryId = (user: UserRecord, libraryId: number): boolean =>
  user.assignedLibraryIds === null || user.assignedLibraryIds.includes(libraryId);
