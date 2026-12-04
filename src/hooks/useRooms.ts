import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  roomsApi,
  type PresenceEntry,
  type RoomAnnotation,
  type RoomComment
} from '../api/rooms';
import { openEventStream, type SseMessage, type StreamStatus } from '../lib/sse';
import { useNavigate } from '~/router/compat';

export const roomKeys = {
  list: ['rooms'] as const,
  inbox: ['room-invitations'] as const,
  room: (id: number) => ['room', id] as const,
  annotations: (id: number) => ['room', id, 'annotations'] as const,
  comments: (id: number) => ['room', id, 'comments'] as const,
  invites: (id: number) => ['room', id, 'invites'] as const
};

/** The rooms you are in. There is no stream for the list, so it refreshes now and then. */
export function useRooms() {
  return useQuery({ queryKey: roomKeys.list, queryFn: roomsApi.list, refetchInterval: 30_000 });
}

/** Invitations waiting for your answer. */
export function useInbox() {
  return useQuery({ queryKey: roomKeys.inbox, queryFn: roomsApi.inbox, refetchInterval: 60_000 });
}

export function useRoom(id: number) {
  return useQuery({ queryKey: roomKeys.room(id), queryFn: () => roomsApi.get(id), retry: false });
}

export function useRoomAnnotations(id: number) {
  return useQuery({ queryKey: roomKeys.annotations(id), queryFn: () => roomsApi.annotations(id) });
}

export function useRoomComments(id: number) {
  return useQuery({ queryKey: roomKeys.comments(id), queryFn: () => roomsApi.comments(id) });
}

export function useRoomInvites(id: number, enabled: boolean) {
  return useQuery({ queryKey: roomKeys.invites(id), queryFn: () => roomsApi.invites(id), enabled });
}

/** Total of unread room activity and pending invitations, for the sidebar badge. */
export function useRoomBadge(): number {
  const { data: rooms } = useRooms();
  const { data: inbox } = useInbox();
  return (rooms ?? []).reduce((n, r) => n + r.unread, 0) + (inbox?.length ?? 0);
}

/* ------------------------------ mutations ------------------------------ */

const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Something went wrong');

export function useRoomMutations(roomId?: number) {
  const qc = useQueryClient();
  const refreshRoom = () => {
    if (roomId !== undefined) void qc.invalidateQueries({ queryKey: roomKeys.room(roomId) });
    void qc.invalidateQueries({ queryKey: roomKeys.list });
  };
  const refreshInvites = () => {
    if (roomId !== undefined) void qc.invalidateQueries({ queryKey: roomKeys.invites(roomId) });
  };
  return {
    create: useMutation({ mutationFn: roomsApi.create, onSuccess: () => void qc.invalidateQueries({ queryKey: roomKeys.list }), onError: fail }),
    update: useMutation({
      mutationFn: (body: Parameters<typeof roomsApi.update>[1]) => roomsApi.update(roomId!, body),
      onSuccess: refreshRoom,
      onError: fail
    }),
    remove: useMutation({ mutationFn: () => roomsApi.remove(roomId!), onSuccess: refreshRoom, onError: fail }),
    leave: useMutation({ mutationFn: () => roomsApi.leave(roomId!), onSuccess: refreshRoom, onError: fail }),
    removeMember: useMutation({ mutationFn: (userId: number) => roomsApi.removeMember(roomId!, userId), onSuccess: refreshRoom, onError: fail }),
    transfer: useMutation({ mutationFn: (userId: number) => roomsApi.transfer(roomId!, userId), onSuccess: refreshRoom, onError: fail }),
    createInvite: useMutation({
      mutationFn: (body: Parameters<typeof roomsApi.createInvite>[1]) => roomsApi.createInvite(roomId!, body),
      onSuccess: refreshInvites,
      onError: fail
    }),
    revokeInvite: useMutation({ mutationFn: (id: number) => roomsApi.revokeInvite(roomId!, id), onSuccess: refreshInvites, onError: fail }),
    inviteUser: useMutation({ mutationFn: (username: string) => roomsApi.inviteUser(roomId!, username), onSuccess: refreshInvites, onError: fail }),
    revokeInvitation: useMutation({ mutationFn: (id: number) => roomsApi.revokeInvitation(roomId!, id), onSuccess: refreshInvites, onError: fail }),
    addComment: useMutation({ mutationFn: (body: Parameters<typeof roomsApi.addComment>[1]) => roomsApi.addComment(roomId!, body), onError: fail }),
    editComment: useMutation({
      mutationFn: (v: { id: number; body: string }) => roomsApi.editComment(roomId!, v.id, v.body),
      onError: fail
    }),
    deleteComment: useMutation({ mutationFn: (id: number) => roomsApi.deleteComment(roomId!, id), onError: fail }),
    deleteAnnotation: useMutation({ mutationFn: (id: string) => roomsApi.deleteAnnotation(roomId!, id), onError: fail }),
    saveNote: useMutation({
      mutationFn: (id: string) => roomsApi.saveNote(roomId!, id),
      onSuccess: r => {
        toast.success(r.created ? 'Saved to your notes' : 'Already in your notes');
        void qc.invalidateQueries({ queryKey: ['notes'] });
      },
      onError: fail
    })
  };
}

