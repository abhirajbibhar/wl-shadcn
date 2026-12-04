import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { applyRoomEvent, roomKeys } from '../src/hooks/useRooms';
import type { RoomAnnotation, RoomComment } from '../src/api/rooms';

const ann = (id: string, extra: Partial<RoomAnnotation> = {}): RoomAnnotation => ({ id, userId: 2, authorName: 'Ben', page: 1, kind: 'highlight', quote: 'q', color: null, payload: {}, createdAt: 'n', updatedAt: 'n', ...extra });
const com = (id: number, extra: Partial<RoomComment> = {}): RoomComment => ({ id, userId: 2, authorName: 'Ben', annotationId: null, page: null, body: `c${id}`, deleted: false, replyTo: null, replyPreview: null, createdAt: 'n', editedAt: null, ...extra });
const setup = () => {
  const qc = new QueryClient();
  qc.setQueryData(roomKeys.annotations(1), [ann('a1')]);
  qc.setQueryData(roomKeys.comments(1), [com(1, { annotationId: 'a1' }), com(2, { replyTo: 1, replyPreview: { id: 1, authorName: 'Ben', body: 'c1', deleted: false } })]);
  return qc;
};

describe('applyRoomEvent (live updates to the cache)', () => {
  it('adds and replaces annotations without duplicating', () => {
    const qc = setup();
    applyRoomEvent(qc, 1, 'annotation.created', { annotation: ann('a2') });
    applyRoomEvent(qc, 1, 'annotation.updated', { annotation: ann('a2', { quote: 'edited' }) });
    const list = qc.getQueryData<RoomAnnotation[]>(roomKeys.annotations(1))!;
    expect(list.map(a => a.id).sort()).toEqual(['a1', 'a2']);
    expect(list.find(a => a.id === 'a2')!.quote).toBe('edited');
  });

  it('removes an annotation together with its discussion, leaving other comments', () => {
    const qc = setup();
    qc.setQueryData(roomKeys.comments(1), [...qc.getQueryData<RoomComment[]>(roomKeys.comments(1))!, com(3)]);
    applyRoomEvent(qc, 1, 'annotation.deleted', { id: 'a1' });
    expect(qc.getQueryData<RoomAnnotation[]>(roomKeys.annotations(1))).toEqual([]);
    // comment 1 belonged to a1 and is gone; comment 2 was a reply in the same thread (no annotation id in this fixture) and stays
    expect(qc.getQueryData<RoomComment[]>(roomKeys.comments(1))!.map(c => c.id).sort()).toEqual([2, 3]);
  });

  it('adds comments once, and updates the quote shown in replies when the original is edited', () => {
    const qc = setup();
    applyRoomEvent(qc, 1, 'comment.created', { comment: com(4) });
    applyRoomEvent(qc, 1, 'comment.created', { comment: com(4) }); // duplicate delivery
    expect(qc.getQueryData<RoomComment[]>(roomKeys.comments(1))!.filter(c => c.id === 4)).toHaveLength(1);
    applyRoomEvent(qc, 1, 'comment.edited', { comment: com(1, { body: 'rewritten', annotationId: 'a1' }) });
    const list = qc.getQueryData<RoomComment[]>(roomKeys.comments(1))!;
    expect(list.find(c => c.id === 1)!.body).toBe('rewritten');
    expect(list.find(c => c.id === 2)!.replyPreview!.body).toBe('rewritten');
  });

  it('shows a deleted comment as deleted, in its own place and in replies quoting it', () => {
    const qc = setup();
    applyRoomEvent(qc, 1, 'comment.deleted', { id: 1 });
    const list = qc.getQueryData<RoomComment[]>(roomKeys.comments(1))!;
    expect(list.find(c => c.id === 1)).toMatchObject({ deleted: true, body: '' });
    expect(list.find(c => c.id === 2)!.replyPreview).toMatchObject({ deleted: true, body: '' });
  });

  it('refreshes the room when membership changes', () => {
    const qc = setup();
    qc.setQueryData(roomKeys.room(1), { id: 1 });
    applyRoomEvent(qc, 1, 'member.joined', { member: {} });
    expect(qc.getQueryState(roomKeys.room(1))?.isInvalidated).toBe(true);
  });
});
