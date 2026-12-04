/**
 * Database schema, as an ordered list of migrations.
 *
 * `PRAGMA user_version` records how many have been applied, so the app can be
 * upgraded in place: new migrations run once, on the next start, inside a
 * transaction. NEVER edit a migration that has shipped; add a new one.
 */
import type { Db } from './sqlite';

const CORE = `
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE users (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  username             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name                 TEXT NOT NULL,
  email                TEXT NOT NULL DEFAULT '',
  password_hash        TEXT NOT NULL,
  permissions          TEXT NOT NULL,              -- JSON object
  assigned_library_ids TEXT,                       -- JSON array; NULL = every library
  token_version        INTEGER NOT NULL DEFAULT 0, -- bumped to revoke every issued token
  is_guest             INTEGER NOT NULL DEFAULT 0, -- created through a room invite
  created_on           TEXT NOT NULL
);

CREATE TABLE libraries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  icon       TEXT,
  icon_type  TEXT,
  created_on TEXT NOT NULL
);

-- The shared catalogue. Anything personal (progress, rating...) lives in user_books.
CREATE TABLE books (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  library_id       INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
  added_on         TEXT NOT NULL,
  file_name        TEXT NOT NULL,
  file_key         TEXT,                          -- where the PDF lives in the file store
  file_size_kb     INTEGER,
  book_type        TEXT NOT NULL DEFAULT 'PDF',
  metadata         TEXT NOT NULL DEFAULT '{}',    -- JSON object
  cover_ext        TEXT,
  cover_updated_on TEXT
);
CREATE INDEX books_library ON books(library_id);

CREATE TABLE shelves (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  icon        TEXT,
  icon_type   TEXT,
  public_shelf INTEGER NOT NULL DEFAULT 0,
  created_on  TEXT NOT NULL
);
CREATE TABLE shelf_books (
  shelf_id INTEGER NOT NULL REFERENCES shelves(id) ON DELETE CASCADE,
  book_id  INTEGER NOT NULL REFERENCES books(id)   ON DELETE CASCADE,
  PRIMARY KEY (shelf_id, book_id)
);

-- Each reader's own state for a book.
CREATE TABLE user_books (
  user_id                   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id                   INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  read_status               TEXT NOT NULL DEFAULT 'UNSET',
  read_status_modified_time TEXT,
  date_finished             TEXT,
  personal_rating           INTEGER,
  progress_page             INTEGER,
  progress_pct              REAL,
  last_read_time            TEXT,
  PRIMARY KEY (user_id, book_id)
);

CREATE TABLE notes (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id              INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  type                 TEXT NOT NULL,
  quote                TEXT NOT NULL DEFAULT '',
  text                 TEXT NOT NULL DEFAULT '',
  color                TEXT NOT NULL DEFAULT 'yellow',
  location             TEXT,
  chapter              TEXT,
  percentage           REAL,
  source_annotation_id TEXT,                      -- set when imported from a PDF annotation
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
CREATE INDEX notes_user ON notes(user_id, created_at);
CREATE UNIQUE INDEX notes_import_once ON notes(user_id, book_id, source_annotation_id)
  WHERE source_annotation_id IS NOT NULL;

-- Imported notes the reader deleted, so re-importing does not bring them back.
CREATE TABLE dismissed_imports (
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id       INTEGER NOT NULL,
  annotation_id TEXT NOT NULL,
  PRIMARY KEY (user_id, book_id, annotation_id)
);

CREATE TABLE quotes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text       TEXT NOT NULL,
  author     TEXT NOT NULL DEFAULT '',
  source     TEXT NOT NULL DEFAULT '',
  book_id    INTEGER REFERENCES books(id) ON DELETE SET NULL,
  location   TEXT,
  tags       TEXT NOT NULL DEFAULT '[]',          -- JSON array
  favorite   INTEGER NOT NULL DEFAULT 0,
  origin     TEXT NOT NULL DEFAULT 'manual',
  note_id    INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX quotes_user ON quotes(user_id, created_at);

CREATE TABLE notebook_entries (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,                       -- YYYY-MM-DD
  mood       TEXT,
  reflection TEXT NOT NULL DEFAULT '',
  thoughts   TEXT NOT NULL DEFAULT '',
  todos      TEXT NOT NULL DEFAULT '[]',          -- JSON array
  book_notes TEXT NOT NULL DEFAULT '[]',          -- JSON array
  extra      TEXT NOT NULL DEFAULT '',            -- hand-written Markdown the app preserves
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, date)
);

-- One row per user, day and book. A day's total is the sum of its rows.
CREATE TABLE reading_activity (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date      TEXT NOT NULL,
  book_id   INTEGER NOT NULL,
  seconds   INTEGER NOT NULL DEFAULT 0,
  start_pct REAL NOT NULL,
  end_pct   REAL NOT NULL,
  PRIMARY KEY (user_id, date, book_id)
);
-- The last progress save, used to estimate time spent between saves.
CREATE TABLE reading_cursor (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  book_id INTEGER NOT NULL,
  at      INTEGER NOT NULL
);

-- A reader's own PDF annotations: the viewer's native objects (opaque) plus a readable summary.
CREATE TABLE annotation_sets (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book_id    INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL,                       -- doubles as the optimistic-lock version
  page_count INTEGER,
  annotations TEXT NOT NULL,                      -- JSON array
  PRIMARY KEY (user_id, book_id)
);
CREATE TABLE annotation_highlights (
  user_id    INTEGER NOT NULL,
  book_id    INTEGER NOT NULL,
  id         TEXT NOT NULL,
  kind       TEXT NOT NULL,
  page       INTEGER NOT NULL,
  text       TEXT NOT NULL DEFAULT '',
  comment    TEXT NOT NULL DEFAULT '',
  color      TEXT,
  created_at TEXT,
  PRIMARY KEY (user_id, book_id, id),
  FOREIGN KEY (user_id, book_id) REFERENCES annotation_sets(user_id, book_id) ON DELETE CASCADE
);
`;

