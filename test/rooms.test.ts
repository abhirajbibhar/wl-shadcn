import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import app from '../src/server/api/index';
import { getDb } from '../src/server/api/context';
import { MockR2Bucket, asBucket } from './mock-r2';

let bucket: MockR2Bucket;
let env: Record<string, unknown>;
const aborts: AbortController[] = [];

const req = (path: string, token: string | null, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (init.body && typeof init.body === 'string') headers.set('Content-Type', 'application/json');
  return app.request(path, { ...init, headers }, env);
};
const j = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;

async function login(username: string, password = 'password123'): Promise<string> {
  const res = await req('/api/v1/auth/login', null, j('POST', { username, password }));
  expect(res.status).toBe(200);
  return (await json(res)).accessToken;
}
async function makeUser(admin: string, username: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await req('/api/v1/users', admin, j('POST', { username, name: username[0].toUpperCase() + username.slice(1), email: `${username}@x.test`, password: 'password123', ...extra }));
  expect(res.status).toBe(201);
  return login(username);
}
async function upload(token: string, title: string, libraryId = 1): Promise<number> {
  const form = new FormData();
  form.set('file', new File([new Uint8Array([37, 80, 68, 70])], `${title}.pdf`, { type: 'application/pdf' }));
  form.set('libraryId', String(libraryId));
  form.set('metadata', JSON.stringify({ title }));
  const res = await req('/api/v1/files/upload', token, { method: 'POST', body: form });
  expect(res.status).toBe(201);
  return (await json(res)).id;
}
const newRoom = async (token: string, bookId: number, name = 'Club') => json(await req('/api/v1/rooms', token, j('POST', { bookId, name })));
const newLink = async (token: string, roomId: number, body: Record<string, unknown> = {}) => json(await req(`/api/v1/rooms/${roomId}/invites`, token, j('POST', body)));
const ann = (id = 'a1', extra: Record<string, unknown> = {}) => ({ page: 3, kind: 'highlight', quote: 'Fear is the mind-killer', color: '#ffff00', payload: { annotation: { id } }, ...extra });

/** Read a server-sent-event stream until `until(frames)` is true (or time runs out). */
async function listen(token: string, roomId: number, query = '') {
  const ac = new AbortController();
  aborts.push(ac);
  const res = await req(`/api/v1/rooms/${roomId}/events${query}`, token, { signal: ac.signal });
  expect(res.status).toBe(200);
  expect(res.headers.get('Content-Type')).toContain('text/event-stream');
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const frames: { id?: string; event: string; data: any }[] = [];
  const pump = async (until: () => boolean, ms = 1500) => {
    const end = Date.now() + ms;
    while (!until() && Date.now() < end) {
      const chunk = await Promise.race([reader.read(), new Promise<null>(r => setTimeout(() => r(null), 100))]);
      if (!chunk) continue;
      if (chunk.done) break;
      buf += dec.decode(chunk.value);
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const raw = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const ev = /^event: (.*)$/m.exec(raw)?.[1];
        const data = /^data: (.*)$/m.exec(raw)?.[1];
        if (ev && data) frames.push({ id: /^id: (.*)$/m.exec(raw)?.[1], event: ev, data: JSON.parse(data) });
      }
    }
    return frames;
  };
  return { frames, pump, close: () => ac.abort() };
}

let admin: string;
let ann_: string; // owner "ann" (regular reader with library access)
let ben: string;
let bookId: number;

beforeEach(async () => {
  bucket = new MockR2Bucket();
  env = { Library: asBucket(bucket), ENVIRONMENT: 'development', JWT_SECRET: 'test-jwt-secret', ADMIN_USER: 'admin', ADMIN_PASSWORD: 'password123' };
  admin = await login('admin', 'password123');
  ann_ = await makeUser(admin, 'ann');
  ben = await makeUser(admin, 'ben');
  bookId = await upload(admin, 'Dune');
});
afterEach(() => {
  for (const a of aborts.splice(0)) a.abort();
});

