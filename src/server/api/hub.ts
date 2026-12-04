/**
 * Live delivery for reading rooms: who is online (and on which page) and a
 * fan-out of events to open streams.
 *
 * It lives in memory on purpose. SQLite already ties the app to one server
 * process, and presence is only meaningful for connections that exist right
 * now. Durable things (annotations, comments) are stored in the database and
 * replayed after a reconnect; presence never is.
 */

export interface HubEvent {
  /** Set for durable events: the id clients resume from. */
  id?: number;
  type: string;
  payload: unknown;
}

export interface Subscriber {
  userId: number;
  send(event: HubEvent): void;
  /** Ends this stream (e.g. the person was removed from the room). */
  close(): void;
}

export interface PresenceEntry {
  userId: number;
  online: boolean;
  page: number | null;
  percentage: number | null;
}

class RoomHub {
  private readonly subs = new Map<number, Set<Subscriber>>();
  private readonly pages = new Map<number, Map<number, { page: number | null; percentage: number | null }>>();

  private connections(roomId: number, userId: number): number {
    let n = 0;
    for (const s of this.subs.get(roomId) ?? []) if (s.userId === userId) n++;
    return n;
  }

  /** Register a stream. Returns the function that unregisters it. */
  subscribe(roomId: number, sub: Subscriber): () => void {
    const set = this.subs.get(roomId) ?? new Set();
    const wasOnline = this.connections(roomId, sub.userId) > 0;
    set.add(sub);
    this.subs.set(roomId, set);
    if (!wasOnline) this.publish(roomId, { type: 'presence', payload: this.entry(roomId, sub.userId) }, sub);

    return () => {
      const current = this.subs.get(roomId);
      if (!current?.delete(sub)) return;
      if (current.size === 0) this.subs.delete(roomId);
      // Only announce "left" when their last tab/stream is gone.
      if (this.connections(roomId, sub.userId) === 0) {
        this.pages.get(roomId)?.delete(sub.userId);
        this.publish(roomId, { type: 'presence', payload: { userId: sub.userId, online: false, page: null, percentage: null } });
      }
    };
  }

  /** Send to everyone connected to the room (optionally skipping one stream). */
  publish(roomId: number, event: HubEvent, except?: Subscriber): void {
    for (const s of [...(this.subs.get(roomId) ?? [])]) {
      if (s === except) continue;
      try {
        s.send(event);
      } catch {
        /* a dead stream is cleaned up by its own abort handler */
      }
    }
  }

  setPage(roomId: number, userId: number, page: number | null, percentage: number | null): PresenceEntry {
    const map = this.pages.get(roomId) ?? new Map();
    map.set(userId, { page, percentage });
    this.pages.set(roomId, map);
    return this.entry(roomId, userId);
  }

  entry(roomId: number, userId: number): PresenceEntry {
    const p = this.pages.get(roomId)?.get(userId);
    return { userId, online: this.connections(roomId, userId) > 0, page: p?.page ?? null, percentage: p?.percentage ?? null };
  }

  snapshot(roomId: number): PresenceEntry[] {
    const ids = new Set([...(this.subs.get(roomId) ?? [])].map(s => s.userId));
    return [...ids].map(id => this.entry(roomId, id));
  }

  /** Disconnect every stream a user has in a room (they were removed or left). */
  kick(roomId: number, userId: number): void {
    for (const s of [...(this.subs.get(roomId) ?? [])]) if (s.userId === userId) s.close();
  }

  kickAll(roomId: number): void {
    for (const s of [...(this.subs.get(roomId) ?? [])]) s.close();
  }
}

// One hub per process, even if the module is evaluated twice (dev hot reload).
const KEY = Symbol.for('web-libris.room-hub');
const g = globalThis as unknown as Record<symbol, RoomHub | undefined>;
export const hub: RoomHub = (g[KEY] ??= new RoomHub());

/* A small fixed-window limiter for the public invite endpoints. */
const windows = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const w = windows.get(key);
  if (!w || w.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    if (windows.size > 5000) for (const [k, v] of windows) if (v.resetAt <= now) windows.delete(k);
    return true;
  }
  w.count++;
  return w.count <= max;
}
