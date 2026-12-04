import type { R2Bucket } from '../r2';
import { openDbWithImport, type Db } from '../db';
import { canSeeLibraryId } from '../db/accounts';
import type { UserRecord } from './types';

export interface AppEnv {
  Bindings: {
    /** File store for PDFs and cover images. */
    Library: R2Bucket;
    /** Optional ready-made database (tests). Otherwise one is opened at `DbFile`. */
    Db?: Db;
    /** Database file. Omitted = a private in-memory database (tests). */
    DbFile?: string;
    /** Required: the only JWT signing key. No fallback; fails fast on first use if unset. */
    JWT_SECRET?: string;
    ENVIRONMENT?: string;
    /** One-time bootstrap: initial admin username (with ADMIN_PASSWORD). */
    ADMIN_USER?: string;
    /** One-time bootstrap: initial admin password (with ADMIN_USER). */
    ADMIN_PASSWORD?: string;
  };
  Variables: {
    user: UserRecord;
    db: Db;
  };
}

const databases = new WeakMap<R2Bucket, Promise<Db>>();

/**
 * One database per file store per process. Opening it also runs pending schema
 * migrations and, the first time, imports data from the pre-database format.
 */
export function getDb(env: AppEnv['Bindings']): Promise<Db> {
  if (env.Db) return Promise.resolve(env.Db);
  let opening = databases.get(env.Library);
  if (!opening) {
    opening = openDbWithImport(env.DbFile ?? ':memory:', env.Library);
    databases.set(env.Library, opening);
    // A failed open must not be cached forever.
    opening.catch(() => databases.delete(env.Library));
  }
  return opening;
}

/** Libraries a user is allowed to see (null assignedLibraryIds = all libraries). */
export const canSeeLibrary = (user: UserRecord, libraryId: number): boolean => canSeeLibraryId(user, libraryId);
