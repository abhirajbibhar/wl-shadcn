/**
 * The only file that knows which SQLite driver is in use.
 *
 * It wraps Node's built-in `node:sqlite` (Node 22+, no native build step). That
 * module is still marked experimental, so everything else talks to this small
 * `Db` class instead: switching to `better-sqlite3` later means changing this
 * file and nothing else (the method names below match its API closely).
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';

export type SqlValue = string | number | null | bigint | Uint8Array;
export type SqlParam = SqlValue | boolean | undefined;

/** Booleans become 0/1 and undefined becomes NULL, which node:sqlite would otherwise reject. */
const bind = (params: SqlParam[]): SqlValue[] =>
  params.map(p => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));

export class Db {
  readonly raw: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();
  private depth = 0;

  /** `file` may be ':memory:' (tests) or a path; parent folders are created. */
  constructor(readonly file: string) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.raw = new DatabaseSync(file);
    // WAL lets readers and the single writer work at the same time; the busy
    // timeout makes a second writer wait instead of failing immediately.
    if (file !== ':memory:') this.raw.exec('PRAGMA journal_mode = WAL');
    this.raw.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL');
  }

  private stmt(sql: string): StatementSync {
    let s = this.statements.get(sql);
    if (!s) {
      s = this.raw.prepare(sql);
      this.statements.set(sql, s);
    }
    return s;
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  /** Run a write; returns the new row id (for INSERT) and how many rows changed. */
  run(sql: string, ...params: SqlParam[]): { id: number; changes: number } {
    const r = this.stmt(sql).run(...bind(params));
    return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }

  get<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]): T | undefined {
    return this.stmt(sql).get(...bind(params)) as T | undefined;
  }

  all<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]): T[] {
    return this.stmt(sql).all(...bind(params)) as T[];
  }

  /**
   * Run `fn` atomically. Nested calls join the outer transaction. If `fn` throws,
   * everything it wrote is rolled back and the error is rethrown.
   */
  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.raw.exec('BEGIN IMMEDIATE');
    this.depth++;
    try {
      const result = fn();
      this.raw.exec('COMMIT');
      return result;
    } catch (error) {
      this.raw.exec('ROLLBACK');
      throw error;
    } finally {
      this.depth--;
    }
  }

  close(): void {
    this.statements.clear();
    this.raw.close();
  }
}