describe('rooms: access', () => {
  it('lets a reader start a room on a book they can open, and keeps it private to members', async () => {
    const room = await newRoom(admin, bookId, 'Dune club');
    expect(room).toMatchObject({ name: 'Dune club', role: 'owner', memberCount: 1, book: { id: bookId } });

    expect(await json(await req('/api/v1/rooms', admin))).toHaveLength(1);
    // A non-member sees nothing, and cannot tell the room exists.
    expect(await json(await req('/api/v1/rooms', ben))).toEqual([]);
    expect((await req(`/api/v1/rooms/${room.id}`, ben)).status).toBe(404);
    expect((await req(`/api/v1/rooms/${room.id}/annotations`, ben)).status).toBe(404);
    expect((await req(`/api/v1/rooms/${room.id}/events`, ben)).status).toBe(404);
  });

  it('refuses a book the reader cannot open, and unauthenticated calls', async () => {
    const lib = await json(await req('/api/v1/libraries', admin, j('POST', { name: 'Private' })));
    const hidden = await upload(admin, 'Secret', lib.id);
    // Ann may only see library 1.
    const annUser = (await json(await req('/api/v1/users', admin))).find((u: any) => u.username === 'ann');
    await req(`/api/v1/users/${annUser.id}`, admin, j('PUT', { assignedLibraryIds: [1] }));
    expect((await req('/api/v1/rooms', ann_, j('POST', { bookId: hidden }))).status).toBe(404);
    expect((await req('/api/v1/rooms', null)).status).toBe(401);
  });

  it('removing the book removes its rooms', async () => {
    const room = await newRoom(admin, bookId);
    await req(`/api/v1/books?ids=${bookId}`, admin, { method: 'DELETE' });
    expect((await req(`/api/v1/rooms/${room.id}`, admin)).status).toBe(404);
  });
});

describe('rooms: joining by link', () => {
  it('previews publicly, then an existing reader joins', async () => {
    const room = await newRoom(admin, bookId, 'Dune club');
    const link = await newLink(admin, room.id);
    expect(link.url).toBe(`/join/${link.token}`);
    expect(link.status).toBe('ok');

    const preview = await json(await req(`/api/v1/invites/${link.token}`, null)); // no login needed
    expect(preview).toMatchObject({ state: 'ok', room: { name: 'Dune club', memberCount: 1 }, book: { title: 'Dune' }, allowSignup: false });
    expect(JSON.stringify(preview)).not.toContain('payload');

    const joined = await json(await req(`/api/v1/invites/${link.token}/accept`, ben, j('POST')));
    expect(joined).toMatchObject({ roomId: room.id, joined: true });
    expect((await json(await req(`/api/v1/rooms/${room.id}`, ben))).memberCount).toBe(2);
  });

  it('joining twice is harmless and does not use up the link', async () => {
    const room = await newRoom(admin, bookId);
    const link = await newLink(admin, room.id, { maxUses: 1 });
    await req(`/api/v1/invites/${link.token}/accept`, ben, j('POST'));
    const again = await json(await req(`/api/v1/invites/${link.token}/accept`, ben, j('POST')));
    expect(again.joined).toBe(false);
    const list = await json(await req(`/api/v1/rooms/${room.id}/invites`, admin));
    expect(list.links[0]).toMatchObject({ uses: 1, status: 'used_up' });
  });

  it('enforces the use limit, expiry and revocation', async () => {
    const room = await newRoom(admin, bookId);
    const one = await newLink(admin, room.id, { maxUses: 1 });
    await req(`/api/v1/invites/${one.token}/accept`, ann_, j('POST'));
    expect((await req(`/api/v1/invites/${one.token}/accept`, ben, j('POST'))).status).toBe(410);
    expect((await json(await req(`/api/v1/invites/${one.token}`, null))).state).toBe('used_up');

    const stale = await newLink(admin, room.id);
    const db = await getDb(env as never);
    db.run("UPDATE room_invites SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?", stale.id);
    expect((await req(`/api/v1/invites/${stale.token}/accept`, ben, j('POST'))).status).toBe(410);

    const live = await newLink(admin, room.id);
    expect((await req(`/api/v1/rooms/${room.id}/invites/${live.id}`, admin, { method: 'DELETE' })).status).toBe(204);
    expect((await req(`/api/v1/invites/${live.token}/accept`, ben, j('POST'))).status).toBe(410);
    expect((await req('/api/v1/invites/not-a-real-token', null)).status).toBe(404);
    expect((await req('/api/v1/invites/not-a-real-token/accept', ben, j('POST'))).status).toBe(404);
  });

  it('validates link options', async () => {
    const room = await newRoom(admin, bookId);
    for (const bad of [{ expiresInDays: 0 }, { expiresInDays: 400 }, { maxUses: 0 }, { maxUses: 'x' }]) {
      expect((await req(`/api/v1/rooms/${room.id}/invites`, admin, j('POST', bad))).status).toBe(400);
    }
    const forever = await newLink(admin, room.id, { expiresInDays: null });
    expect(forever.expiresAt).toBeNull();
  });

  it('only the owner invites, unless the owner lets members invite', async () => {
    const room = await newRoom(admin, bookId);
    const link = await newLink(admin, room.id);
    await req(`/api/v1/invites/${link.token}/accept`, ben, j('POST'));
    expect((await req(`/api/v1/rooms/${room.id}/invites`, ben, j('POST'))).status).toBe(403);
    expect((await req(`/api/v1/rooms/${room.id}/invites`, ben)).status).toBe(403);
    await req(`/api/v1/rooms/${room.id}`, admin, j('PATCH', { membersCanInvite: true }));
    expect((await req(`/api/v1/rooms/${room.id}/invites`, ben, j('POST'))).status).toBe(201);
  });
});

