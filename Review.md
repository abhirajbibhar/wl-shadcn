# Review.md: Web Libris (wb-shadcn)

A review of the app as it stands in `wb-shadcn-database-and-rooms.zip`. Work through it top to bottom, one item at a time.

## How I reviewed it

- Read the server (Hono API, SQLite repositories), the client (pages, hooks, reader) and the docs.
- Ran `npm ci`, `tsc --noEmit` and `vitest run` on the code as delivered. **Typecheck is clean and all 176 tests pass.** So the problems below are *behaviour* problems that the type system and the current tests cannot see. That is why they went unnoticed.
- I did not run the app in a browser. Every item says **Verified** (confirmed by reading the exact code path) or **Check** (I believe it from the code, but confirm it in the browser before fixing).

Effort tags: 🟢 under 2 hours · 🟡 about a day · 🔴 several days

Priority tags: **P0** breaks something users do every day · **P1** a feature that looks finished but is not · **P2** polish or hardening

---

## Part 1: Things that exist but do not work

### 1.1 Rating is saved but the book page never shows it. P0 🟢 Verified

**What you see:** you click a star on the book page, nothing visibly changes. After a full reload the rating is there.

**Why:** the rating *is* stored correctly. `PUT /api/v1/books/personal-rating` → `books.setRating` → `user_books.personal_rating` works, and the library list returns it. The bug is a stale cache on the client:

- The book page reads from `useBook(id)`, whose query key is `['book', id]` (`src/hooks/useApi.ts`).
- `useUpdatePersonalRating` only invalidates `['books']` (the list).
- React Query matches keys by prefix, and `['book', 12]` does not start with `'books'`, so the book page keeps the old object and the stars never fill in.

**Fix:**
- In `useUpdatePersonalRating`, `useUpdateBookStatus` and `useUpdateBookShelves`, also invalidate (or `setQueryData`) the single-book key. Best: add a `queryKeys.book(id)` helper and use it everywhere so the two keys cannot drift apart again.
- Better still, update optimistically: set the new rating in the cache immediately and roll back on error.
- Use the server response. The endpoint already returns `[{ bookId, personalRating }]`, so you can patch both caches from it with no refetch.

**Done when:** clicking a star fills the stars instantly, the grid/table rating column and the Rating filter update without a reload, and a test covers it.

### 1.2 The rating control itself is incomplete. P1 🟢 Verified

Once 1.1 is fixed, the control still has gaps:

- [ ] **You cannot remove a rating.** The server accepts `null`, but clicking the same star again does nothing. Add "click the current rating to clear it" or a small "Clear" button.
- [ ] **No half stars.** The server stores 0–10 and the UI divides by 2, so half-star support is only a UI change. Right now every rating is an even number, which leaves half the scale unused.
- [ ] **No hover preview** and no keyboard support (arrow keys). The buttons are individually tabbable but there is no radiogroup semantics, so screen readers hear five unrelated buttons. Use `role="radiogroup"` with `aria-checked`.
- [ ] **Rating can only be set on the detail page.** Add it to the bulk-selection bar in the book browser (the API already takes a list of ids) and optionally to the card on hover.
- [ ] **Cards do not show the rating.** Only the table view has a Rating column.
- [ ] **The Rating filter does not match the stars.** `src/utils/filters.ts` builds ten options labelled "1" to "10", while the UI shows five stars. Label them as stars (for example "4.5★") or group by whole star.
- [ ] **Rating and status are not linked.** Rating a book "Read"-less is allowed. Decide whether rating should prompt "mark as Read?" (optional).
- [ ] Rating is private per user (good). If you ever want "average rating in this library", it needs a new query.

### 1.3 Read status has the same stale-cache bug. P0 🟢 Verified

`useUpdateBookStatus` also invalidates only `['books']`. The status dropdown on the book page is a *controlled* select (`value={book.readStatus}`), so after you pick a new status it **snaps back to the old one** until you reload. Same root cause and same fix as 1.1. The same applies to shelf assignment (`useUpdateBookShelves`).

### 1.4 Status is never updated by reading. P1 🟡 Verified

