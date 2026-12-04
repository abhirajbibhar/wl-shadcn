import type { AnnotationPlugin, DocumentManagerPlugin, PluginRegistry, ScrollPlugin } from '@embedpdf/react-pdf-viewer';
import { roomsApi, type RoomAnnotation } from '../api/rooms';
import {
  decode,
  encode,
  isMarkup,
  isUserAnnotation,
  textInRects,
  textKey,
  type AnnotationLike,
  type TextRun,
  type TransferItem
} from './annotationSync';
import { SyncLedger } from './roomSyncCore';

/** What the room page can do with the viewer once it is ready. */
export interface RoomViewerHandle {
  scrollToPage(page: number): void;
  /** Feed a live event from the room stream. Safe to call before the viewer has loaded. */
  applyRemote(type: string, payload: unknown): void;
  detach(): void;
}

export type RoomSyncStatus = 'loading' | 'live' | 'error';

const PUBLISH_DELAY_MS = 900;
const SETTLE_MS = 1200;
const MAX_QUOTE = 5000;

/** PdfAnnotationSubtype numbers -> the names the room uses for them. */
const KIND_NAMES: Record<number, string> = {
  1: 'text', 3: 'freeText', 4: 'line', 5: 'square', 6: 'circle', 7: 'polygon', 8: 'polyline',
  9: 'highlight', 10: 'underline', 11: 'squiggly', 12: 'strikeout', 13: 'stamp', 15: 'ink'
};

const NOOP: RoomViewerHandle = { scrollToPage: () => undefined, applyRemote: () => undefined, detach: () => undefined };

/**
 * Shares the reader's annotations with everyone in a room.
 *
 *  - Opening: every shared annotation is loaded into the viewer.
 *  - Marking up: each annotation the reader makes is published as its own record
 *    (debounced), so several people can work at once without overwriting each other.
 *  - Live: changes from other readers are applied to the viewer as they arrive.
 *
 * Who-wrote-what and echo suppression live in {@link SyncLedger}, which is tested
 * on its own; this file is only the glue to the viewer and the network.
 */