describe('rooms: guests created from a link', () => {
  const signup = (token: string, body: Record<string, unknown> = {}) =>
    req(`/api/v1/invites/${token}/signup`, null, j('POST', { username: 'gwen', name: 'Gwen', password: 'password123', ...body }));

  it('only an administrator can make a link that creates accounts', async () => {
    const room = await newRoom(ann_, bookId);
    const denied = await req(`/api/v1/rooms/${room.id}/invites`, ann_, j('POST', { allowSignup: true }));
    expect(denied.status).toBe(403);
    const admRoom = await newRoom(admin, bookId);
    expect((await newLink(admin, admRoom.id, { allowSignup: true })).allowSignup).toBe(true);
  });

  it('refuses sign-up on an ordinary link, and creates no account', async () => {
    const room = await newRoom(admin, bookId);
    const link = await newLink(admin, room.id);
    expect((await signup(link.token)).status).toBe(403);
    expect((await req('/api/v1/auth/login', null, j('POST', { username: 'gwen', password: 'password123' }))).status).toBe(401);
  });

  it('creates a restricted guest who can read this room\u2019s book and nothing else', async () => {
    const other = await upload(admin, 'Not in the room');
    const room = await newRoom(admin, bookId);
    const link = await newLink(admin, room.id, { allowSignup: true });
    const res = await signup(link.token);
    expect(res.status).toBe(201);
    const { accessToken, user, roomId } = await json(res);
    expect(user).toMatchObject({ username: 'gwen', isGuest: true });
    expect(user.permissions).toMatchObject({ admin: false, canUpload: false, canManageLibrary: false });
    expect(roomId).toBe(room.id);

    // Can read the room and its book...
    expect((await req(`/api/v1/rooms/${room.id}`, accessToken)).status).toBe(200);
    expect((await req(`/api/v1/books/${bookId}`, accessToken)).status).toBe(200);
    const file = await req(`/api/v1/books/${bookId}/file`, accessToken);
    expect(file.status).toBe(200);
    // ...but sees no library, no other books, and cannot upload or start rooms.
    expect(await json(await req('/api/v1/libraries', accessToken))).toEqual([]);
    expect(await json(await req('/api/v1/books', accessToken))).toEqual([]);
    expect((await req(`/api/v1/books/${other}`, accessToken)).status).toBe(404);
    expect((await req(`/api/v1/books/${other}/file`, accessToken)).status).toBe(404);
    expect((await req('/api/v1/rooms', accessToken, j('POST', { bookId }))).status).toBe(403);
    const form = new FormData();
    form.set('file', new File([new Uint8Array([1])], 'x.pdf'));
    form.set('libraryId', '1');
    expect((await req('/api/v1/files/upload', accessToken, { method: 'POST', body: form })).status).toBe(403);
    expect((await req('/api/v1/users', accessToken)).status).toBe(403);
  });

  it('rejects weak input and dead links without leaving an account behind', async () => {
    const room = await newRoom(admin, bookId);
    const link = await newLink(admin, room.id, { allowSignup: true, maxUses: 1 });
    expect((await signup(link.token, { password: 'short' })).status).toBe(400);
    expect((await signup(link.token, { username: 'x!' })).status).toBe(400);
    expect((await signup(link.token, { username: 'ben' })).status).toBe(409); // taken
    expect((await signup(link.token)).status).toBe(201); // uses the single seat
    expect((await signup(link.token, { username: 'late' })).status).toBe(410);
    expect((await req('/api/v1/auth/login', null, j('POST', { username: 'late', password: 'password123' }))).status).toBe(401);
  });

  it('a guest loses access when removed', async () => {
    const room = await newRoom(admin, bookId);
    const link = await newLink(admin, room.id, { allowSignup: true });
    const { accessToken, user } = await json(await signup(link.token));
    await req(`/api/v1/rooms/${room.id}/members/${user.id}`, admin, { method: 'DELETE' });
    expect((await req(`/api/v1/books/${bookId}/file`, accessToken)).status).toBe(404);
    expect((await req(`/api/v1/rooms/${room.id}`, accessToken)).status).toBe(404);
  });
});