Nothing on the server or the client changes `readStatus` when you read. I searched for it: the only automation is that choosing `READ` by hand sets `dateFinished`.

Consequences:
- A book you read to the last page stays "Unset" or "Unread" forever, and has no `dateFinished`.
- The dashboard's "Continue reading" list filters out `READ` books and keeps anything with progress between 0 and 100, so it works by accident for in-progress books but finished ones need manual action.
- `dateFinished` is the base for any stats page (see 2.x), so it will be empty.

**Fix:** in `POST /books/progress`, when a book has `UNSET`/`UNREAD`/`PAUSED` status and progress moves above 0, set `READING`. When the last page is reached, offer (toast with "Mark as Read") rather than forcing it, or add a user setting "Auto-mark as read at 100%". Reaching the last page of a PDF is not always "finished" (appendices, index), so asking is safer.

### 1.5 Progress does not refresh the lists. P1 🟢 Verified

`useProgressSaver` (`src/readers/progress.ts`) writes the response into `['book', id]` only. The `['books']` list, which feeds the dashboard, cards and "Continue reading", is not touched, and the global `staleTime` is 30 seconds (`src/routes/__root.tsx`). So after reading and going back, the dashboard resume card and the progress bars on covers can be up to 30 seconds out of date.

**Fix:** on reader unmount (the saver already flushes there), `invalidateQueries({ queryKey: ['books'] })` and the streak/activity keys, or patch the list cache from the response.

Related, in the same file:
- Progress is saved on a 1.5 s debounce, on unmount and on `pagehide`. The `pagehide` path uses a raw `fetch` with the access token captured at that moment. If the access token has expired (long reading session), that final save is rejected with 401 and silently lost, because the raw fetch has no refresh logic. Same for the PDF itself: `PdfReader` captures `tokenStore.access` **once** when the viewer mounts and passes it as a header, so a long session can fail on later range requests. The access token lives 12 hours (`ACCESS_TOKEN_TTL`), so this only bites when a book tab stays open past that (or a laptop sleeps overnight with the reader open). Low odds, but the failure is silent, so it is worth handling. 🟡

### 1.6 Page count is never filled in. P1 🟢 Verified

`metadata.pageCount` exists in the types, the "Pages" row on the book page, the Page Count filter, and the dashboard's "page X of Y" text. But `src/utils/extract.ts` reads title, author, subject and keywords from the PDF and renders a cover, and **never sets `pageCount`** (it already has `doc.pages.length` right there). So for every uploaded book those three features show nothing.

**Fix:** set `metadata.pageCount = doc.pages.length` in `extractPdf`. Then add a one-off backfill for existing books, either a "Re-read metadata" maintenance button in Settings, or have the reader send the page count once on first open (the annotation sync already sends `pageCount` to the server, so a book that has been opened has the number in `annotation_sets`).

### 1.7 Metadata editing is mostly missing in the UI. P1 🟡 Verified

The roadmap file (`Addition.md`, item 2.1) says "I found no route that updates metadata". That is out of date: `PATCH /api/v1/books/:id` exists and validates every field. But the book page only lets you edit the **description**. You cannot edit title, subtitle, authors, series name/number, publisher, date, ISBN, language, categories, tags or moods, even though tags and categories feed filters and search.

**Fix:** an "Edit details" dialog on the book page (uses the existing `useUpdateBookMetadata`). Also add **replace cover**: there is a cover upload at upload time but no route to change it afterwards.

### 1.8 No way to download a book from its page. P1 🟢 Verified

The download endpoint (`GET /books/:id/file`) and the `canDownload` permission both exist, but `BookDetailPage` has no Download button. The only "Download" button is in `ReaderPage` for non-PDF formats, which can never be reached because the app only accepts PDFs. Add a Download button that respects `canDownload`.

### 1.9 The table view has two real bugs. P1 🟢 Verified