const ROOMS = `
-- A reading room: one book, several readers.
CREATE TABLE rooms (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT NOT NULL,
  description        TEXT NOT NULL DEFAULT '',
  book_id            INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  owner_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  members_can_invite INTEGER NOT NULL DEFAULT 0,
  created_at         TEXT NOT NULL,
  archived_at        TEXT
);
CREATE INDEX rooms_book ON rooms(book_id);

CREATE TABLE room_members (
  room_id            INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role               TEXT NOT NULL DEFAULT 'member',   -- 'owner' | 'member'
  joined_at          TEXT NOT NULL,
  last_seen_at       TEXT,
  last_read_event_id INTEGER NOT NULL DEFAULT 0,       -- for the unread badge
  progress_page      INTEGER,
  progress_pct       REAL,
  progress_at        TEXT,
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX room_members_user ON room_members(user_id);

-- Shareable links. The token is the credential; revoking or expiring it ends access.
CREATE TABLE room_invites (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id      INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  token        TEXT NOT NULL UNIQUE,
  created_by   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL,
  expires_at   TEXT,
  max_uses     INTEGER,
  uses         INTEGER NOT NULL DEFAULT 0,
  revoked_at   TEXT,
  allow_signup INTEGER NOT NULL DEFAULT 0              -- set only by an admin
);

-- Direct invitations to an existing account, answered from the recipient's inbox.
CREATE TABLE room_invitations (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id         INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  invited_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invited_by      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at      TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending',     -- pending | accepted | declined | revoked
  responded_at    TEXT,
  UNIQUE (room_id, invited_user_id)
);
CREATE INDEX room_invitations_user ON room_invitations(invited_user_id, status);

-- Shared annotations: one row each, so several people can edit at once.
CREATE TABLE room_annotations (
  room_id    INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  id         TEXT NOT NULL,                            -- the viewer's annotation id
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page       INTEGER NOT NULL,
  kind       TEXT NOT NULL,
  quote      TEXT NOT NULL DEFAULT '',
  color      TEXT,
  payload    TEXT NOT NULL,                            -- the viewer's native object (opaque)
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (room_id, id)
);
CREATE INDEX room_annotations_page ON room_annotations(room_id, page);

-- Discussion. annotation_id set = a thread on that highlight; else page set = a
-- page comment; else general room chat. reply_to quotes an earlier comment.
CREATE TABLE room_comments (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id       INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  annotation_id TEXT,
  page          INTEGER,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body          TEXT NOT NULL,
  reply_to      INTEGER REFERENCES room_comments(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL,
  edited_at     TEXT,
  deleted_at    TEXT
);
CREATE INDEX room_comments_room ON room_comments(room_id, id);

-- Durable events, so a reconnecting client can catch up on what it missed.
CREATE TABLE room_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id    INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  actor_id   INTEGER,
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX room_events_room ON room_events(room_id, id);
`;

/** Index 0 is migration 1, and so on. */
export const MIGRATIONS: string[] = [CORE, ROOMS];

/** Apply every migration the database has not seen yet. */
export function migrate(db: Db): void {
  const current = db.get<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.tx(() => {
      db.exec(MIGRATIONS[version]);
      // PRAGMA cannot take bound parameters; the number is ours, not user input.
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
}

export const SCHEMA_VERSION = MIGRATIONS.length;