describe('rooms: direct invitations', () => {
  it('invites by username, shows it in the inbox, and joins on accept', async () => {
    const room = await newRoom(admin, bookId, 'Dune club');
    expect((await req(`/api/v1/rooms/${room.id}/invitations`, admin, j('POST', { username: 'nobody' }))).status).toBe(404);
    expect((await req(`/api/v1/rooms/${room.id}/invitations`, admin, j('POST', { username: 'BEN' }))).status).toBe(201);
    expect((await req(`/api/v1/rooms/${room.id}/invitations`, admin, j('POST', { username: 'ben' }))).status).toBe(409); // pending already

    const inbox = await json(await req('/api/v1/invitations', ben));
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ roomId: room.id, roomName: 'Dune club', bookTitle: 'Dune', invitedBy: 'admin' });
    expect(await json(await req('/api/v1/invitations', ann_))).toEqual([]); // private to the invitee

    // Someone else cannot answer it.
    expect((await req(`/api/v1/invitations/${inbox[0].id}/accept`, ann_, j('POST'))).status).toBe(404);
    expect((await json(await req(`/api/v1/invitations/${inbox[0].id}/accept`, ben, j('POST')))).roomId).toBe(room.id);
    expect((await req(`/api/v1/books/${bookId}/file`, ben)).status).toBe(200);
    expect(await json(await req('/api/v1/invitations', ben))).toEqual([]);
  });

  it('can be declined or revoked, then re-sent', async () => {
    const room = await newRoom(admin, bookId);
    await req(`/api/v1/rooms/${room.id}/invitations`, admin, j('POST', { username: 'ben' }));
    const [inv] = await json(await req('/api/v1/invitations', ben));
    expect((await req(`/api/v1/invitations/${inv.id}/decline`, ben, j('POST'))).status).toBe(204);
    expect((await req(`/api/v1/rooms/${room.id}`, ben)).status).toBe(404);
    expect((await req(`/api/v1/rooms/${room.id}/invitations`, admin, j('POST', { username: 'ben' }))).status).toBe(201);
    const pending = (await json(await req(`/api/v1/rooms/${room.id}/invites`, admin))).pending;
    expect(pending).toHaveLength(1);
    await req(`/api/v1/rooms/${room.id}/invitations/${pending[0].id}`, admin, { method: 'DELETE' });
    expect(await json(await req('/api/v1/invitations', ben))).toEqual([]);
  });
});