In `src/pages/BookBrowserPage.tsx`:
- **Blank table after searching or filtering.** `tablePage` is never reset (`setTablePage(0)` appears nowhere). If you are on page 3 and then type a search that returns 10 books, `totalPages` is 1 so the pager disappears, but `pagedRows` still slices from page 3 and returns nothing: an empty table with no way back. Reset `tablePage` to 0 whenever `search`, `filters`, `sortField`, `sortDir` or the entity changes.
- **"Select all" selects every page, not just the visible one.** The header checkbox selects all `sorted` books (all pages) while only 50 are visible, so a bulk delete can hit books the user cannot see. Select the visible page, with an explicit "Select all N books" link.
- Table rows cannot be opened by clicking the row (only the title link), and the table has no sortable column headers even though `toggleSort` is written. **Check:** `toggleSort` is defined but I could not find it wired to any header.
- Unused import `Progress` (dead code).

### 1.10 Saved reader preferences are not used. P1 🟢 Verified

The README promises "Reader preferences are saved per browser", and `src/readers/settings.ts` implements fit and zoom storage with tests. **Nothing uses it**: `useReaderSettings` has no callers (only the test imports `loadReaderSettings`). `ReaderChrome.tsx` (header, footer, icon buttons, settings row) is likewise not imported anywhere. These look like leftovers from a custom reader that was replaced by EmbedPDF. Either delete both (and fix the README) or reconnect them to something real, for example remembering the last zoom/scroll mode per user.

Also: the reader theme follows the app theme only **at the moment a book is opened** (comment in `PdfReader.tsx`). Switching light/dark mid-read does nothing until you reopen it.

### 1.11 Small mismatches between docs/roadmap and code. P2 🟢 Verified

- `Addition.md` is out of date and should be rewritten from this file. It says 7.2 (move to SQLite) and 7.4 (per-user reading state) are to do, but both are done. It says 1.4 needs a "sign out everywhere" button, but `logout-all` exists in the API and in Settings. It refers to `test/store.test.ts`, which no longer exists.
- Item **0.3** is ticked as done, but `src/server/api/index.ts` still returns a hardcoded `'0.1.0'`.
- Item **0.4** is ticked as done and the README says "MIT License (`./LICENSE`)", but **there is no LICENSE file** in the zip.
- A comment in the CSP code still says the app "loads PrimeReact from jsdelivr". The app no longer uses PrimeReact, so `https://cdn.jsdelivr.net` in `script-src` is probably not needed and can be removed (a smaller attack surface).
- Several `pi-…` icon names (PrimeIcons) remain as keys that are mapped to Lucide icons, a leftover naming from the migration.
- Deleting uses `window.confirm()` in several places (book page, bulk delete). It works but looks out of place next to your shadcn `AlertDialog`, and the dialog is available in `components/ui`.

---

## Part 2: Features I think you should add

Ordered by how much they improve daily use. Items already in `Addition.md` are marked *(in roadmap)*.

### Reading experience

- [ ] **Bookmarks** 🟡 *(in roadmap 3.2)*. Add/remove at the current page; list them in a side panel and on the book page. A small `bookmarks` table (user, book, page, label, created). Check first whether EmbedPDF's UI already offers a bookmark panel (see Part 4).
- [ ] **Reading-time tracking** 🟡 *(3.1)*. Count active seconds (pause when the tab is hidden or idle), store per user per book per day. This unlocks real stats and daily goals.
- [ ] **Save status in the reader** 🟢 *(3.4)*. Annotation saving already shows a badge; add the same for progress ("Progress saved / Offline"). This also makes the token-expiry issue in 1.5 visible instead of silent.
- [ ] **Table of contents / outline and thumbnails** 🟢. Check whether the EmbedPDF UI exposes these by config before building anything.
- [ ] **Jump to last position confirmation**. The reader silently scrolls to the saved page. A short "Resumed at page 142" toast with a "Start from page 1" action is friendlier, and it matters when two devices disagree.
- [ ] **Highlight colours, tags, and an "all highlights" page with filters** 🟡 *(3.3)*. Highlights currently reach the Notes page through "import annotations"; check that flow end to end.
- [ ] **Export notes/highlights as Markdown** 🟢 *(3.3 / 5.2)*. Quotes already export to CSV/JSON (`/quotes/export`); notes and highlights do not. Reuse `csv.ts` and the quotes export pattern.

