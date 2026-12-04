/**
 * The decision logic of shared-annotation sync, with no viewer or network in it.
 *
 * Two things can happen: the reader changes an annotation in the viewer (a
 * "local" change), or the server tells us someone else did (a "remote" change).
 * The ledger answers, for each, whether to act. It guards against two mistakes:
 *
 *  - echo loops: applying a remote change to the viewer makes the viewer emit a
 *    change event of its own, which must not be sent back to the server;
 *  - overwriting others: a reader may only publish annotations they authored.
 */

/** How long after applying a remote change its viewer echo is ignored. */
export const ECHO_WINDOW_MS = 2500;

export type LocalChange = 'create' | 'update' | 'delete';

export class SyncLedger {
  /** annotation id -> the user who authored it, as far as we know. */
  private readonly authors = new Map<string, number>();
  /** annotation id -> time until which viewer events for it are echoes of our own work. */
  private readonly applying = new Map<string, number>();

  constructor(private readonly me: number) {}

  /** Record who wrote each annotation the server already has. */
  load(list: { id: string; userId: number }[]): void {
    for (const a of list) this.authors.set(a.id, a.userId);
  }

  authorOf(id: string): number | undefined {
    return this.authors.get(id);
  }

  isMine(id: string): boolean {
    return this.authors.get(id) === this.me;
  }

  /** Expect (and swallow) the viewer's events for `id` caused by us touching it. */
  markApplying(id: string, now: number): void {
    this.applying.set(id, now + ECHO_WINDOW_MS);
  }

  private isEcho(id: string, now: number): boolean {
    const until = this.applying.get(id);
    if (until === undefined) return false;
    if (until < now) {
      this.applying.delete(id);
      return false;
    }
    return true;
  }

  /** The reader changed an annotation in the viewer. Should we publish it? */
  local(change: LocalChange, id: string, now: number): 'send' | 'ignore' {
    if (this.isEcho(id, now)) return 'ignore';
    const author = this.authors.get(id);
    if (author !== undefined && author !== this.me) return 'ignore'; // someone else's: never overwrite it
    if (change === 'delete') {
      this.authors.delete(id);
      return 'send';
    }
    this.authors.set(id, this.me); // new, or already ours
    return 'send';
  }

  /** The server says `userId` created or changed an annotation. */
  remoteUpsert(id: string, userId: number, now: number): 'apply' | 'skip' {
    if (userId === this.me) return 'skip'; // our own change coming back
    this.authors.set(id, userId);
    this.markApplying(id, now);
    return 'apply';
  }

  /**
   * The server says `byUserId` deleted an annotation. If that was us, the viewer
   * already removed it. If it was someone else (their own, or the room owner
   * removing ours), the viewer must remove it too.
   */
  remoteDelete(id: string, byUserId: number, now: number): 'apply' | 'skip' {
    this.authors.delete(id);
    if (byUserId === this.me) return 'skip';
    this.markApplying(id, now);
    return 'apply';
  }
}

/** A short, readable label for the kind of mark, for lists and notifications. */
export function describeKind(kind: string): string {
  switch (kind) {
    case 'highlight': return 'highlight';
    case 'underline': return 'underline';
    case 'squiggly': return 'squiggle';
    case 'strikeout': return 'strike-through';
    case 'ink': return 'drawing';
    case 'freeText': case 'freetext': return 'note';
    case 'text': return 'sticky note';
    default: return 'mark';
  }
}