describe('rooms: members', () => {
  async function withBen() {
    const room = await newRoom(admin, bookId);
    await req(`/api/v1/invites/${(await newLink(admin, room.id)).token}/accept`, ben, j('POST'));
    return room;
  }

  it('lets members leave, but not the owner; the owner can remove and hand over', async () => {
    const room = await withBen();
    expect((await req(`/api/v1/rooms/${room.id}/leave`, admin, j('POST'))).status).toBe(400);
    expect((await req(`/api/v1/rooms/${room.id}/members/1`, ben, { method: 'DELETE' })).status).toBe(403);
    expect((await req(`/api/v1/rooms/${room.id}`, ben, j('PATCH', { name: 'Hijack' }))).status).toBe(403);
    expect((await req(`/api/v1/rooms/${room.id}`, ben, { method: 'DELETE' })).status).toBe(403);

    const me = (await json(await req('/api/v1/auth/me', ben))).id;
    expect((await req(`/api/v1/rooms/${room.id}/transfer`, admin, j('POST', { userId: me }))).status).toBe(200);
    expect((await json(await req(`/api/v1/rooms/${room.id}`, ben))).role).toBe('owner');
    expect((await json(await req(`/api/v1/rooms/${room.id}`, admin))).role).toBe('member');
    expect((await req(`/api/v1/rooms/${room.id}/leave`, admin, j('POST'))).status).toBe(204);
    expect((await req(`/api/v1/rooms/${room.id}`, admin)).status).toBe(404);
  });

  it('deleting a user hands their rooms on, or deletes an empty one', async () => {
    const shared = await newRoom(ann_, bookId, 'Ann shared');
    await req(`/api/v1/invites/${(await newLink(ann_, shared.id)).token}/accept`, ben, j('POST'));
    const solo = await newRoom(ann_, bookId, 'Ann solo');
    const annId = (await json(await req('/api/v1/auth/me', ann_))).id;
    expect((await req(`/api/v1/users/${annId}`, admin, { method: 'DELETE' })).status).toBe(204);
    expect((await json(await req(`/api/v1/rooms/${shared.id}`, ben))).role).toBe('owner');
    const db = await getDb(env as never);
    expect(db.get('SELECT 1 FROM rooms WHERE id = ?', solo.id)).toBeUndefined();
  });

  it('archived rooms are read-only', async () => {
    const room = await withBen();
    await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann()));
    await req(`/api/v1/rooms/${room.id}`, admin, j('PATCH', { archived: true }));
    expect((await req(`/api/v1/rooms/${room.id}/annotations/a2`, ben, j('PUT', ann('a2')))).status).toBe(409);
    expect((await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { body: 'hi' }))).status).toBe(409);
    expect((await req(`/api/v1/rooms/${room.id}/invites`, admin, j('POST'))).status).toBe(409);
    expect((await req(`/api/v1/rooms/${room.id}/annotations`, ben)).status).toBe(200); // still readable
    await req(`/api/v1/rooms/${room.id}`, admin, j('PATCH', { archived: false }));
    expect((await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { body: 'hi' }))).status).toBe(201);
  });
});