### Library and organisation

- [ ] **Edit details + cover replace** (see 1.7). This is the biggest gap in the library.
- [ ] **Fetch metadata by ISBN/title** 🟡 *(2.2)*, server-side via Open Library so the CSP stays tight.
- [ ] **Duplicate detection on upload** 🟡 *(2.3)*. Store a SHA-256 on each book; offer Skip / Keep both / Replace. Also stops accidental double uploads from the folder picker.
- [ ] **Better search** 🟡 *(2.4)*. Include description, tags, categories and **annotation/highlight text**; rank title and author above the rest. Then a **Ctrl/Cmd+K command palette** *(2.5)*; you already ship the shadcn `command` component.
- [ ] **Bulk edit** 🟢 *(2.6)*: rating, tags, series, language for the selected books.
- [ ] **Smart shelves / saved filters** 🟡 *(5.1)*.
- [ ] **Series awareness** 🟢 *(4.3)*: "next in series" on the dashboard; flag missing volumes using `seriesTotal`.
- [ ] **Full-text search inside a book** and across the library 🔴. EmbedPDF may provide in-document search; library-wide search needs text extraction at upload and an SQLite FTS5 table.
- [ ] **Collections beyond shelves**: "Want to read" queue with manual ordering (drag to reorder).

### Insights and motivation

- [ ] **Reading goals** 🟡 *(4.1)* and **stats page** 🟡 *(4.2)*: books finished per month, pages per day, time per day, average rating, status breakdown. Depends on 1.4 (status/`dateFinished`) and reading-time tracking.
- [ ] **Dashboard stats strip** 🟡 *(6.1)* using data you already have (streak, books read this year, goal progress).
- [ ] **Year in review** 🟡 *(4.4)*.
- [ ] The streak system exists; check that **reading in a room** counts towards it (rooms intentionally skip personal progress in `PdfReader`, so room reading may not feed the streak). 🟢 **Check.**

### Reading rooms

- [ ] **Room progress overview**: the room already tracks presence and page; add "who is ahead/behind" and "jump to where X is".
- [ ] **Browser notifications or an unread badge in the sidebar** for new comments (unread counts exist server-side).
- [ ] **Known limit from your own docs**: editing someone else's annotation on your screen stays local until reload. Consider making those annotations read-only in the viewer for non-authors so the UI does not mislead.
- [ ] **Rate-limit chat/comment posting** and cap message length server-side if rooms will ever hold more than trusted friends.

### Accounts and admin

- [ ] **Admin "reset password" for users** exists; add **"Forgot password? Ask your admin"** text on the login page *(6.8)*.
- [ ] **Audit/activity log** for admins (uploads, deletes, role changes). 🟡
- [ ] **Storage and library stats** in Settings (total size, books per library, biggest files).

### Interoperability

- [ ] **Library export (CSV/JSON)** 🟢 *(5.2)* and **Goodreads CSV import** 🟡 *(5.3)*. Without these there is no way to leave or to bring ratings over.
- [ ] **OPDS catalogue** 🟡 *(5.4)* for KOReader and other readers.
- [ ] **More formats** (EPUB, CBZ) 🔴. Today only PDF is supported, which is a product decision, not a bug. If you ever add EPUB you will need a second reader; the PDF viewer cannot render it.

### UI and accessibility

- [ ] **Replace `window.confirm`** with `AlertDialog` and add **undo toasts** after delete *(6.8)*.
- [ ] **Keyboard shortcuts**: `/` focus search, arrow keys in the grid, Enter to open *(6.2)*; `j/k` or arrows for pages in the reader (check what EmbedPDF already binds).
- [ ] **Virtualised grid** for large libraries *(6.2 / 7.1)*. `GET /books` returns every book on every load, and the client filters and sorts all of them. Fine up to a few thousand; plan pagination before you pass that.
- [ ] **Accessibility pass** *(6.7)*: rating radiogroup (1.2), focus return after dialogs, contrast in the gilt/green theme, `prefers-reduced-motion` for the hinged covers.
- [ ] **Auto (system) theme**, more themes *(6.4)*; **installable PWA** *(6.5)*; **mobile reader gestures** *(6.6)*.
- [ ] **Drag-and-drop upload anywhere** on the library page.