export function attachRoomSync(
  registry: PluginRegistry,
  opts: { roomId: number; userId: number; onStatus: (status: RoomSyncStatus) => void }
): RoomViewerHandle {
  const annotation = registry.getPlugin<AnnotationPlugin>('annotation')?.provides();
  const docs = registry.getPlugin<DocumentManagerPlugin>('document-manager')?.provides();
  const scroll = registry.getPlugin<ScrollPlugin>('scroll')?.provides();
  if (!annotation || !docs) return NOOP;

  const { roomId, userId, onStatus } = opts;
  const ledger = new SyncLedger(userId);
  const timers = new Map<string, number>();
  const pageIndexOf = new Map<string, number>(); // annotation id -> viewer page index
  const textCache = new Map<string, string>();
  const queued: { type: string; payload: unknown }[] = [];
  let native = new Set<string>(); // annotations that belong to the PDF itself
  let phase: 'waiting' | 'loading' | 'live' = 'waiting';
  let disposed = false;

  const exportItems = async (): Promise<TransferItem[]> => {
    const all = (await annotation.exportAnnotations().toPromise()) as unknown as TransferItem[];
    return all.filter(i => isUserAnnotation(i) && !native.has(i.annotation.id));
  };

  /** The words under a highlight, so the side panel can quote them. */
  const quoteOf = async (item: TransferItem): Promise<string> => {
    const a = item.annotation;
    if (!isMarkup(a.type)) return (a.contents ?? '').trim();
    const key = textKey(a);
    const cached = textCache.get(key);
    if (cached !== undefined) return cached;
    const doc = docs.getActiveDocument();
    const page = doc?.pages[a.pageIndex];
    if (!doc || !page) return '';
    try {
      const runs = (await registry.getEngine().getPageTextRects(doc, page).toPromise()) as unknown as TextRun[];
      const text = textInRects(a.segmentRects?.length ? a.segmentRects : [a.rect], runs);
      textCache.set(key, text);
      return text;
    } catch {
      return '';
    }
  };

  const publish = async (id: string) => {
    if (disposed) return;
    const item = (await exportItems()).find(i => i.annotation.id === id);
    if (!item) return;
    const a: AnnotationLike = item.annotation;
    try {
      await roomsApi.putAnnotation(roomId, id, {
        page: a.pageIndex + 1,
        kind: KIND_NAMES[a.type] ?? `type-${a.type}`,
        // The side panel only needs a readable excerpt; the server rejects very long ones.
        quote: (await quoteOf(item)).slice(0, MAX_QUOTE),
        color: a.strokeColor ?? a.color ?? a.fontColor ?? null,
        payload: encode(item)
      });
    } catch {
      onStatus('error');
    }
  };

  const unpublish = (id: string) => {
    void roomsApi.deleteAnnotation(roomId, id).catch(() => onStatus('error'));
  };

  const removeFromViewer = async (id: string) => {
    const pageIndex = pageIndexOf.get(id) ?? (await exportItems()).find(i => i.annotation.id === id)?.annotation.pageIndex;
    if (pageIndex === undefined) return;
    pageIndexOf.delete(id);
    annotation.deleteAnnotation(pageIndex, id);
  };

  const addToViewer = async (a: RoomAnnotation) => {
    const item = decode<TransferItem>(a.payload);
    if (!item?.annotation) return;
    if (pageIndexOf.has(a.id)) await removeFromViewer(a.id); // an edit: replace what is there
    ledger.markApplying(a.id, Date.now()); // the viewer will echo a "create"; do not send it back
    pageIndexOf.set(a.id, item.annotation.pageIndex);
    annotation.importAnnotations([item] as never);
  };

  const applyNow = async (type: string, payload: unknown) => {
    const now = Date.now();
    if (type === 'annotation.created' || type === 'annotation.updated') {
      const a = (payload as { annotation: RoomAnnotation }).annotation;
      if (ledger.remoteUpsert(a.id, a.userId, now) === 'apply') await addToViewer(a);
    } else if (type === 'annotation.deleted') {
      const { id, byUserId } = payload as { id: string; byUserId: number };
      if (ledger.remoteDelete(id, byUserId, now) === 'apply') await removeFromViewer(id);
    }
  };

  const start = async () => {
    if (phase !== 'waiting' || disposed) return;
    phase = 'loading';
    onStatus('loading');
    native = new Set(annotation.getAnnotations().map(t => t.object.id));
    try {
      const shared = await roomsApi.annotations(roomId);
      ledger.load(shared);
      for (const a of shared) {
        const item = decode<TransferItem>(a.payload);
        if (!item?.annotation || native.has(item.annotation.id)) continue;
        ledger.markApplying(a.id, Date.now());
        pageIndexOf.set(a.id, item.annotation.pageIndex);
      }
      const items = shared.map(a => decode<TransferItem>(a.payload)).filter(i => i?.annotation && !native.has(i.annotation.id));
      if (items.length > 0) annotation.importAnnotations(items as never);
    } catch {
      phase = 'waiting'; // do not publish anything if we could not read what is already shared
      onStatus('error');
      return;
    }
    window.setTimeout(async () => {
      if (disposed) return;
      phase = 'live';
      onStatus('live');
      for (const e of queued.splice(0)) await applyNow(e.type, e.payload);
    }, SETTLE_MS);
  };

  const schedule = (id: string) => {
    window.clearTimeout(timers.get(id));
    timers.set(id, window.setTimeout(() => { timers.delete(id); void publish(id); }, PUBLISH_DELAY_MS));
  };

  const off = annotation.onAnnotationEvent(event => {
    if (event.type === 'loaded') {
      window.clearTimeout(fallback);
      void start();
      return;
    }
    if (phase === 'waiting') return;
    const a = event.annotation;
    if (native.has(a.id)) return;
    if ('committed' in event && event.committed === false) return; // mid-drag, not a finished edit
    const type = event.type as 'create' | 'update' | 'delete';
    if (type !== 'create' && type !== 'update' && type !== 'delete') return;
    if (phase === 'loading') return; // the viewer echoing our own import
    if (ledger.local(type, a.id, Date.now()) === 'ignore') return;
    if (type === 'delete') {
      window.clearTimeout(timers.get(a.id));
      timers.delete(a.id);
      pageIndexOf.delete(a.id);
      unpublish(a.id);
    } else {
      pageIndexOf.set(a.id, a.pageIndex);
      schedule(a.id);
    }
  });
  const fallback = window.setTimeout(() => void start(), docs.getActiveDocument() ? SETTLE_MS : 6000);

  const flush = () => {
    for (const [id, t] of timers) {
      window.clearTimeout(t);
      timers.delete(id);
      void publish(id);
    }
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flush();
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', flush);

  return {
    scrollToPage: page => scroll?.scrollToPage({ pageNumber: page, behavior: 'smooth' }),
    applyRemote: (type, payload) => {
      if (phase === 'live') void applyNow(type, payload);
      else queued.push({ type, payload }); // not ready yet: apply once the viewer has loaded
    },
    detach: () => {
      flush();
      disposed = true;
      window.clearTimeout(fallback);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      off();
    }
  };
}