describe('rooms: shared annotations and discussion', () => {
  let room: any;
  beforeEach(async () => {
    room = await newRoom(admin, bookId);
    await req(`/api/v1/invites/${(await newLink(admin, room.id)).token}/accept`, ben, j('POST'));
  });

  it('shares one reader\u2019s annotation with everyone, attributed to them', async () => {
    const res = await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann('a1')));
    expect(res.status).toBe(201);
    const list = await json(await req(`/api/v1/rooms/${room.id}/annotations`, admin));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'a1', authorName: 'Ben', page: 3, quote: 'Fear is the mind-killer', payload: { annotation: { id: 'a1' } } });
    expect((await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann('a1', { quote: 'edited' })))).status).toBe(200);
  });

  it('lets only the author edit; the author or the owner delete', async () => {
    await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann('a1')));
    expect((await req(`/api/v1/rooms/${room.id}/annotations/a1`, admin, j('PUT', ann('a1', { quote: 'steal' })))).status).toBe(403);
    await req(`/api/v1/rooms/${room.id}/annotations/mine`, admin, j('PUT', ann('mine')));
    expect((await req(`/api/v1/rooms/${room.id}/annotations/mine`, ben, { method: 'DELETE' })).status).toBe(403);
    expect((await req(`/api/v1/rooms/${room.id}/annotations/a1`, admin, { method: 'DELETE' })).status).toBe(204); // owner moderates
    expect((await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, { method: 'DELETE' })).status).toBe(204); // idempotent
  });

  it('announces who deleted an annotation, so a moderated deletion reaches the author\u2019s screen', async () => {
    await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann('a1')));
    const s = await listen(ben, room.id);
    await s.pump(() => s.frames.some(f => f.event === 'ready'));
    await req(`/api/v1/rooms/${room.id}/annotations/a1`, admin, { method: 'DELETE' }); // owner moderates Ben's highlight
    await s.pump(() => s.frames.some(f => f.event === 'annotation.deleted'));
    const adminId = (await json(await req('/api/v1/auth/me', admin))).id;
    expect(s.frames.find(f => f.event === 'annotation.deleted')?.data).toEqual({ id: 'a1', byUserId: adminId });
  });

  it('validates annotations', async () => {
    const put = (id: string, body: unknown) => req(`/api/v1/rooms/${room.id}/annotations/${id}`, ben, j('PUT', body));
    expect((await put('bad id!', ann())).status).toBe(400);
    expect((await put('x', ann('x', { page: 0 }))).status).toBe(400);
    expect((await put('x', { ...ann('x'), payload: undefined })).status).toBe(400);
    expect((await put('x', ann('x', { payload: { blob: 'x'.repeat(600 * 1024) } }))).status).toBe(413);
  });

  it('threads replies on a highlight, with the reply showing what it answers', async () => {
    await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann('a1')));
    const first = await json(await req(`/api/v1/rooms/${room.id}/comments`, admin, j('POST', { annotationId: 'a1', body: 'Why this line?' })));
    const reply = await json(await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { replyTo: first.id, body: 'It sets up the theme.' })));
    expect(reply).toMatchObject({ annotationId: 'a1', replyTo: first.id, replyPreview: { authorName: 'admin', body: 'Why this line?' } });

    const all = await json(await req(`/api/v1/rooms/${room.id}/comments`, ben));
    expect(all.map((c: any) => c.body)).toEqual(['Why this line?', 'It sets up the theme.']);
    expect((await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { body: 'x', annotationId: 'ghost' }))).status).toBe(404);
    expect((await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { body: 'x', replyTo: 9999 }))).status).toBe(404);
    expect((await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { body: '   ' }))).status).toBe(400);
    expect((await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { body: 'x'.repeat(4001) }))).status).toBe(400);
  });

  it('supports page comments and general chat', async () => {
    await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { page: 12, body: 'Great page' }));
    await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { body: 'Anyone else behind?' }));
    const all = await json(await req(`/api/v1/rooms/${room.id}/comments`, admin));
    expect(all[0]).toMatchObject({ page: 12, annotationId: null });
    expect(all[1]).toMatchObject({ page: null, annotationId: null });
  });

  it('edits by author only; deletes keep the thread intact', async () => {
    const c1 = await json(await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { body: 'original' })));
    const c2 = await json(await req(`/api/v1/rooms/${room.id}/comments`, admin, j('POST', { replyTo: c1.id, body: 'reply' })));
    expect((await req(`/api/v1/rooms/${room.id}/comments/${c1.id}`, admin, j('PATCH', { body: 'x' }))).status).toBe(403);
    const edited = await json(await req(`/api/v1/rooms/${room.id}/comments/${c1.id}`, ben, j('PATCH', { body: 'edited' })));
    expect(edited.editedAt).toBeTruthy();

    expect((await req(`/api/v1/rooms/${room.id}/comments/${c1.id}`, ben, { method: 'DELETE' })).status).toBe(204);
    const all = await json(await req(`/api/v1/rooms/${room.id}/comments`, admin));
    expect(all[0]).toMatchObject({ deleted: true, body: '' });
    expect(all[1]).toMatchObject({ id: c2.id, replyPreview: { deleted: true, body: '' } });
    expect((await req(`/api/v1/rooms/${room.id}/comments/${c1.id}`, ben, j('PATCH', { body: 'zombie' }))).status).toBe(409);
  });

  it('deleting a highlight deletes its discussion', async () => {
    await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann('a1')));
    await req(`/api/v1/rooms/${room.id}/comments`, admin, j('POST', { annotationId: 'a1', body: 'about a1' }));
    await req(`/api/v1/rooms/${room.id}/comments`, admin, j('POST', { body: 'general' }));
    await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, { method: 'DELETE' });
    expect((await json(await req(`/api/v1/rooms/${room.id}/comments`, admin))).map((c: any) => c.body)).toEqual(['general']);
  });

  it('copies a shared highlight into your own notes, once', async () => {
    await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann('a1')));
    const first = await req(`/api/v1/rooms/${room.id}/annotations/a1/save-note`, admin, j('POST'));
    expect(first.status).toBe(201);
    const again = await json(await req(`/api/v1/rooms/${room.id}/annotations/a1/save-note`, admin, j('POST')));
    expect(again.created).toBe(false);
    const mine = await json(await req('/api/v1/notes', admin));
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ type: 'highlight', quote: 'Fear is the mind-killer', bookId });
    expect(await json(await req('/api/v1/notes', ben))).toEqual([]); // Ben's notes untouched
  });
});

