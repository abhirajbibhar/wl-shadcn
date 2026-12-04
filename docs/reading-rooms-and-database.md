# Database and reading rooms: how it works

## The database

Web Libris keeps all structured data in one SQLite file, `libris.db`, opened through Node's built-in `node:sqlite` (Node 22+). Nothing to compile or install.

`node:sqlite` is still labelled *experimental* by Node. All use of it is confined to `src/server/db/sqlite.ts`; moving to `better-sqlite3` later means changing that one file (the method names match). Node prints a one-line warning at start-up. This is expected.

**Where things are**

| | |
|---|---|
| `src/server/db/schema.ts` | The schema as ordered migrations. `PRAGMA user_version` records how many have run, so upgrades apply automatically and once. Never edit a shipped migration; add a new one. |
| `src/server/db/accounts.ts`, `catalog.ts`, `journal.ts`, `rooms.ts` | Repositories: all SQL lives here, routes never write SQL. |
| `src/server/db/legacy.ts` | One-time importer from the old JSON/Markdown layout. |
| `scripts/backup-db.mjs` | `npm run db:backup`. |

**What is a file, what is a row.** Book PDFs and cover images stay as files (large binaries do not belong in a database). Everything else is rows.

**Concurrency.** Writes are wrapped in transactions (`db.tx`), replacing the old compare-and-swap retry loop. SQLite allows one writer at a time, which is plenty for a self-hosted library.

### Behaviour changes from the JSON version

Moving to a database made it possible to fix some things that were shared by accident:

- **Reading state is per reader.** Progress, read status, rating and finished date used to live on the shared book, so with several users everyone overwrote everyone. They now live in `user_books`.
- **Annotations are per reader.** They used to be one file per book shared by all users. Each reader now has their own set. (Rooms add *shared* annotations; see below.)
- **Shelves shown on a book** are only the ones you may see (yours and public ones).
- **Book ids are never reused** after a book is deleted. Reading history is keyed by book id and has no foreign key, so a recycled id would attribute old reading to a new book.
- **Notes ids are global**, not per user. Nothing visible depends on them.

### Importing existing data

On first start, if the database has no users and `data/index.json` exists, the importer runs in a single transaction (all or nothing) and logs a summary. Because the old format stored progress and annotations on the *shared* book, those are copied to **every user who can see the book's library**, which preserves what each person saw. Old files are never modified or deleted. Notes for books that no longer exist are dropped; quotes that pointed at a missing book keep their text. If the old Markdown notebook had hand-written sections the app did not own, they are kept and still appear in "Download .md".

## Reading rooms

A room is one book and a group of readers. It lives in its own tables (`rooms`, `room_members`, `room_annotations`, `room_comments`, `room_invites`, `room_invitations`, `room_events`).

### Who can see what

- A room is invisible to non-members: unknown and forbidden both answer *404*.
- Joining a room gives **read access to that room's book** (page images, cover, file) even if you cannot see its library. Reading in a room is treated as reading, not downloading, so the `canDownload` permission does not block it.
- Leaving or being removed ends that access immediately and closes the live stream.
- Roles are `owner` and `member`. The owner can rename, archive, delete, remove readers, hand over ownership, and decide whether members may invite. Anyone can delete their own comments and annotations; the owner can remove anyone's (moderation). Archived rooms are read-only.
- Deleting a user hands their rooms to the longest-standing member, or deletes the room if nobody else is in it.

### Inviting people

1. **Invite link** (`/join/<token>`). Options: expiry (1, 7, 30 days, never) and a use limit. Tokens are 192-bit random. Links can be revoked. Opening a link shows a preview (inviter, book, room, who is in it) without signing in. Joining twice does not use up a limited link, and a limited link cannot be over-used by two people at once (checked in a transaction).
2. **Guest links.** An **administrator** can mark a link "let new people create an account". Anyone with that link can make a *guest* account: it can read that room's book and take part in the room, nothing else (no libraries, no upload, no admin; guests cannot start rooms). Room owners who are not administrators cannot create such links. Off by default.
3. **By username.** Sends an invitation to an existing account; it appears in their Reading rooms page to accept or decline.

Sign-in respects `?next=` so an invited person returns to their invitation. `next` is validated to same-site paths only (see `src/utils/redirect.ts`).

There is no email: the app has no mail server configured, so links are shared by you (copy, or the system share sheet on phones).

### Sharing annotations

Annotations made in the viewer are published **one record per annotation** (`room_annotations`), so several people can mark up at once without overwriting each other. Only the author can change an annotation; the owner can delete any. Deleting a highlight deletes its discussion.

In the viewer (`src/readers/roomSync.ts`):

- opening a room imports every shared annotation into the viewer;
- an annotation you make is published about a second after you finish, with the highlighted words extracted so the side panel can quote them;
- changes from others are applied to the viewer as they arrive.

The decision logic (who wrote what, and not echoing a remote change back to the server) is in `roomSyncCore.ts` and is unit-tested separately from the viewer.

**Known limit:** the viewer lets you edit someone else's annotation on your own screen. That edit is not sent (the ledger refuses to publish anything you did not author), so it stays local until you reload.

### Discussion

Comments attach to a highlight (a thread), to a page, or to the room (chat). A reply keeps the conversation of the comment it answers and shows a short quote of it. Deleting a comment leaves a "deleted" placeholder so replies keep their place. "Save to my notes" copies someone's highlight into your own notes, once.

### Live updates

`GET /api/v1/rooms/:id/events` is a server-sent-events stream. The client uses `fetch` rather than `EventSource` so the access token travels in a header, not in the URL.

- Durable events (annotation, comment, membership changes) are written to `room_events` and carry an id. A client that reconnects sends the last id it saw and the server replays what it missed (if it missed more than 500, it is told to refetch).
- Presence (who is online, which page) is **not stored**. It is held in memory in `src/server/api/hub.ts` and announced as people connect and turn pages.
- The live hub is in memory, which is correct for the single-process deployment SQLite implies. Running several app instances behind one database would need a shared pub/sub in place of the hub.

Unread counts come from `room_events` after your last read marker, ignoring your own actions; a newcomer starts at "now".

### Room progress vs. your own progress

Where you are in a room is stored per room (`room_members`) and does not change your library progress for that book, or your reading streak. The room reopens where you left off *in the room*.

## Not built (deliberately)

- Email invitations and notifications (no mail server).
- Roles beyond owner/member, read-only members.
- Editing someone else's annotation, and merge-editing of the same annotation by two people (last save per annotation wins).
- Typing indicators, reactions, mentions.
