#!/usr/bin/env node
/**
 * Make a consistent copy of the database while the app is running.
 *
 *   npm run db:backup                 -> <data dir>/backups/libris-<timestamp>.db
 *   npm run db:backup -- out/my.db    -> a path you choose
 *
 * Do NOT just copy libris.db: the app runs SQLite in WAL mode, so recent writes
 * can live in a side file and a plain copy can be incomplete. VACUUM INTO writes
 * a complete, compact snapshot and is safe to run at any time.
 *
 * (PDFs and covers are ordinary files in the data folder; back those up with
 * your usual file backup. The database holds everything else.)
 */
import { mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dataDir = process.env.WEB_LIBRIS_DATA_DIR ?? path.join(process.cwd(), '.data');
const source = process.env.WEB_LIBRIS_DB_FILE ?? path.join(dataDir, 'libris.db');
if (!existsSync(source)) {
  console.error(`No database at ${source}. Set WEB_LIBRIS_DATA_DIR or WEB_LIBRIS_DB_FILE if it lives elsewhere.`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const target = path.resolve(process.argv[2] ?? path.join(dataDir, 'backups', `libris-${stamp}.db`));
if (existsSync(target)) {
  console.error(`Refusing to overwrite ${target}`);
  process.exit(1);
}
mkdirSync(path.dirname(target), { recursive: true });

const db = new DatabaseSync(source, { readOnly: true });
db.exec('PRAGMA busy_timeout = 5000');
// The path is ours (not user SQL), but escape quotes anyway.
db.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`);
db.close();

const check = new DatabaseSync(target, { readOnly: true });
const ok = check.prepare('PRAGMA integrity_check').get().integrity_check;
const users = check.prepare('SELECT COUNT(*) AS n FROM users').get().n;
const books = check.prepare('SELECT COUNT(*) AS n FROM books').get().n;
check.close();
if (ok !== 'ok') {
  console.error(`Backup written to ${target} but it failed the integrity check: ${ok}`);
  process.exit(1);
}
console.log(`Backup written to ${target}\n  integrity: ok, ${users} users, ${books} books`);
