import { describe, expect, it } from 'vitest';
import { ECHO_WINDOW_MS, SyncLedger, describeKind } from '../src/readers/roomSyncCore';

const ME = 1;
const OTHER = 2;
const T = 1_000_000;

describe('SyncLedger: my own changes', () => {
  it('publishes new, edited and deleted annotations that I authored', () => {
    const l = new SyncLedger(ME);
    expect(l.local('create', 'a', T)).toBe('send');
    expect(l.isMine('a')).toBe(true);
    expect(l.local('update', 'a', T + 10)).toBe('send');
    expect(l.local('delete', 'a', T + 20)).toBe('send');
    expect(l.authorOf('a')).toBeUndefined();
  });

  it('never publishes changes to somebody else\u2019s annotation', () => {
    const l = new SyncLedger(ME);
    l.load([{ id: 'theirs', userId: OTHER }]);
    expect(l.local('update', 'theirs', T)).toBe('ignore');
    expect(l.local('delete', 'theirs', T)).toBe('ignore');
    expect(l.authorOf('theirs')).toBe(OTHER); // unchanged
  });

  it('treats annotations loaded as mine as mine (e.g. after a reload)', () => {
    const l = new SyncLedger(ME);
    l.load([{ id: 'mine', userId: ME }]);
    expect(l.local('update', 'mine', T)).toBe('send');
  });
});

describe('SyncLedger: remote changes and echo suppression', () => {
  it('applies someone else\u2019s change, and swallows the viewer event it causes', () => {
    const l = new SyncLedger(ME);
    expect(l.remoteUpsert('x', OTHER, T)).toBe('apply');
    // Applying to the viewer makes it emit "create": that must not go back to the server.
    expect(l.local('create', 'x', T + 5)).toBe('ignore');
    // And it must not take ownership of their annotation either.
    expect(l.authorOf('x')).toBe(OTHER);
  });

  it('stops swallowing after the echo window, but still never overwrites their work', () => {
    const l = new SyncLedger(ME);
    l.remoteUpsert('x', OTHER, T);
    expect(l.local('update', 'x', T + ECHO_WINDOW_MS + 1)).toBe('ignore'); // not an echo, but not mine
  });

  it('skips the server echo of my own change', () => {
    const l = new SyncLedger(ME);
    l.local('create', 'a', T);
    expect(l.remoteUpsert('a', ME, T + 50)).toBe('skip');
  });

  it('applies someone else\u2019s deletion, swallowing the viewer echo', () => {
    const l = new SyncLedger(ME);
    l.load([{ id: 'x', userId: OTHER }]);
    expect(l.remoteDelete('x', OTHER, T)).toBe('apply');
    expect(l.local('delete', 'x', T + 1)).toBe('ignore'); // the viewer's echo is not re-sent
    expect(l.authorOf('x')).toBeUndefined();
  });

  it('skips the echo of a deletion I made myself (the viewer already removed it)', () => {
    const l = new SyncLedger(ME);
    l.local('create', 'a', T);
    l.local('delete', 'a', T + 100);
    expect(l.remoteDelete('a', ME, T + 200)).toBe('skip');
  });

  it('removes MY annotation from my viewer when the owner deletes it, and does not resurrect it', () => {
    const l = new SyncLedger(ME);
    l.load([{ id: 'mine', userId: ME }]);
    expect(l.remoteDelete('mine', OTHER, T)).toBe('apply'); // moderation reaches my screen
    expect(l.local('update', 'mine', T + 10)).toBe('ignore'); // the viewer's echo is not re-published
  });

  it('an annotation edited again after the window is treated as a fresh remote change', () => {
    const l = new SyncLedger(ME);
    l.remoteUpsert('x', OTHER, T);
    expect(l.remoteUpsert('x', OTHER, T + ECHO_WINDOW_MS + 100)).toBe('apply');
  });
});

describe('describeKind', () => {
  it('names the marks readers make', () => {
    expect(describeKind('highlight')).toBe('highlight');
    expect(describeKind('ink')).toBe('drawing');
    expect(describeKind('freeText')).toBe('note');
    expect(describeKind('whatever')).toBe('mark');
  });
});