describe('rooms: progress, presence and unread', () => {
  it('tracks each reader\u2019s own page in the room, separate from their library progress', async () => {
    const room = await newRoom(admin, bookId);
    await req(`/api/v1/invites/${(await newLink(admin, room.id)).token}/accept`, ben, j('POST'));
    expect((await req(`/api/v1/rooms/${room.id}/presence`, ben, j('POST', { page: 40, totalPages: 200 }))).status).toBe(204);
    expect((await req(`/api/v1/rooms/${room.id}/presence`, ben, j('POST', { page: 0 }))).status).toBe(400);

    const detail = await json(await req(`/api/v1/rooms/${room.id}`, admin));
    expect(detail.members.find((m: any) => m.name === 'Ben')).toMatchObject({ page: 40, percentage: 20 });
    // Ben's own reading progress for the book is untouched; his room position resumes in the room.
    expect(((await json(await req(`/api/v1/books/${bookId}`, ben))).pdfProgress)).toBeUndefined();
    expect((await json(await req(`/api/v1/rooms/${room.id}`, ben))).book.pdfProgress).toMatchObject({ page: 40, percentage: 20 });
  });

  it('counts unread activity from others, and clears it when read', async () => {
    const room = await newRoom(admin, bookId);
    await req(`/api/v1/invites/${(await newLink(admin, room.id)).token}/accept`, ben, j('POST'));
    expect((await json(await req('/api/v1/rooms', admin)))[0].unread).toBe(0);

    await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann('a1')));
    await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { body: 'hello' }));
    await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann('a1', { quote: 'edit' }))); // edits do not count
    expect((await json(await req('/api/v1/rooms', admin)))[0].unread).toBe(2);
    expect((await json(await req('/api/v1/rooms', ben)))[0].unread).toBe(0); // your own actions never count

    await req(`/api/v1/rooms/${room.id}/read`, admin, j('POST'));
    expect((await json(await req('/api/v1/rooms', admin)))[0].unread).toBe(0);
  });

  it('a newcomer is not told about the room\u2019s history', async () => {
    const room = await newRoom(admin, bookId);
    await req(`/api/v1/rooms/${room.id}/comments`, admin, j('POST', { body: 'before you came' }));
    await req(`/api/v1/invites/${(await newLink(admin, room.id)).token}/accept`, ben, j('POST'));
    expect((await json(await req('/api/v1/rooms', ben)))[0].unread).toBe(0);
  });
});

