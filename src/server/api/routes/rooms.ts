import { Hono, type Handler } from 'hono';
import { hashPassword, signAccessToken, signRefreshToken } from '../auth';
import { AppEnv } from '../context';
import {
  MAX_COMMENT,
  books,
  libraries,
  notes,
  rooms,
  users,
  inviteState,
  type CommentRecord,
  type Db,
  type InviteRecord,
  type MemberRecord,
  type RoomAnnotationRecord,
  type RoomRecord
} from '../../db';
import { nearestNoteColor } from '../annotations';
import { BookDto, toBookDto, toUserDto } from '../dto';
import { hub, rateLimit, type HubEvent } from '../hub';
import { HttpError, type BookRecord, type UserRecord } from '../types';

/* --------------------------------- helpers --------------------------------- */

const NO_PERMISSIONS = {
  admin: false, canUpload: false, canDownload: false, canDeleteBook: false,
  canEditMetadata: false, canManageLibrary: false, canManageUsers: false
};

const text = (v: unknown, max: number, field: string, required = false): string => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new HttpError(400, `${field} is required`);
    return '';
  }
  if (typeof v !== 'string') throw new HttpError(400, `${field} must be a string`);
  const t = v.trim();
  if (required && !t) throw new HttpError(400, `${field} is required`);
  if (t.length > max) throw new HttpError(400, `${field} is too long (max ${max} characters)`);
  return t;
};

function roomAndMember(db: Db, user: UserRecord, idParam: string): { room: RoomRecord; member: MemberRecord } {
  const id = Number(idParam);
  const room = Number.isInteger(id) ? rooms.byId(db, id) : undefined;
  const member = room && rooms.member(db, room.id, user.id);
  // Same answer for "no such room" and "not yours": rooms are invisible to outsiders.
  if (!room || !member) throw new HttpError(404, 'Room not found');
  return { room, member };
}
const isOwner = (m: MemberRecord) => m.role === 'owner';
const writable = (room: RoomRecord) => {
  if (room.archivedAt) throw new HttpError(409, 'This room is archived and read-only');
};

function namesOf(db: Db, ids: number[]): Map<number, string> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = db.all<{ id: number; name: string }>(`SELECT id, name FROM users WHERE id IN (${unique.map(() => '?').join(',')})`, ...unique);
  return new Map(rows.map(r => [r.id, r.name]));
}

/** Persist a durable event and push it to everyone connected. */
function emit(db: Db, roomId: number, type: string, actorId: number | null, payload: unknown): void {
  const ev = rooms.addEvent(db, roomId, type, actorId, payload);
  hub.publish(roomId, { id: ev.id, type, payload });
}

/* ----------------------------------- DTOs ----------------------------------- */

const memberDto = (m: MemberRecord) => {
  const live = hub.entry(m.roomId, m.userId);
  return {
    userId: m.userId,
    name: m.name,
    username: m.username,
    role: m.role,
    isGuest: m.isGuest,
    joinedAt: m.joinedAt,
    online: live.online,
    // Live page if they are reading right now, otherwise where they last left off.
    page: live.page ?? m.progressPage,
    percentage: live.percentage ?? m.progressPct
  };
};

const annotationDto = (a: RoomAnnotationRecord, names: Map<number, string>) => ({
  id: a.id, userId: a.userId, authorName: names.get(a.userId) ?? 'Former member', page: a.page, kind: a.kind,
  quote: a.quote, color: a.color, payload: a.payload, createdAt: a.createdAt, updatedAt: a.updatedAt
});

function commentDto(c: CommentRecord, names: Map<number, string>, byId: Map<number, CommentRecord>) {
  const parent = c.replyTo ? byId.get(c.replyTo) : undefined;
  return {
    id: c.id, userId: c.userId, authorName: names.get(c.userId) ?? 'Former member',
    annotationId: c.annotationId, page: c.page, body: c.deletedAt ? '' : c.body, deleted: !!c.deletedAt,
    replyTo: c.replyTo,
    replyPreview: parent
      ? { id: parent.id, authorName: names.get(parent.userId) ?? 'Former member', body: parent.deletedAt ? '' : parent.body.slice(0, 140), deleted: !!parent.deletedAt }
      : null,
    createdAt: c.createdAt, editedAt: c.editedAt
  };
}

