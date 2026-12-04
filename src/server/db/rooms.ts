/** Reading rooms: one book, several readers, shared annotations and discussion. */
import { randomBytes } from 'node:crypto';
import type { Db } from './sqlite';
import { HttpError, type UserRecord } from '../api/types';

export const MAX_MEMBERS = 50;
export const MAX_COMMENT = 4000;
export const MAX_ANNOTATION_BYTES = 512 * 1024;
const EVENT_KEEP_DAYS = 30;
const EVENT_KEEP_PER_ROOM = 2000;

export type RoomRole = 'owner' | 'member';

export interface RoomRecord {
  id: number;
  name: string;
  description: string;
  bookId: number;
  ownerId: number;
  membersCanInvite: boolean;
  createdAt: string;
  archivedAt: string | null;
}

export interface MemberRecord {
  roomId: number;
  userId: number;
  role: RoomRole;
  joinedAt: string;
  name: string;
  username: string;
  isGuest: boolean;
  progressPage: number | null;
  progressPct: number | null;
  progressAt: string | null;
  lastReadEventId: number;
}

export interface InviteRecord {
  id: number;
  roomId: number;
  token: string;
  createdBy: number;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  uses: number;
  revokedAt: string | null;
  allowSignup: boolean;
}
export type InviteState = 'ok' | 'expired' | 'revoked' | 'used_up';

export interface RoomAnnotationRecord {
  roomId: number;
  id: string;
  userId: number;
  page: number;
  kind: string;
  quote: string;
  color: string | null;
  payload: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface CommentRecord {
  id: number;
  roomId: number;
  annotationId: string | null;
  page: number | null;
  userId: number;
  body: string;
  replyTo: number | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}

export interface EventRecord {
  id: number;
  roomId: number;
  type: string;
  actorId: number | null;
  payload: unknown;
  createdAt: string;
}

const nowIso = () => new Date().toISOString();
const json = <T>(text: string, fallback: T): T => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
};

/* --------------------------------- mappers --------------------------------- */

interface RoomRow {
  id: number; name: string; description: string; book_id: number; owner_id: number;
  members_can_invite: number; created_at: string; archived_at: string | null;
}
const toRoom = (r: RoomRow): RoomRecord => ({
  id: r.id, name: r.name, description: r.description, bookId: r.book_id, ownerId: r.owner_id,
  membersCanInvite: r.members_can_invite === 1, createdAt: r.created_at, archivedAt: r.archived_at
});

interface MemberRow {
  room_id: number; user_id: number; role: string; joined_at: string; name: string; username: string;
  is_guest: number; progress_page: number | null; progress_pct: number | null; progress_at: string | null;
  last_read_event_id: number;
}
const MEMBER_SELECT = `SELECT m.room_id, m.user_id, m.role, m.joined_at, m.progress_page, m.progress_pct, m.progress_at,
  m.last_read_event_id, u.name, u.username, u.is_guest FROM room_members m JOIN users u ON u.id = m.user_id`;
const toMember = (r: MemberRow): MemberRecord => ({
  roomId: r.room_id, userId: r.user_id, role: r.role as RoomRole, joinedAt: r.joined_at, name: r.name,
  username: r.username, isGuest: r.is_guest === 1, progressPage: r.progress_page, progressPct: r.progress_pct,
  progressAt: r.progress_at, lastReadEventId: r.last_read_event_id
});

interface InviteRow {
  id: number; room_id: number; token: string; created_by: number; created_at: string; expires_at: string | null;
  max_uses: number | null; uses: number; revoked_at: string | null; allow_signup: number;
}
const toInvite = (r: InviteRow): InviteRecord => ({
  id: r.id, roomId: r.room_id, token: r.token, createdBy: r.created_by, createdAt: r.created_at, expiresAt: r.expires_at,
  maxUses: r.max_uses, uses: r.uses, revokedAt: r.revoked_at, allowSignup: r.allow_signup === 1
});