describe('rooms: live stream', () => {
  it('delivers presence, annotations and comments as they happen', async () => {
    const room = await newRoom(admin, bookId);
    await req(`/api/v1/invites/${(await newLink(admin, room.id)).token}/accept`, ben, j('POST'));
    const s = await listen(admin, room.id);
    await s.pump(() => s.frames.some(f => f.event === 'ready'));
    expect(s.frames[0].data.presence.map((p: any) => p.online)).toEqual([true]); // just me

    const benStream = await listen(ben, room.id);
    await benStream.pump(() => benStream.frames.some(f => f.event === 'ready'));
    await s.pump(() => s.frames.some(f => f.event === 'presence' && f.data.userId !== 1 && f.data.online));

    await req(`/api/v1/rooms/${room.id}/presence`, ben, j('POST', { page: 9, totalPages: 90 }));
    await req(`/api/v1/rooms/${room.id}/annotations/a1`, ben, j('PUT', ann('a1')));
    await req(`/api/v1/rooms/${room.id}/comments`, ben, j('POST', { annotationId: 'a1', body: 'live!' }));
    await s.pump(() => s.frames.some(f => f.event === 'comment.created'));

    const kinds = s.frames.map(f => f.event);
    expect(kinds).toEqual(expect.arrayContaining(['ready', 'presence', 'annotation.created', 'comment.created']));
    expect(s.frames.find(f => f.event === 'presence' && f.data.page === 9)?.data).toMatchObject({ page: 9, percentage: 10, online: true });
    expect(s.frames.find(f => f.event === 'annotation.created')?.data.annotation).toMatchObject({ id: 'a1', authorName: 'Ben' });
    expect(s.frames.find(f => f.event === 'comment.created')?.data.comment.body).toBe('live!');
    expect(s.frames.find(f => f.event === 'comment.created')?.id).toBeTruthy(); // durable events carry an id

    benStream.close();
    await s.pump(() => s.frames.some(f => f.event === 'presence' && f.data.online === false));
    expect(s.frames.some(f => f.event === 'presence' && f.data.online === false && f.data.userId !== 1)).toBe(true);
  });

  it('replays what a reconnecting client missed', async () => {
    const room = await newRoom(admin, bookId);
    await req(`/api/v1/rooms/${room.id}/comments`, admin, j('POST', { body: 'one' }));
    const mark = (await json(await req(`/api/v1/rooms/${room.id}`, admin))).lastEventId;
    await req(`/api/v1/rooms/${room.id}/comments`, admin, j('POST', { body: 'two' }));
    await req(`/api/v1/rooms/${room.id}/comments`, admin, j('POST', { body: 'three' }));

    const s = await listen(admin, room.id, `?since=${mark}`);
    await s.pump(() => s.frames.filter(f => f.event === 'comment.created').length >= 2);
    expect(s.frames.filter(f => f.event === 'comment.created').map(f => f.data.comment.body)).toEqual(['two', 'three']);
  });

  it('tells a client that missed too much to refetch instead of replaying hundreds of events', async () => {
    const room = await newRoom(admin, bookId);
    const db = await getDb(env as never);
    db.tx(() => {
      for (let i = 0; i < 505; i++) db.run("INSERT INTO room_events (room_id, type, actor_id, payload, created_at) VALUES (?, 'comment.created', 1, '{}', 'n')", room.id);
    });
    const s = await listen(admin, room.id, '?since=0');
    await s.pump(() => s.frames.some(f => f.event === 'resync'));
    expect(s.frames.some(f => f.event === 'resync')).toBe(true);
    expect(s.frames.filter(f => f.event === 'comment.created')).toHaveLength(0); // no flood of replays
  });

  it('ends the stream for someone who is removed', async () => {
    const room = await newRoom(admin, bookId);
    await req(`/api/v1/invites/${(await newLink(admin, room.id)).token}/accept`, ben, j('POST'));
    const ac = new AbortController();
    aborts.push(ac);
    const res = await req(`/api/v1/rooms/${room.id}/events`, ben, { signal: ac.signal });
    const reader = res.body!.getReader();
    await reader.read(); // retry hint
    const me = (await json(await req('/api/v1/auth/me', ben))).id;
    await req(`/api/v1/rooms/${room.id}/members/${me}`, admin, { method: 'DELETE' });
    let ended = false;
    const end = Date.now() + 1500;
    while (Date.now() < end && !ended) {
      const r = await Promise.race([reader.read(), new Promise<{ done: boolean }>(res2 => setTimeout(() => res2({ done: false }), 100))]);
      if ((r as { done: boolean }).done) ended = true;
    }
    expect(ended).toBe(true);
  });
});