const inviteDto = (i: InviteRecord) => ({
  id: i.id, token: i.token, url: `/join/${i.token}`, createdAt: i.createdAt, expiresAt: i.expiresAt, maxUses: i.maxUses,
  uses: i.uses, allowSignup: i.allowSignup, status: inviteState(i)
});

function bookBrief(book: BookRecord) {
  return {
    id: book.id,
    title: book.metadata.title ?? book.fileName,
    authors: book.metadata.authors ?? [],
    hasCover: !!book.coverExt,
    coverUpdatedOn: book.coverUpdatedOn ?? null,
    pageCount: book.metadata.pageCount ?? null
  };
}

function roomSummary(db: Db, room: RoomRecord, userId: number) {
  const book = books.raw(db, room.bookId)!;
  const members = rooms.members(db, room.id);
  const me = members.find(m => m.userId === userId)!;
  return {
    id: room.id, name: room.name, description: room.description, archived: !!room.archivedAt, role: me.role,
    createdAt: room.createdAt, memberCount: members.length, unread: rooms.unreadCount(db, room.id, userId),
    onlineCount: members.filter(m => hub.entry(room.id, m.userId).online).length,
    members: members.slice(0, 5).map(m => ({ userId: m.userId, name: m.name })),
    book: bookBrief(book),
    // Where *I* am in this book, as a member of this room.
    myPage: me.progressPage, myPercentage: me.progressPct
  };
}

function roomDetail(db: Db, room: RoomRecord, user: UserRecord) {
  const record = books.raw(db, room.bookId)!;
  const me = rooms.member(db, room.id, user.id)!;
  const names = new Map<number, string>();
  const dto: BookDto = toBookDto(record, libraries.byId(db, record.libraryId)?.name ?? '', []);
  // Resume position is per room: the reader opens where you left off *here*.
  dto.pdfProgress = me.progressPage ? { page: me.progressPage, percentage: me.progressPct ?? 0 } : undefined;
  void names;
  return {
    ...roomSummary(db, room, user.id),
    ownerId: room.ownerId,
    membersCanInvite: room.membersCanInvite,
    canInvite: isOwner(me) || room.membersCanInvite,
    lastEventId: rooms.latestEventId(db, room.id),
    book: dto,
    members: rooms.members(db, room.id).map(memberDto)
  };
}

/* ---------------------------------- routes ---------------------------------- */

