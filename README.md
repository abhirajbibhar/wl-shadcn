# Web Libris

A self-hosted web library for your PDF books and documents. Upload your files, organise them into libraries and shelves, read them in the browser, and keep track of your reading, highlights, quotes and notes.

Web Libris is a client-rendered app built on **TanStack Start** with its own **Hono** API running on the same origin. Everything is stored on disk, so there is no external database to set up.

## Features

- **Format:** PDF.
- **Built-in reader:** PDF through [EmbedPDF](https://www.embedpdf.com/), with page navigation, zoom and fit controls. Reader preferences are saved per browser.
- **Organisation:** multiple libraries, personal shelves, series and author browsers, an "Unshelved" view, filters, sorting, and grid or table views.
- **Reading progress:** progress is saved per reader and book, with read statuses (Unread, Reading, Re-reading, Read, Paused, Abandoned and more) and personal ratings.
- **Annotations:** highlights and notes inside books, kept per reader in the database.
- **Reading rooms:** read one book together. Everyone sees the same highlights and notes live, can reply to each other on any highlight, chat, and see who is online and on which page. Invite people by link or username. See [docs/reading-rooms-and-database.md](docs/reading-rooms-and-database.md).
- **Journal and streaks:** a daily reading streak, a "today plan" and a notebook for day-by-day book notes.
- **Quotes:** save and browse favourite quotes.
- **Users and permissions:** an admin plus extra users, each with fine-grained permissions (upload, download, delete books, edit metadata, manage libraries, manage users) and optional per-library access.
- **Themes:** light and dark (shadcn/ui, neutral).
- **Responsive UI** with a collapsible sidebar and a mobile drawer.

## Tech stack

| Area | Technology |
| --- | --- |
| App framework | TanStack Start (SPA mode), TanStack Router, TanStack Query |
| UI | React 19, shadcn/ui (Radix + Tailwind CSS v4) |
| API | Hono (served under `/api` on the same origin) |
| Auth | JWT (`jose`), PBKDF2 password hashing |
| Reader | `@embedpdf/react-pdf-viewer` |
| Database | SQLite via Node's built-in `node:sqlite` (no native module to build) |
| File storage | Local filesystem for PDFs and covers, behind an R2-compatible bucket abstraction |
| Tooling | TypeScript, Vite, Nitro, Vitest |

## Getting started

### Requirements

- Node.js **22 or newer**
- npm

### Install and run

```bash
git clone https://github.com/abhirajbibhar/web-libris.git
cd web-libris
npm install
cp .env.example .env      # then edit it (see below)
npm run dev
```

Open <http://localhost:3000> and sign in with the `ADMIN_USER` and `ADMIN_PASSWORD` from your `.env`.

### Configuration

Settings are read from `.env` (real environment variables take priority).

| Variable | Required | Description |
| --- | --- | --- |
| `JWT_SECRET` | Yes | Secret used to sign access and refresh tokens. Use a long random value. |
| `ADMIN_USER` | First run | Username of the first admin account. |
| `ADMIN_PASSWORD` | First run | Password of the first admin account. |
| `WEB_LIBRIS_DATA_DIR` | No | Where books, covers and the database are stored. Defaults to `./.data`. |
| `WEB_LIBRIS_DB_FILE` | No | Path of the SQLite database. Defaults to `<data dir>/libris.db`. |

Generate a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

**First sign-in:** when no user exists yet, the first login with `ADMIN_USER` / `ADMIN_PASSWORD` creates the admin account and a default library called "General". After that these values are ignored, so you should remove them from `.env`. Manage further accounts from **Settings → Users**.

### Production build

```bash
npm run build     # builds the app, then type-checks
npm start         # runs .output/server/index.mjs
```

Make sure `JWT_SECRET` is set and the data directory is on persistent storage.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server on port 3000 |
| `npm run build` | Production build plus type-check |
| `npm start` | Run the production build |
| `npm run preview` | Preview the build with Vite |
| `npm run typecheck` | Type-check only |
| `npm test` | Run the Vitest suite once |

## Data and backups

The data directory (`./.data` by default) holds two kinds of thing:

- **`libris.db`**: the SQLite database. Users, libraries, shelves, book records, each reader's progress, notes, highlights, quotes, the notebook, reading streaks, and everything about reading rooms.
- **Book files and covers**: ordinary files (PDFs are too large to belong in a database).

**Back up both.** For the database use the built-in command, which is safe while the app is running:

```bash
npm run db:backup                    # writes <data dir>/backups/libris-<timestamp>.db
npm run db:backup -- /mnt/nas/lib.db # or a path you choose
```

Do not simply copy `libris.db`: the database runs in WAL mode, so recent writes can sit in a side file and a plain copy may be incomplete. The command writes a complete snapshot and checks its integrity. To restore, stop the app and put the backup at `libris.db`.

**Upgrading from the JSON-file version:** nothing to do. On first start, if the database is empty and the old `data/index.json` is present, everything is imported in one transaction (accounts, books, notes, quotes, notebook days including hand-written sections, streaks, annotations). The old files are left untouched, so they remain a backup. See the docs for exactly how shared state was mapped to per-reader state.

Do not commit the data directory; it is already in `.gitignore`.

## Project structure

```
src/
  routes/       File-based routes (pages and the /api catch-all)
  pages/        Page components (dashboard, browsers, detail, settings, ...)
  components/   Reusable UI pieces (cards, dialogs, filters, ...)
  readers/      PDF reader, progress and annotation sync
  layout/       App shell: sidebar, topbar, brand
  hooks/        Data hooks built on TanStack Query
  api/          Client-side API helpers and types
  auth/         Auth context and route guard
  theme/        Light/dark theme handling
  utils/        Filtering, sorting, dates, streaks, formatting
  server/
    app.ts      Entry point for API requests
    env.ts      Environment and storage bindings
    r2.ts       Filesystem bucket (R2-compatible)
    api/        Hono app, auth, store and route modules
public/         Static assets and themes
test/           API, auth, store and annotation tests
```

## API overview

All endpoints are under `/api/v1`. Everything except setup status, login, refresh and version requires a bearer token.

- **Auth:** `POST /auth/login`, `POST /auth/refresh`, `GET /setup/status`
- **Books:** list, detail, file download, cover, upload, delete, status, rating, progress and shelf assignment
- **Libraries and shelves:** create, rename and delete
- **Users:** list, create, update, reset password and delete (admin or `canManageUsers`)
- **Annotations, quotes, journal and notebook:** per-user data routes
- **Reading rooms:** rooms, members, invite links and invitations, shared annotations, comments, presence, and a live event stream (`GET /rooms/:id/events`, server-sent events)

Book covers are also served from `/covers/:id` without authentication so they can be cached.

## Contributing

1. Create a branch for your change.
2. Run `npm run typecheck` and `npm test` before opening a pull request.
3. Planned work and ideas are tracked in [`Addition.md`](./Addition.md).

## License

Released under the [MIT License](./LICENSE).