---

## Part 3: Security, reliability and deployment

From the code, in priority order. The first three matter most if the app is ever reachable from the internet.

- [ ] **P0 Login rate limiting** 🟡 *(1.1)*. `POST /auth/login` has no throttle. Add per-IP and per-username backoff with `429` and `Retry-After`.
- [ ] **P1 Tokens in URLs** 🟡 *(1.3)*. `?token=` is accepted for any API route (`src/server/api/index.ts`). URLs land in logs and history. Prefer short-lived signed URLs for assets or a cookie.
- [ ] **P1 Password hashing** 🟡 *(1.2)*. `PBKDF2_ITERATIONS = 100_000`. Raise it and rehash on login. The stored hash already carries its iteration count, so old hashes still verify.
- [ ] **P1 Refresh token rotation/revocation** 🟡 *(1.4)*. Refresh currently re-issues tokens but does not invalidate the old refresh token. `logout-all` (bumping `tokenVersion`) exists; plain logout only discards tokens on the client.
- [ ] **P2 CSP** 🟡 *(1.5)*. `script-src` allows `'unsafe-inline'` and `cdn.jsdelivr.net`. Move the inline theme bootstrap to a static file or use a nonce, and drop the CDN if nothing needs it. Note the PDF reader uses WebAssembly; test that a stricter CSP does not block it (it may need `'wasm-unsafe-eval'`).
- [ ] **P2 Upload validation** 🟡 *(7.3)*. Extension is checked, content is not. Check the `%PDF-` header, enforce a max size, and consider a per-user quota. Uploads are also sequential with no resume; large files over a bad connection will simply fail.
- [ ] **P2 Cover endpoint is unauthenticated by design** (`/covers/:id`). That is a deliberate trade-off for caching and is documented, but note that anyone who can guess ids can see the front cover of any book. Fine for a private library, not for a public one.
- [ ] **P2 Node's `node:sqlite` is experimental.** You documented this and isolated it in one file. Keep a calendar reminder to check Node release notes, and test your backup *restore* at least once.
- [ ] **Backups** 🟡 *(1.8)*: `npm run db:backup` is manual. Add a scheduled job and include the book files and covers (the script covers the database only).
- [ ] **Dockerfile + compose** 🟡 *(1.6)* and **CI** 🟢 *(1.7)*: neither exists in the zip. A GitHub Actions workflow running `typecheck`, `test` and `build` is an hour of work and would have caught nothing here (all green), which is exactly why Part 5 matters.
- [ ] **LICENSE file** 🟢 missing (see 1.11).
- [ ] **Version endpoint** reads the real version from `package.json` 🟢 (see 1.11).

---

## Part 4: PDF reader decision. Build from scratch, or use EmbedPDF's ready-made UI?

### Recommendation: keep using the EmbedPDF ready-made viewer. Do not build a reader from scratch.

**What you have today:** `@embedpdf/react-pdf-viewer` (the full ready-made `PDFViewer`) configured in `src/readers/PdfReader.tsx`. You already hide the tabs and the categories you do not want (`disabledCategories`), pass the theme, load the file with an auth header, and attach plugins through the registry for scroll/progress and annotations. You also use `@embedpdf/engines` (PDFium in WebAssembly) headlessly in `extract.ts` for metadata and covers. That is a good setup.

**Why not from scratch:**

1. **Rendering PDFs is the hard part, and you do not want to own it.** Page rendering, text layers for selection and search, zoom, fonts, scanned documents, huge files, annotation geometry: this is months of work, with a long tail of broken PDFs. You would be building it on the same PDFium engine anyway, so you would gain control but not quality.
2. **Your most valuable feature depends on the viewer's annotation model.** Highlights, notes, room sharing and the sidecar sync (`annotationController.ts`, `roomSync.ts`) all work by importing/exporting the viewer's annotations. A custom viewer means rewriting all of it, plus the 24+ tests around it.
3. **Your time is better spent on Part 1 and Part 2.** The reader already works. Most of what is broken or missing is in the library and data layer.