export function inviteState(inv: InviteRecord, now = Date.now()): InviteState {
  if (inv.revokedAt) return 'revoked';
  if (inv.expiresAt && Date.parse(inv.expiresAt) <= now) return 'expired';
  if (inv.maxUses !== null && inv.uses >= inv.maxUses) return 'used_up';
  return 'ok';
}

interface AnnRow {
  room_id: number; id: string; user_id: number; page: number; kind: string; quote: string; color: string | null;
  payload: string; created_at: string; updated_at: string;
}
const toAnn = (r: AnnRow): RoomAnnotationRecord => ({
  roomId: r.room_id, id: r.id, userId: r.user_id, page: r.page, kind: r.kind, quote: r.quote, color: r.color,
  payload: json(r.payload, null), createdAt: r.created_at, updatedAt: r.updated_at
});

interface CommentRow {
  id: number; room_id: number; annotation_id: string | null; page: number | null; user_id: number; body: string;
  reply_to: number | null; created_at: string; edited_at: string | null; deleted_at: string | null;
}
const toComment = (r: CommentRow): CommentRecord => ({
  id: r.id, roomId: r.room_id, annotationId: r.annotation_id, page: r.page, userId: r.user_id, body: r.body,
  replyTo: r.reply_to, createdAt: r.created_at, editedAt: r.edited_at, deletedAt: r.deleted_at
});

/* ----------------------------------- rooms ----------------------------------- */