export function useInboxMutations() {
  const qc = useQueryClient();
  const done = () => {
    void qc.invalidateQueries({ queryKey: roomKeys.inbox });
    void qc.invalidateQueries({ queryKey: roomKeys.list });
  };
  return {
    accept: useMutation({ mutationFn: roomsApi.accept, onSuccess: done, onError: fail }),
    decline: useMutation({ mutationFn: roomsApi.decline, onSuccess: done, onError: fail })
  };
}

/* ----------------------------- live stream ----------------------------- */

const upsert = <T extends { id: string | number }>(list: T[] | undefined, item: T): T[] => {
  const rest = (list ?? []).filter(x => x.id !== item.id);
  return [...rest, item];
};

/** Apply one durable event to the cached room data. Exported so it can be tested. */
export function applyRoomEvent(qc: QueryClient, roomId: number, type: string, payload: any): void {
  switch (type) {
    case 'annotation.created':
    case 'annotation.updated':
      qc.setQueryData<RoomAnnotation[]>(roomKeys.annotations(roomId), list => upsert(list, payload.annotation as RoomAnnotation));
      break;
    case 'annotation.deleted':
      qc.setQueryData<RoomAnnotation[]>(roomKeys.annotations(roomId), list => (list ?? []).filter(a => a.id !== payload.id));
      // Its discussion goes with it.
      qc.setQueryData<RoomComment[]>(roomKeys.comments(roomId), list => (list ?? []).filter(c => c.annotationId !== payload.id));
      break;
    case 'comment.created':
    case 'comment.edited':
      qc.setQueryData<RoomComment[]>(roomKeys.comments(roomId), list => {
        const next = upsert(list, payload.comment as RoomComment);
        const c = payload.comment as RoomComment;
        // An edit changes the quote shown in replies to it.
        return type === 'comment.edited'
          ? next.map(x => (x.replyPreview && x.replyPreview.id === c.id ? { ...x, replyPreview: { ...x.replyPreview, body: c.body.slice(0, 140) } } : x))
          : next;
      });
      break;
    case 'comment.deleted':
      qc.setQueryData<RoomComment[]>(roomKeys.comments(roomId), list =>
        (list ?? []).map(c =>
          c.id === payload.id
            ? { ...c, body: '', deleted: true }
            : c.replyPreview && c.replyPreview.id === payload.id
              ? { ...c, replyPreview: { ...c.replyPreview, body: '', deleted: true } }
              : c
        )
      );
      break;
    case 'member.joined':
    case 'member.left':
    case 'member.removed':
    case 'room.updated':
    case 'room.owner':
      void qc.invalidateQueries({ queryKey: roomKeys.room(roomId) });
      void qc.invalidateQueries({ queryKey: roomKeys.list });
      break;
    case 'resync':
      void qc.invalidateQueries({ queryKey: ['room', roomId] });
      break;
  }
}

/**
 * Keeps one room live: opens the event stream, folds durable events into the
 * query cache, and tracks who is online and on which page.
 *
 * `onEvent` also receives every event (e.g. so the PDF viewer can apply remote
 * annotations); it may change between renders without reconnecting.
 */
export function useRoomStream(
  roomId: number,
  since: number | undefined,
  myUserId: number | undefined,
  onEvent?: (type: string, payload: unknown) => void
) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [status, setStatus] = useState<StreamStatus>('connecting');
  const [presence, setPresence] = useState<Map<number, PresenceEntry>>(new Map());
  const handler = useRef(onEvent);
  handler.current = onEvent;

  const handle = useCallback(
    (m: SseMessage) => {
      const payload = m.data as any;
      if (m.event === 'ready') {
        setPresence(new Map((payload.presence as PresenceEntry[]).map(p => [p.userId, p])));
        return;
      }
      if (m.event === 'presence') {
        setPresence(prev => new Map(prev).set(payload.userId, payload as PresenceEntry));
        handler.current?.(m.event, payload);
        return;
      }
      if (m.event === 'room.deleted' || m.event === 'forbidden' || (m.event === 'member.removed' && payload.userId === myUserId)) {
        toast.info(m.event === 'room.deleted' ? 'This room was deleted' : 'You are no longer in this room');
        void qc.invalidateQueries({ queryKey: roomKeys.list });
        navigate('/rooms');
        return;
      }
      applyRoomEvent(qc, roomId, m.event, payload);
      handler.current?.(m.event, payload);
    },
    [qc, roomId, myUserId, navigate]
  );

  useEffect(() => {
    if (since === undefined) return; // wait until the room has loaded, so we know where to resume from
    return openEventStream({ path: `/api/v1/rooms/${roomId}/events`, since, onMessage: handle, onStatus: setStatus });
    // `since` is only the starting point; reconnects track their own position.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, since === undefined]);

  return { status, presence };
}