**What to do instead:**

- **Use the ready-made UI as the default** and customise through its config: hide what you do not need, keep the toolbar close to what readers expect.
- **Add your own features around it through the plugin registry**, not by replacing the UI. Bookmarks, reading-time tracking, page count, "resume" and room presence are all plugin-level events (you already use `onPageChange` and `onLayoutReady`). This gives you the custom behaviour without owning the renderer.
- **If a specific part of the UI is not good enough**, EmbedPDF is modular. You can move to its headless plugin API for that one part (for example a custom bottom page bar or a custom sidebar) while keeping the engine. That is the middle path: most of the control, a fraction of the cost.
- **Only consider a full custom reader if** you need something the library cannot do, such as a completely different reading model (reflowable text, EPUB-style pagination), or deep branding of every control. Even then, start from EmbedPDF's headless packages rather than raw PDFium.

**Things to check in EmbedPDF's own docs before building features yourself** (I could not verify these from your code, so treat as questions, not facts):

- Does the ready-made UI already include bookmarks, an outline/table of contents, thumbnails and in-document search? If so, enable them instead of building them.
- Can the theme be switched at runtime (to fix the "theme applies on next open" limitation in 1.10)?
- Is there a supported way to refresh the file request headers when the access token changes (to fix the token-expiry risk in 1.5)? If not, route the file through a short-lived signed URL (Part 3, tokens in URLs) so no header is needed at all.
- Licence and version policy: you pin an exact version (`2.15.1`). Read the changelog before each upgrade, since your sync code relies on the viewer's annotation data shape.

**Risks of staying with the ready-made UI (so you go in with open eyes):**

- You are tied to its release cycle and its annotation format. Mitigation: keep the pin, and keep your annotation encode/decode logic tested (it is).
- WASM payload is large. You lazy-load the reader, which is right; keep it that way.
- Design consistency: the viewer's chrome will not look exactly like your gilt/green shadcn theme. The theme preference helps; beyond that you accept some difference, or use the headless route for the parts that matter most.

---

## Part 5: Why nothing caught these, and what to add

All 176 tests pass because they test the server, the database and pure helpers. None of them touch the React Query cache or the pages, which is exactly where 1.1, 1.3, 1.5 and 1.9 live.

- [ ] **Add component/hook tests** (Vitest + Testing Library) for: rating updates the book page; status select keeps the new value; progress updates the list; table pager resets on search. Each is a short test and would have failed on this code.
- [ ] **Add one end-to-end smoke test** (Playwright): log in → upload a PDF → open it → turn a page → rate it → reload → check rating, progress and status. This single test covers most of Part 1.
- [ ] **One cache-key module.** Define all query keys in one place (`queryKeys.book(id)`, `queryKeys.books`, …) and make every mutation go through a helper that knows which keys to refresh. Most of the Part 1 bugs are the same mistake repeated.
- [ ] **Server tests for progress side effects** once 1.4 lands (status moves to Reading, `dateFinished` set).

---

## Suggested order of work

1. **Day 1, the "it looks broken" fixes:** 1.1, 1.3, 1.5 (cache keys), 1.9 (table), then 1.2 (rating polish). Add the hook tests from Part 5 as you go.
2. **Day 2:** 1.6 (page count + backfill), 1.8 (download button), 1.4 (status automation).
3. **Day 3–4:** 1.7 (edit details + cover replace), then Part 3 P0/P1 (rate limiting, tokens, hashing).
4. **Then features:** bookmarks, reading time, stats and goals, ISBN lookup, duplicates, search and Cmd+K.
5. **Housekeeping any time:** 1.10 (delete dead reader code or reconnect it), 1.11 (README, LICENSE, version, rewrite `Addition.md` from this file), Dockerfile and CI.

Run `npm run typecheck && npm test` after every item, and commit one item at a time.
