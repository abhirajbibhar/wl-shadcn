import { api } from './client';
import type { Book, User } from './types';

export interface RoomBookBrief {
  id: number;
  title: string;
  authors: string[];
  hasCover: boolean;
  coverUpdatedOn: string | null;
  pageCount: number | null;
}

export interface RoomMember {
  userId: number;
  name: string;
  username: string;
  role: 'owner' | 'member';
  isGuest: boolean;
  joinedAt: string;
  online: boolean;
  page: number | null;
  percentage: number | null;
}

export interface RoomSummary {
  id: number;
  name: string;
  description: string;
  archived: boolean;
  role: 'owner' | 'member';
  createdAt: string;
  memberCount: number;
  onlineCount: number;
  unread: number;
  members: { userId: number; name: string }[];
  book: RoomBookBrief;
  myPage: number | null;
  myPercentage: number | null;
}

export interface Room extends Omit<RoomSummary, 'book' | 'members'> {
  ownerId: number;
  membersCanInvite: boolean;
  canInvite: boolean;
  /** The last durable event at load time: where the live stream should resume from. */
  lastEventId: number;
  /** The book as the reader needs it; `pdfProgress` is *this room's* resume point for the current user. */
  book: Book;
  members: RoomMember[];
}

export interface RoomAnnotation {
  id: string;
  userId: number;
  authorName: string;
  page: number;
  kind: string;
  quote: string;
  color: string | null;
  payload: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface RoomComment {
  id: number;
  userId: number;
  authorName: string;
  annotationId: string | null;
  page: number | null;
  body: string;
  deleted: boolean;
  replyTo: number | null;
  replyPreview: { id: number; authorName: string; body: string; deleted: boolean } | null;
  createdAt: string;
  editedAt: string | null;
}

export interface RoomInviteLink {
  id: number;
  token: string;
  /** Path only (e.g. /join/abc). Prefix with the page origin to share. */
  url: string;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number | null;
  uses: number;
  allowSignup: boolean;
  status: 'ok' | 'expired' | 'revoked' | 'used_up';
}

export interface RoomInvites {
  links: RoomInviteLink[];
  pending: { id: number; userId: number; username: string; name: string; createdAt: string }[];
}

export interface InboxInvitation {
  id: number;
  roomId: number;
  roomName: string;
  bookTitle: string;
  invitedBy: string;
  createdAt: string;
}

export interface InvitePreview {
  state: 'ok' | 'expired' | 'revoked' | 'used_up' | 'archived';
  room: { name: string; description: string; memberCount: number };
  book: RoomBookBrief;
  invitedBy: string;
  allowSignup: boolean;
  expiresAt: string | null;
}

export interface PresenceEntry {
  userId: number;
  online: boolean;
  page: number | null;
  percentage: number | null;
}

export const roomsApi = {
  list: () => api.get<RoomSummary[]>('/api/v1/rooms'),
  get: (id: number) => api.get<Room>(`/api/v1/rooms/${id}`),
  create: (body: { bookId: number; name?: string; description?: string }) => api.post<Room>('/api/v1/rooms', body),
  update: (id: number, body: Partial<{ name: string; description: string; membersCanInvite: boolean; archived: boolean }>) =>
    api.patch<Room>(`/api/v1/rooms/${id}`, body),
  remove: (id: number) => api.delete<void>(`/api/v1/rooms/${id}`),
  leave: (id: number) => api.post<void>(`/api/v1/rooms/${id}/leave`),
  removeMember: (id: number, userId: number) => api.delete<void>(`/api/v1/rooms/${id}/members/${userId}`),
  transfer: (id: number, userId: number) => api.post<Room>(`/api/v1/rooms/${id}/transfer`, { userId }),
  presence: (id: number, page: number, totalPages?: number) => api.post<void>(`/api/v1/rooms/${id}/presence`, { page, totalPages }),
  markRead: (id: number) => api.post<void>(`/api/v1/rooms/${id}/read`),

  annotations: (id: number) => api.get<RoomAnnotation[]>(`/api/v1/rooms/${id}/annotations`),
  putAnnotation: (id: number, annId: string, body: { page: number; kind: string; quote: string; color: string | null; payload: unknown }) =>
    api.put<RoomAnnotation>(`/api/v1/rooms/${id}/annotations/${encodeURIComponent(annId)}`, body),
  deleteAnnotation: (id: number, annId: string) => api.delete<void>(`/api/v1/rooms/${id}/annotations/${encodeURIComponent(annId)}`),
  saveNote: (id: number, annId: string) =>
    api.post<{ created: boolean }>(`/api/v1/rooms/${id}/annotations/${encodeURIComponent(annId)}/save-note`),

  comments: (id: number) => api.get<RoomComment[]>(`/api/v1/rooms/${id}/comments`),
  addComment: (id: number, body: { body: string; annotationId?: string | null; page?: number | null; replyTo?: number | null }) =>
    api.post<RoomComment>(`/api/v1/rooms/${id}/comments`, body),
  editComment: (id: number, commentId: number, body: string) => api.patch<RoomComment>(`/api/v1/rooms/${id}/comments/${commentId}`, { body }),
  deleteComment: (id: number, commentId: number) => api.delete<void>(`/api/v1/rooms/${id}/comments/${commentId}`),

  invites: (id: number) => api.get<RoomInvites>(`/api/v1/rooms/${id}/invites`),
  createInvite: (id: number, body: { expiresInDays?: number | null; maxUses?: number | null; allowSignup?: boolean }) =>
    api.post<RoomInviteLink>(`/api/v1/rooms/${id}/invites`, body),
  revokeInvite: (id: number, inviteId: number) => api.delete<void>(`/api/v1/rooms/${id}/invites/${inviteId}`),
  inviteUser: (id: number, username: string) =>
    api.post<{ ok: true; username: string; name: string }>(`/api/v1/rooms/${id}/invitations`, { username }),
  revokeInvitation: (id: number, invitationId: number) => api.delete<void>(`/api/v1/rooms/${id}/invitations/${invitationId}`),

  inbox: () => api.get<InboxInvitation[]>('/api/v1/invitations'),
  accept: (invitationId: number) => api.post<{ roomId: number }>(`/api/v1/invitations/${invitationId}/accept`),
  decline: (invitationId: number) => api.post<void>(`/api/v1/invitations/${invitationId}/decline`),

  preview: (token: string) => api.get<InvitePreview>(`/api/v1/invites/${encodeURIComponent(token)}`),
  join: (token: string) => api.post<{ roomId: number; joined: boolean }>(`/api/v1/invites/${encodeURIComponent(token)}/accept`),
  signup: (token: string, body: { username: string; name: string; password: string; email?: string }) =>
    api.post<{ accessToken: string; refreshToken: string; user: User; roomId: number }>(`/api/v1/invites/${encodeURIComponent(token)}/signup`, body)
};

/** What `HingedCover` needs to draw a room's book. */
export const briefCover = (b: RoomBookBrief) => ({
  id: b.id,
  coverUpdatedOn: b.coverUpdatedOn ?? undefined,
  coverExt: b.hasCover ? 'jpg' : undefined
});