export const rooms = {
  byId(db: Db, id: number): RoomRecord | undefined {
    const r = db.get<RoomRow>('SELECT * FROM rooms WHERE id = ?', id);
    return r && toRoom(r);
  },

  /** Rooms the user belongs to, most recently active first. */
  listForUser(db: Db, userId: number): RoomRecord[] {
    return db
      .all<RoomRow>(
        `SELECT r.* FROM rooms r JOIN room_members m ON m.room_id = r.id WHERE m.user_id = ?
         ORDER BY COALESCE((SELECT MAX(e.id) FROM room_events e WHERE e.room_id = r.id), 0) DESC, r.id DESC`,
        userId
      )
      .map(toRoom);
  },

  create(db: Db, input: { name: string; description: string; bookId: number; ownerId: number }): RoomRecord {
    return db.tx(() => {
      const now = nowIso();
      const { id } = db.run(
        'INSERT INTO rooms (name, description, book_id, owner_id, created_at) VALUES (?, ?, ?, ?, ?)',
        input.name, input.description, input.bookId, input.ownerId, now
      );
      db.run("INSERT INTO room_members (room_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)", id, input.ownerId, now);
      return rooms.byId(db, id)!;
    });
  },

  update(db: Db, id: number, patch: { name?: string; description?: string; membersCanInvite?: boolean; archived?: boolean }): RoomRecord {
    const r = rooms.byId(db, id)!;
    db.run(
      'UPDATE rooms SET name = ?, description = ?, members_can_invite = ?, archived_at = ? WHERE id = ?',
      patch.name ?? r.name,
      patch.description ?? r.description,
      patch.membersCanInvite ?? r.membersCanInvite,
      patch.archived === undefined ? r.archivedAt : patch.archived ? (r.archivedAt ?? nowIso()) : null,
      id
    );
    return rooms.byId(db, id)!;
  },

  remove: (db: Db, id: number): void => {
    db.run('DELETE FROM rooms WHERE id = ?', id);
  },

  /**
   * Before a user is deleted: hand each room they own to its longest-standing other
   * member, or delete the room if nobody else is in it.
   */
  reassignOwned(db: Db, userId: number): void {
    db.tx(() => {
      for (const room of db.all<RoomRow>('SELECT * FROM rooms WHERE owner_id = ?', userId)) {
        const next = db.get<{ user_id: number }>(
          'SELECT user_id FROM room_members WHERE room_id = ? AND user_id != ? ORDER BY joined_at, user_id LIMIT 1', room.id, userId
        );
        if (!next) rooms.remove(db, room.id);
        else rooms.transferOwner(db, room.id, next.user_id);
      }
    });
  },

  transferOwner(db: Db, roomId: number, newOwnerId: number): void {
    db.tx(() => {
      db.run("UPDATE room_members SET role = 'member' WHERE room_id = ? AND role = 'owner'", roomId);
      db.run("UPDATE room_members SET role = 'owner' WHERE room_id = ? AND user_id = ?", roomId, newOwnerId);
      db.run('UPDATE rooms SET owner_id = ? WHERE id = ?', newOwnerId, roomId);
    });
  },

  /* ---- members ---- */

  members: (db: Db, roomId: number): MemberRecord[] =>
    db.all<MemberRow>(`${MEMBER_SELECT} WHERE m.room_id = ? ORDER BY m.joined_at, m.user_id`, roomId).map(toMember),

  member(db: Db, roomId: number, userId: number): MemberRecord | undefined {
    const r = db.get<MemberRow>(`${MEMBER_SELECT} WHERE m.room_id = ? AND m.user_id = ?`, roomId, userId);
    return r && toMember(r);
  },

  memberCount: (db: Db, roomId: number): number =>
    db.get<{ n: number }>('SELECT COUNT(*) AS n FROM room_members WHERE room_id = ?', roomId)!.n,

  /** Idempotent. Returns true when the user was newly added. */
  addMember(db: Db, roomId: number, userId: number): boolean {
    return db.tx(() => {
      if (rooms.member(db, roomId, userId)) return false;
      if (rooms.memberCount(db, roomId) >= MAX_MEMBERS) throw new HttpError(409, `This room is full (${MAX_MEMBERS} readers)`);
      // Start the unread counter at "now", so a newcomer isn't told about the whole history.
      db.run(
        'INSERT INTO room_members (room_id, user_id, role, joined_at, last_read_event_id) VALUES (?, ?, ?, ?, ?)',
        roomId, userId, 'member', nowIso(), rooms.latestEventId(db, roomId)
      );
      db.run("UPDATE room_invitations SET status = 'accepted', responded_at = ? WHERE room_id = ? AND invited_user_id = ? AND status = 'pending'", nowIso(), roomId, userId);
      return true;
    });
  },

  removeMember: (db: Db, roomId: number, userId: number): void => {
    db.run('DELETE FROM room_members WHERE room_id = ? AND user_id = ?', roomId, userId);
  },

  setProgress(db: Db, roomId: number, userId: number, page: number, pct: number | null): void {
    db.run('UPDATE room_members SET progress_page = ?, progress_pct = ?, progress_at = ? WHERE room_id = ? AND user_id = ?', page, pct, nowIso(), roomId, userId);
  },

  touchSeen: (db: Db, roomId: number, userId: number): void => {
    db.run('UPDATE room_members SET last_seen_at = ? WHERE room_id = ? AND user_id = ?', nowIso(), roomId, userId);
  },

  /* ---- link invites ---- */

  createInvite(
    db: Db, roomId: number, createdBy: number,
    opts: { expiresAt: string | null; maxUses: number | null; allowSignup: boolean }
  ): InviteRecord {
    const token = randomBytes(24).toString('base64url'); // 192 bits: unguessable
    const { id } = db.run(
      'INSERT INTO room_invites (room_id, token, created_by, created_at, expires_at, max_uses, allow_signup) VALUES (?, ?, ?, ?, ?, ?, ?)',
      roomId, token, createdBy, nowIso(), opts.expiresAt, opts.maxUses, opts.allowSignup
    );
    return toInvite(db.get<InviteRow>('SELECT * FROM room_invites WHERE id = ?', id)!);
  },

  invites: (db: Db, roomId: number): InviteRecord[] =>
    db.all<InviteRow>('SELECT * FROM room_invites WHERE room_id = ? ORDER BY id DESC', roomId).map(toInvite),

  inviteByToken(db: Db, token: string): InviteRecord | undefined {
    const r = db.get<InviteRow>('SELECT * FROM room_invites WHERE token = ?', token);
    return r && toInvite(r);
  },

  revokeInvite: (db: Db, roomId: number, inviteId: number): boolean =>
    db.run('UPDATE room_invites SET revoked_at = ? WHERE id = ? AND room_id = ? AND revoked_at IS NULL', nowIso(), inviteId, roomId).changes > 0,

  /**
   * Join through a link. Validity is checked and the use counted in one
   * transaction, so two people cannot both take the last seat of a limited link.
   */
  redeemInvite(db: Db, token: string, userId: number): { room: RoomRecord; joined: boolean } {
    return db.tx(() => {
      const inv = rooms.inviteByToken(db, token);
      if (!inv) throw new HttpError(404, 'This invitation link is not valid');
      const room = rooms.byId(db, inv.roomId);
      if (!room) throw new HttpError(404, 'This invitation link is not valid');
      if (rooms.member(db, room.id, userId)) return { room, joined: false }; // already in: no use consumed
      const state = inviteState(inv);
      if (state !== 'ok') throw new HttpError(410, state === 'used_up' ? 'This invitation has already been used' : `This invitation has ${state}`);
      if (room.archivedAt) throw new HttpError(409, 'This room is archived');
      rooms.addMember(db, room.id, userId);
      db.run('UPDATE room_invites SET uses = uses + 1 WHERE id = ?', inv.id);
      return { room, joined: true };
    });
  },

  /* ---- direct invitations ---- */

  inviteUser(db: Db, roomId: number, invitedUserId: number, invitedBy: number): number {
    return db.tx(() => {
      if (rooms.member(db, roomId, invitedUserId)) throw new HttpError(409, 'They are already in this room');
      const existing = db.get<{ id: number; status: string }>('SELECT id, status FROM room_invitations WHERE room_id = ? AND invited_user_id = ?', roomId, invitedUserId);
      if (existing?.status === 'pending') throw new HttpError(409, 'They already have a pending invitation');
      if (existing) {
        db.run("UPDATE room_invitations SET status = 'pending', invited_by = ?, created_at = ?, responded_at = NULL WHERE id = ?", invitedBy, nowIso(), existing.id);
        return existing.id;
      }
      return db.run('INSERT INTO room_invitations (room_id, invited_user_id, invited_by, created_at) VALUES (?, ?, ?, ?)', roomId, invitedUserId, invitedBy, nowIso()).id;
    });
  },

  pendingInvitationsFor: (db: Db, userId: number) =>
    db.all<{ id: number; room_id: number; room_name: string; book_id: number; invited_by: number; inviter_name: string; created_at: string }>(
      `SELECT i.id, i.room_id, r.name AS room_name, r.book_id, i.invited_by, u.name AS inviter_name, i.created_at
       FROM room_invitations i JOIN rooms r ON r.id = i.room_id JOIN users u ON u.id = i.invited_by
       WHERE i.invited_user_id = ? AND i.status = 'pending' AND r.archived_at IS NULL ORDER BY i.id DESC`,
      userId
    ),

  pendingForRoom: (db: Db, roomId: number) =>
    db.all<{ id: number; invited_user_id: number; username: string; name: string; created_at: string }>(
      `SELECT i.id, i.invited_user_id, u.username, u.name, i.created_at FROM room_invitations i JOIN users u ON u.id = i.invited_user_id
       WHERE i.room_id = ? AND i.status = 'pending' ORDER BY i.id DESC`,
      roomId
    ),

  /** Accept or decline one of your own pending invitations. Returns the room id. */
  respondInvitation(db: Db, invitationId: number, userId: number, accept: boolean): number {
    return db.tx(() => {
      const inv = db.get<{ id: number; room_id: number }>("SELECT id, room_id FROM room_invitations WHERE id = ? AND invited_user_id = ? AND status = 'pending'", invitationId, userId);
      if (!inv) throw new HttpError(404, 'Invitation not found');
      const room = rooms.byId(db, inv.room_id);
      if (!room) throw new HttpError(404, 'Invitation not found');
      if (accept) {
        if (room.archivedAt) throw new HttpError(409, 'This room is archived');
        rooms.addMember(db, inv.room_id, userId); // also marks the invitation accepted
      } else {
        db.run("UPDATE room_invitations SET status = 'declined', responded_at = ? WHERE id = ?", nowIso(), invitationId);
      }
      return inv.room_id;
    });
  },

  revokeInvitation: (db: Db, roomId: number, invitationId: number): boolean =>
    db.run("UPDATE room_invitations SET status = 'revoked', responded_at = ? WHERE id = ? AND room_id = ? AND status = 'pending'", nowIso(), invitationId, roomId).changes > 0,

  /* ---- shared annotations ---- */

  annotations: (db: Db, roomId: number): RoomAnnotationRecord[] =>
    db.all<AnnRow>('SELECT * FROM room_annotations WHERE room_id = ? ORDER BY page, created_at, id', roomId).map(toAnn),

  annotation(db: Db, roomId: number, id: string): RoomAnnotationRecord | undefined {
    const r = db.get<AnnRow>('SELECT * FROM room_annotations WHERE room_id = ? AND id = ?', roomId, id);
    return r && toAnn(r);
  },

  /** Create or update one annotation. Only its author may change it. */
  upsertAnnotation(
    db: Db, roomId: number, userId: number,
    a: { id: string; page: number; kind: string; quote: string; color: string | null; payload: unknown }
  ): { annotation: RoomAnnotationRecord; created: boolean } {
    return db.tx(() => {
      const existing = rooms.annotation(db, roomId, a.id);
      if (existing && existing.userId !== userId) throw new HttpError(403, 'You can only change your own annotations');
      const payload = JSON.stringify(a.payload);
      if (payload.length > MAX_ANNOTATION_BYTES) throw new HttpError(413, 'That annotation is too large to share');
      const now = nowIso();
      if (existing) {
        db.run('UPDATE room_annotations SET page = ?, kind = ?, quote = ?, color = ?, payload = ?, updated_at = ? WHERE room_id = ? AND id = ?', a.page, a.kind, a.quote, a.color, payload, now, roomId, a.id);
      } else {
        db.run('INSERT INTO room_annotations (room_id, id, user_id, page, kind, quote, color, payload, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', roomId, a.id, userId, a.page, a.kind, a.quote, a.color, payload, now, now);
      }
      return { annotation: rooms.annotation(db, roomId, a.id)!, created: !existing };
    });
  },

  /** Deleting a highlight also deletes the discussion attached to it. */
  deleteAnnotation: (db: Db, roomId: number, id: string): void => {
    db.tx(() => {
      db.run('DELETE FROM room_comments WHERE room_id = ? AND annotation_id = ?', roomId, id);
      db.run('DELETE FROM room_annotations WHERE room_id = ? AND id = ?', roomId, id);
    });
  },

  /* ---- discussion ---- */

  comments: (db: Db, roomId: number): CommentRecord[] =>
    db.all<CommentRow>('SELECT * FROM room_comments WHERE room_id = ? ORDER BY id', roomId).map(toComment),

  comment(db: Db, roomId: number, id: number): CommentRecord | undefined {
    const r = db.get<CommentRow>('SELECT * FROM room_comments WHERE room_id = ? AND id = ?', roomId, id);
    return r && toComment(r);
  },

  addComment(db: Db, roomId: number, userId: number, c: { body: string; annotationId: string | null; page: number | null; replyTo: number | null }): CommentRecord {
    return db.tx(() => {
      if (c.annotationId && !rooms.annotation(db, roomId, c.annotationId)) throw new HttpError(404, 'That highlight no longer exists');
      let { annotationId, page } = c;
      if (c.replyTo !== null) {
        const parent = rooms.comment(db, roomId, c.replyTo);
        if (!parent) throw new HttpError(404, 'The comment you are replying to no longer exists');
        // A reply lives in the same conversation as the comment it answers.
        annotationId = parent.annotationId;
        page = parent.page;
      }
      const { id } = db.run(
        'INSERT INTO room_comments (room_id, annotation_id, page, user_id, body, reply_to, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        roomId, annotationId, page, userId, c.body, c.replyTo, nowIso()
      );
      return rooms.comment(db, roomId, id)!;
    });
  },

  editComment(db: Db, roomId: number, id: number, body: string): CommentRecord {
    db.run('UPDATE room_comments SET body = ?, edited_at = ? WHERE room_id = ? AND id = ? AND deleted_at IS NULL', body, nowIso(), roomId, id);
    return rooms.comment(db, roomId, id)!;
  },

  /** Soft delete: replies keep their place in the thread, showing "deleted". */
  deleteComment(db: Db, roomId: number, id: number): CommentRecord {
    db.run("UPDATE room_comments SET body = '', deleted_at = ? WHERE room_id = ? AND id = ?", nowIso(), roomId, id);
    return rooms.comment(db, roomId, id)!;
  },

  /* ---- durable events (for catching up after a dropped connection) ---- */

  latestEventId: (db: Db, roomId: number): number =>
    db.get<{ id: number | null }>('SELECT MAX(id) AS id FROM room_events WHERE room_id = ?', roomId)?.id ?? 0,

  addEvent(db: Db, roomId: number, type: string, actorId: number | null, payload: unknown): EventRecord {
    const { id } = db.run('INSERT INTO room_events (room_id, type, actor_id, payload, created_at) VALUES (?, ?, ?, ?, ?)', roomId, type, actorId, JSON.stringify(payload), nowIso());
    // Housekeeping, a little at a time: old and surplus events are not needed.
    if (id % 50 === 0) {
      db.run("DELETE FROM room_events WHERE room_id = ? AND created_at < datetime('now', ?)", roomId, `-${EVENT_KEEP_DAYS} days`);
      db.run('DELETE FROM room_events WHERE room_id = ? AND id <= (SELECT MAX(id) FROM room_events WHERE room_id = ?) - ?', roomId, roomId, EVENT_KEEP_PER_ROOM);
    }
    return { id, roomId, type, actorId, payload, createdAt: nowIso() };
  },

  eventsSince(db: Db, roomId: number, sinceId: number, limit: number): EventRecord[] {
    return db
      .all<{ id: number; room_id: number; type: string; actor_id: number | null; payload: string; created_at: string }>(
        'SELECT * FROM room_events WHERE room_id = ? AND id > ? ORDER BY id LIMIT ?', roomId, sinceId, limit
      )
      .map(r => ({ id: r.id, roomId: r.room_id, type: r.type, actorId: r.actor_id, payload: json(r.payload, null), createdAt: r.created_at }));
  },

  /** What happened since you last looked, ignoring your own actions. */
  unreadCount: (db: Db, roomId: number, userId: number): number =>
    db.get<{ n: number }>(
      `SELECT COUNT(*) AS n FROM room_events e
       WHERE e.room_id = ? AND e.type IN ('annotation.created', 'comment.created') AND COALESCE(e.actor_id, 0) != ?
         AND e.id > (SELECT last_read_event_id FROM room_members WHERE room_id = ? AND user_id = ?)`,
      roomId, userId, roomId, userId
    )!.n,

  markRead: (db: Db, roomId: number, userId: number): void => {
    db.run('UPDATE room_members SET last_read_event_id = ? WHERE room_id = ? AND user_id = ?', rooms.latestEventId(db, roomId), roomId, userId);
  }
};

export const isGuestUser = (u: UserRecord): boolean => u.isGuest === true;
