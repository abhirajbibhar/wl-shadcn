/**
 * A server-sent-events client built on fetch(), because the browser's EventSource
 * cannot send an Authorization header (and putting a token in the URL would leak
 * it into logs). It reconnects on its own and resumes from the last event seen.
 */
import { api, tokenStore } from '../api/client';

export interface SseMessage {
  id?: string;
  event: string;
  data: unknown;
}

/**
 * Split a chunk of stream text into complete messages. Anything after the last
 * blank line is an unfinished message and is returned as `rest` to be prepended
 * to the next chunk. Comment lines (": ping") are skipped.
 */
export function parseSse(buffer: string): { messages: SseMessage[]; rest: string } {
  const messages: SseMessage[] = [];
  const text = buffer.replace(/\r\n/g, '\n');
  let start = 0;
  let end: number;
  while ((end = text.indexOf('\n\n', start)) !== -1) {
    const block = text.slice(start, end);
    start = end + 2;
    let id: string | undefined;
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? '' : line.slice(line[colon + 1] === ' ' ? colon + 2 : colon + 1);
      if (field === 'id') id = value;
      else if (field === 'event') event = value;
      else if (field === 'data') data.push(value);
    }
    if (data.length === 0) continue; // e.g. a lone "retry: 3000"
    let parsed: unknown = data.join('\n');
    try {
      parsed = JSON.parse(parsed as string);
    } catch {
      /* leave as text */
    }
    messages.push({ id, event, data: parsed });
  }
  return { messages, rest: text.slice(start) };
}

export type StreamStatus = 'connecting' | 'live' | 'reconnecting';

export interface StreamOptions {
  /** Path of the stream, e.g. /api/v1/rooms/3/events */
  path: string;
  /** Where to resume from on the first connection. */
  since: number;
  onMessage: (message: SseMessage) => void;
  onStatus?: (status: StreamStatus) => void;
}

const RETRY_MIN = 1000;
const RETRY_MAX = 15000;

/** Open a stream. Returns a function that closes it for good. */
export function openEventStream({ path, since, onMessage, onStatus }: StreamOptions): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  let lastId = since;
  let delay = RETRY_MIN;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const connect = async () => {
    if (stopped) return;
    controller = new AbortController();
    onStatus?.(lastId === since && delay === RETRY_MIN ? 'connecting' : 'reconnecting');
    try {
      const res = await fetch(`${path}?since=${lastId}`, {
        headers: { Authorization: `Bearer ${tokenStore.access ?? ''}`, Accept: 'text/event-stream' },
        signal: controller.signal
      });
      if (res.status === 401) {
        await api.get('/api/v1/auth/me'); // the client refreshes an expired token as a side effect
        throw new Error('retry after refresh');
      }
      if (res.status === 404 || res.status === 403) {
        stopped = true; // no longer allowed (removed, or room deleted): do not hammer the server
        onMessage({ event: 'forbidden', data: {} });
        return;
      }
      if (!res.ok || !res.body) throw new Error(`stream failed (${res.status})`);

      onStatus?.('live');
      delay = RETRY_MIN;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let rest = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const parsed = parseSse(rest + decoder.decode(value, { stream: true }));
        rest = parsed.rest;
        for (const message of parsed.messages) {
          if (message.id !== undefined) {
            const n = Number(message.id);
            if (n <= lastId) continue; // already seen (replay overlaps the live feed)
            lastId = n;
          }
          onMessage(message);
        }
      }
    } catch (error) {
      if (stopped || (error as Error).name === 'AbortError') return;
    }
    if (stopped) return;
    onStatus?.('reconnecting');
    timer = setTimeout(connect, delay);
    delay = Math.min(delay * 2, RETRY_MAX);
  };

  void connect();
  return () => {
    stopped = true;
    clearTimeout(timer);
    controller?.abort();
  };
}
