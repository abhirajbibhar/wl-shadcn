import path from 'node:path';
import type { R2Bucket } from '../r2';
import { importLegacy, needsLegacyImport } from './legacy';
import { migrate } from './schema';
import { Db } from './sqlite';

export { Db } from './sqlite';
export * from './accounts';
export * from './catalog';
export * from './journal';
export * from './rooms';

/** Open (or create) the database and bring its schema up to date. */
export function openDb(file: string): Db {
  const db = new Db(file);
  migrate(db);
  return db;
}

export const defaultDbFile = (dataDir: string): string => path.join(dataDir, 'libris.db');

/**
 * Open the database and, if this is a fresh one sitting next to data from the
 * pre-database version, import that data. Safe to call more than once.
 */
export async function openDbWithImport(file: string, bucket: R2Bucket): Promise<Db> {
  const db = openDb(file);
  if (await needsLegacyImport(db, bucket)) {
    const r = await importLegacy(db, bucket);
    console.log(
      `[web-libris] Imported existing data into the database: ${r.users} users, ${r.books} books, ${r.notes} notes, ${r.quotes} quotes, ${r.notebookDays} notebook days. The original files were left untouched.`
    );
  }
  return db;
}