export function registerRoomRoutes(app: Hono<AppEnv>): void {
  /* ---- rooms ---- */

  app.get('/api/v1/rooms', c => {
    const db = c.get('db');
    const user = c.get('user');
    return c.json(rooms.listForUser(db, user.id).map(r => roomSummary(db, r, user.id)));
  });

  app.post('/api/v1/rooms', async c => {
    const db = c.get('db');
    const user = c.get('user');
    if (user.isGuest) throw new HttpError(403, 'Guest accounts cannot start rooms');
    const body = await c.req.json().catch(() => ({}));
    const bookId = Number(body.bookId);
    const book = Number.isInteger(bookId) ? books.raw(db, bookId) : undefined;
    if (!book || !books.canAccess(db, user, book)) throw new HttpError(404, 'Book not found');
    const name = text(body.name, 80, 'name') || `${book.metadata.title ?? book.fileName} reading room`;
    const room = rooms.create(db, { name, description: text(body.description, 500, 'description'), bookId, ownerId: user.id });
    return c.json(roomDetail(db, room, user), 201);
  });

  app.get('/api/v1/rooms/:id', c => {
    const { room } = roomAndMember(c.get('db'), c.get('user'), c.req.param('id'));
    return c.json(roomDetail(c.get('db'), room, c.get('user')));
  });

  app.patch('/api/v1/rooms/:id', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room, member } = roomAndMember(db, user, c.req.param('id'));
    if (!isOwner(member)) throw new HttpError(403, 'Only the room owner can change its settings');
    const body = await c.req.json().catch(() => ({}));
    const updated = rooms.update(db, room.id, {
      name: body.name !== undefined ? text(body.name, 80, 'name', true) : undefined,
      description: body.description !== undefined ? text(body.description, 500, 'description') : undefined,
      membersCanInvite: typeof body.membersCanInvite === 'boolean' ? body.membersCanInvite : undefined,
      archived: typeof body.archived === 'boolean' ? body.archived : undefined
    });
    const summary = { id: updated.id, name: updated.name, description: updated.description, archived: !!updated.archivedAt, membersCanInvite: updated.membersCanInvite };
    emit(db, room.id, 'room.updated', user.id, summary);
    return c.json(roomDetail(db, updated, user));
  });

  app.delete('/api/v1/rooms/:id', c => {
    const db = c.get('db');
    const { room, member } = roomAndMember(db, c.get('user'), c.req.param('id'));
    if (!isOwner(member)) throw new HttpError(403, 'Only the room owner can delete it');
    hub.publish(room.id, { type: 'room.deleted', payload: { id: room.id } });
    hub.kickAll(room.id);
    rooms.remove(db, room.id);
    return c.body(null, 204);
  });

  /* ---- members ---- */

  app.post('/api/v1/rooms/:id/leave', c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room, member } = roomAndMember(db, user, c.req.param('id'));
    if (isOwner(member)) throw new HttpError(400, 'Hand the room to someone else before leaving, or delete it');
    rooms.removeMember(db, room.id, user.id);
    emit(db, room.id, 'member.left', user.id, { userId: user.id });
    hub.kick(room.id, user.id);
    return c.body(null, 204);
  });

  app.delete('/api/v1/rooms/:id/members/:userId', c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room, member } = roomAndMember(db, user, c.req.param('id'));
    if (!isOwner(member)) throw new HttpError(403, 'Only the room owner can remove readers');
    const targetId = Number(c.req.param('userId'));
    if (targetId === user.id) throw new HttpError(400, 'Use "leave" or delete the room instead');
    if (!rooms.member(db, room.id, targetId)) throw new HttpError(404, 'That reader is not in this room');
    rooms.removeMember(db, room.id, targetId);
    emit(db, room.id, 'member.removed', user.id, { userId: targetId });
    hub.kick(room.id, targetId);
    return c.body(null, 204);
  });

  app.post('/api/v1/rooms/:id/transfer', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room, member } = roomAndMember(db, user, c.req.param('id'));
    if (!isOwner(member)) throw new HttpError(403, 'Only the room owner can hand it over');
    const body = await c.req.json().catch(() => ({}));
    const target = Number(body.userId);
    if (!rooms.member(db, room.id, target) || target === user.id) throw new HttpError(400, 'Choose another reader in this room');
    rooms.transferOwner(db, room.id, target);
    emit(db, room.id, 'room.owner', user.id, { ownerId: target });
    return c.json(roomDetail(db, rooms.byId(db, room.id)!, user));
  });

  /* ---- presence, progress, unread ---- */

  app.post('/api/v1/rooms/:id/presence', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room } = roomAndMember(db, user, c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));
    const page = Number(body.page);
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new HttpError(400, 'page must be a positive integer');
    const total = Number(body.totalPages);
    const pct = Number.isInteger(total) && total > 0 ? Math.min(100, Math.round((page / total) * 1000) / 10) : null;
    rooms.setProgress(db, room.id, user.id, page, pct);
    hub.publish(room.id, { type: 'presence', payload: hub.setPage(room.id, user.id, page, pct) });
    return c.body(null, 204);
  });

  app.post('/api/v1/rooms/:id/read', c => {
    const db = c.get('db');
    const { room } = roomAndMember(db, c.get('user'), c.req.param('id'));
    rooms.markRead(db, room.id, c.get('user').id);
    return c.body(null, 204);
  });

  /* ---- live stream (server-sent events) ---- */

  app.get('/api/v1/rooms/:id/events', c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room } = roomAndMember(db, user, c.req.param('id'));
    const since = Number(c.req.query('since') ?? c.req.header('Last-Event-ID') ?? 0) || 0;
    const encoder = new TextEncoder();
    let cleanup = () => {};

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        const write = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            closed = true;
          }
        };
        const send = (ev: HubEvent) => write(`${ev.id !== undefined ? `id: ${ev.id}\n` : ''}event: ${ev.type}\ndata: ${JSON.stringify(ev.payload)}\n\n`);
        const stop = () => {
          if (closed) return;
          closed = true;
          clearInterval(ping);
          unsubscribe();
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        };
        cleanup = stop;

        write('retry: 3000\n\n');
        // Subscribe before replaying so nothing slips between the two; clients drop duplicates by id.
        const unsubscribe = hub.subscribe(room.id, { userId: user.id, send, close: stop });
        send({ type: 'ready', payload: { lastEventId: rooms.latestEventId(db, room.id), presence: hub.snapshot(room.id) } });
        const missed = rooms.eventsSince(db, room.id, since, 501);
        if (missed.length > 500) send({ type: 'resync', payload: {} });
        else for (const ev of missed) send({ id: ev.id, type: ev.type, payload: ev.payload });

        const ping = setInterval(() => write(': ping\n\n'), 20_000);
        c.req.raw.signal.addEventListener('abort', stop);
      },
      cancel() {
        cleanup();
      }
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no' // stop reverse proxies from buffering the stream
      }
    });
  });

  /* ---- shared annotations ---- */

  app.get('/api/v1/rooms/:id/annotations', c => {
    const db = c.get('db');
    const { room } = roomAndMember(db, c.get('user'), c.req.param('id'));
    const list = rooms.annotations(db, room.id);
    const names = namesOf(db, list.map(a => a.userId));
    return c.json(list.map(a => annotationDto(a, names)));
  });

  app.put('/api/v1/rooms/:id/annotations/:annId', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room } = roomAndMember(db, user, c.req.param('id'));
    writable(room);
    const id = c.req.param('annId');
    if (!/^[\w.:-]{1,200}$/.test(id)) throw new HttpError(400, 'Invalid annotation id');
    const body = await c.req.json().catch(() => ({}));
    const page = Number(body.page);
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new HttpError(400, 'page must be a positive integer');
    if (!body.payload || typeof body.payload !== 'object') throw new HttpError(400, 'payload is required');
    const kind = text(body.kind, 40, 'kind', true);
    const { annotation, created } = rooms.upsertAnnotation(db, room.id, user.id, {
      id, page, kind, quote: text(body.quote, 5000, 'quote'), color: text(body.color, 40, 'color') || null, payload: body.payload
    });
    const dto = annotationDto(annotation, new Map([[user.id, user.name]]));
    emit(db, room.id, created ? 'annotation.created' : 'annotation.updated', user.id, { annotation: dto });
    return c.json(dto, created ? 201 : 200);
  });

  app.delete('/api/v1/rooms/:id/annotations/:annId', c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room, member } = roomAndMember(db, user, c.req.param('id'));
    writable(room);
    const existing = rooms.annotation(db, room.id, c.req.param('annId'));
    if (!existing) return c.body(null, 204); // already gone: deleting is idempotent
    if (existing.userId !== user.id && !isOwner(member)) throw new HttpError(403, 'You can only delete your own annotations');
    rooms.deleteAnnotation(db, room.id, existing.id);
    emit(db, room.id, 'annotation.deleted', user.id, { id: existing.id, byUserId: user.id });
    return c.body(null, 204);
  });

  /** Copy someone's highlight into your own notes. */
  app.post('/api/v1/rooms/:id/annotations/:annId/save-note', c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room } = roomAndMember(db, user, c.req.param('id'));
    const a = rooms.annotation(db, room.id, c.req.param('annId'));
    if (!a) throw new HttpError(404, 'Annotation not found');
    const source = `room:${room.id}:${a.id}`;
    const have = notes.list(db, user.id, { bookId: room.bookId }).find(n => n.source?.annotationId === source);
    if (have) return c.json({ note: have, created: false });
    const markup = ['highlight', 'underline', 'squiggly', 'strikeout'].includes(a.kind) && a.quote;
    const now = new Date().toISOString();
    const note = notes.create(db, user.id, {
      bookId: room.bookId, type: markup ? 'highlight' : 'note', quote: markup ? a.quote : '',
      text: markup ? '' : a.quote, color: nearestNoteColor(a.color ?? undefined), location: String(a.page),
      sourceAnnotationId: source, createdAt: now, updatedAt: now
    });
    return c.json({ note, created: true }, 201);
  });

  /* ---- discussion ---- */

  app.get('/api/v1/rooms/:id/comments', c => {
    const db = c.get('db');
    const { room } = roomAndMember(db, c.get('user'), c.req.param('id'));
    const list = rooms.comments(db, room.id);
    const names = namesOf(db, list.map(x => x.userId));
    const byId = new Map(list.map(x => [x.id, x]));
    return c.json(list.map(x => commentDto(x, names, byId)));
  });

  app.post('/api/v1/rooms/:id/comments', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room } = roomAndMember(db, user, c.req.param('id'));
    writable(room);
    const body = await c.req.json().catch(() => ({}));
    const pageRaw = body.page === undefined || body.page === null ? null : Number(body.page);
    if (pageRaw !== null && (!Number.isInteger(pageRaw) || pageRaw < 1)) throw new HttpError(400, 'page must be a positive integer');
    const replyTo = body.replyTo === undefined || body.replyTo === null ? null : Number(body.replyTo);
    if (replyTo !== null && !Number.isInteger(replyTo)) throw new HttpError(400, 'replyTo must be a comment id');
    const created = rooms.addComment(db, room.id, user.id, {
      body: text(body.body, MAX_COMMENT, 'body', true),
      annotationId: typeof body.annotationId === 'string' && body.annotationId ? body.annotationId : null,
      page: pageRaw,
      replyTo
    });
    const all = new Map<number, CommentRecord>();
    if (created.replyTo) all.set(created.replyTo, rooms.comment(db, room.id, created.replyTo)!);
    const names = namesOf(db, [user.id, ...[...all.values()].map(x => x.userId)]);
    const dto = commentDto(created, names, all);
    emit(db, room.id, 'comment.created', user.id, { comment: dto });
    return c.json(dto, 201);
  });

  const loadComment = (db: Db, roomId: number, idParam: string) => {
    const comment = rooms.comment(db, roomId, Number(idParam));
    if (!comment) throw new HttpError(404, 'Comment not found');
    return comment;
  };

  app.patch('/api/v1/rooms/:id/comments/:commentId', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room } = roomAndMember(db, user, c.req.param('id'));
    writable(room);
    const existing = loadComment(db, room.id, c.req.param('commentId'));
    if (existing.userId !== user.id) throw new HttpError(403, 'You can only edit your own comments');
    if (existing.deletedAt) throw new HttpError(409, 'That comment was deleted');
    const body = await c.req.json().catch(() => ({}));
    const updated = rooms.editComment(db, room.id, existing.id, text(body.body, MAX_COMMENT, 'body', true));
    const parent = updated.replyTo ? rooms.comment(db, room.id, updated.replyTo) : undefined;
    const dto = commentDto(updated, new Map([[user.id, user.name]]), new Map(parent ? [[parent.id, parent]] : []));
    emit(db, room.id, 'comment.edited', user.id, { comment: dto });
    return c.json(dto);
  });

  app.delete('/api/v1/rooms/:id/comments/:commentId', c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room, member } = roomAndMember(db, user, c.req.param('id'));
    writable(room);
    const existing = loadComment(db, room.id, c.req.param('commentId'));
    if (existing.userId !== user.id && !isOwner(member)) throw new HttpError(403, 'You can only delete your own comments');
    rooms.deleteComment(db, room.id, existing.id);
    emit(db, room.id, 'comment.deleted', user.id, { id: existing.id });
    return c.body(null, 204);
  });

  /* ---- invites: links ---- */

  const canInvite = (room: RoomRecord, member: MemberRecord) => isOwner(member) || room.membersCanInvite;

  app.get('/api/v1/rooms/:id/invites', c => {
    const db = c.get('db');
    const { room, member } = roomAndMember(db, c.get('user'), c.req.param('id'));
    if (!canInvite(room, member)) throw new HttpError(403, 'You cannot invite people to this room');
    return c.json({
      links: rooms.invites(db, room.id).map(inviteDto),
      pending: rooms.pendingForRoom(db, room.id).map(p => ({ id: p.id, userId: p.invited_user_id, username: p.username, name: p.name, createdAt: p.created_at }))
    });
  });

  app.post('/api/v1/rooms/:id/invites', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room, member } = roomAndMember(db, user, c.req.param('id'));
    if (!canInvite(room, member)) throw new HttpError(403, 'You cannot invite people to this room');
    writable(room);
    const body = await c.req.json().catch(() => ({}));

    const days = body.expiresInDays === undefined ? 7 : body.expiresInDays;
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) throw new HttpError(400, 'expiresInDays must be 1-365, or null for never');
    const maxUses = body.maxUses === undefined || body.maxUses === null ? null : Number(body.maxUses);
    if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000)) throw new HttpError(400, 'maxUses must be 1-1000');
    // Letting a link create accounts is an admin decision, never a room owner's.
    if (body.allowSignup === true && !user.permissions.admin) throw new HttpError(403, 'Only an administrator can let a link create new accounts');

    const invite = rooms.createInvite(db, room.id, user.id, {
      expiresAt: days === null ? null : new Date(Date.now() + days * 86_400_000).toISOString(),
      maxUses,
      allowSignup: body.allowSignup === true
    });
    return c.json(inviteDto(invite), 201);
  });

  app.delete('/api/v1/rooms/:id/invites/:inviteId', c => {
    const db = c.get('db');
    const { room, member } = roomAndMember(db, c.get('user'), c.req.param('id'));
    if (!canInvite(room, member)) throw new HttpError(403, 'You cannot manage invitations for this room');
    if (!rooms.revokeInvite(db, room.id, Number(c.req.param('inviteId')))) throw new HttpError(404, 'Invitation not found');
    return c.body(null, 204);
  });

  /* ---- invites: direct, by username ---- */

  app.post('/api/v1/rooms/:id/invitations', async c => {
    const db = c.get('db');
    const user = c.get('user');
    const { room, member } = roomAndMember(db, user, c.req.param('id'));
    if (!canInvite(room, member)) throw new HttpError(403, 'You cannot invite people to this room');
    writable(room);
    const body = await c.req.json().catch(() => ({}));
    const target = users.byUsername(db, text(body.username, 64, 'username', true));
    if (!target) throw new HttpError(404, 'No reader has that username');
    rooms.inviteUser(db, room.id, target.id, user.id);
    return c.json({ ok: true, username: target.username, name: target.name }, 201);
  });

  app.delete('/api/v1/rooms/:id/invitations/:invitationId', c => {
    const db = c.get('db');
    const { room, member } = roomAndMember(db, c.get('user'), c.req.param('id'));
    if (!canInvite(room, member)) throw new HttpError(403, 'You cannot manage invitations for this room');
    if (!rooms.revokeInvitation(db, room.id, Number(c.req.param('invitationId')))) throw new HttpError(404, 'Invitation not found');
    return c.body(null, 204);
  });

  // The signed-in reader's inbox.
  app.get('/api/v1/invitations', c => {
    const db = c.get('db');
    return c.json(
      rooms.pendingInvitationsFor(db, c.get('user').id).map(i => {
        const book = books.raw(db, i.book_id);
        return {
          id: i.id, roomId: i.room_id, roomName: i.room_name, bookTitle: book ? (book.metadata.title ?? book.fileName) : '',
          invitedBy: i.inviter_name, createdAt: i.created_at
        };
      })
    );
  });

  const respond = (accept: boolean): Handler<AppEnv> => c => {
    const db = c.get('db');
    const user = c.get('user');
    const roomId = rooms.respondInvitation(db, Number(c.req.param('id')), user.id, accept);
    if (accept) {
      emit(db, roomId, 'member.joined', user.id, { member: memberDto(rooms.member(db, roomId, user.id)!) });
      return c.json({ roomId });
    }
    return c.body(null, 204);
  };
  app.post('/api/v1/invitations/:id/accept', respond(true));
  app.post('/api/v1/invitations/:id/decline', respond(false));

  /* ---- invite links: public preview, join, guest sign-up ---- */

  app.get('/api/v1/invites/:token', c => {
    const db = c.get('db');
    const token = c.req.param('token');
    if (!rateLimit(`preview:${token.slice(0, 12)}`, 60, 60_000)) throw new HttpError(429, 'Too many attempts, try again shortly');
    const inv = rooms.inviteByToken(db, token);
    const room = inv && rooms.byId(db, inv.roomId);
    if (!inv || !room) throw new HttpError(404, 'This invitation link is not valid');
    const book = books.raw(db, room.bookId)!;
    const inviter = users.byId(db, inv.createdBy);
    return c.json({
      state: room.archivedAt ? 'archived' : inviteState(inv),
      room: { name: room.name, description: room.description, memberCount: rooms.memberCount(db, room.id) },
      book: bookBrief(book),
      invitedBy: inviter?.name ?? 'A reader',
      allowSignup: inv.allowSignup,
      expiresAt: inv.expiresAt
    });
  });

  app.post('/api/v1/invites/:token/accept', c => {
    const db = c.get('db');
    const user = c.get('user');
    const token = c.req.param('token');
    if (!rateLimit(`accept:${user.id}`, 30, 60_000)) throw new HttpError(429, 'Too many attempts, try again shortly');
    const { room, joined } = rooms.redeemInvite(db, token, user.id);
    if (joined) emit(db, room.id, 'member.joined', user.id, { member: memberDto(rooms.member(db, room.id, user.id)!) });
    return c.json({ roomId: room.id, joined });
  });

  /**
   * Create a restricted guest account from an invite link, and join its room.
   * Only works for links an administrator marked as allowing sign-up.
   */
  app.post('/api/v1/invites/:token/signup', async c => {
    const db = c.get('db');
    const token = c.req.param('token');
    if (!rateLimit(`signup:${token.slice(0, 12)}`, 20, 60_000)) throw new HttpError(429, 'Too many attempts, try again shortly');
    const inv = rooms.inviteByToken(db, token);
    if (!inv || !inv.allowSignup) throw new HttpError(403, 'This invitation does not allow creating an account');
    const body = await c.req.json().catch(() => ({}));
    const username = text(body.username, 32, 'username', true).toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new HttpError(400, 'Username must be 3-32 letters, numbers, dots, dashes or underscores');
    const name = text(body.name, 80, 'name', true);
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
    const email = text(body.email, 200, 'email') || `${username}@guest.local`;
    const passwordHash = await hashPassword(password);

    const { user, room } = db.tx(() => {
      // Validate the link first, so a dead link never leaves a stray account behind.
      const state = inviteState(inv);
      if (state !== 'ok') throw new HttpError(410, state === 'used_up' ? 'This invitation has already been used' : `This invitation has ${state}`);
      const created = users.create(db, {
        username, name, email, passwordHash, permissions: { ...NO_PERMISSIONS }, assignedLibraryIds: [], isGuest: true
      });
      return { user: created, room: rooms.redeemInvite(db, token, created.id).room };
    });
    emit(db, room.id, 'member.joined', user.id, { member: memberDto(rooms.member(db, room.id, user.id)!) });
    const [accessToken, refreshToken] = await Promise.all([signAccessToken(c.env, user), signRefreshToken(c.env, user)]);
    return c.json({ accessToken, refreshToken, user: toUserDto(user), roomId: room.id }, 201);
  });
}
