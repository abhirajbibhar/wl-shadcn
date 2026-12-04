import { describe, expect, it } from 'vitest';
import { parseSse } from '../src/lib/sse';

describe('parseSse', () => {
  it('parses complete messages with id, event and JSON data', () => {
    const { messages, rest } = parseSse('id: 7\nevent: comment.created\ndata: {"a":1}\n\nevent: ready\ndata: {"ok":true}\n\n');
    expect(messages).toEqual([
      { id: '7', event: 'comment.created', data: { a: 1 } },
      { id: undefined, event: 'ready', data: { ok: true } }
    ]);
    expect(rest).toBe('');
  });

  it('keeps an unfinished message for the next chunk', () => {
    const first = parseSse('event: ready\ndata: {"x":');
    expect(first.messages).toEqual([]);
    const second = parseSse(first.rest + '1}\n\n');
    expect(second.messages).toEqual([{ id: undefined, event: 'ready', data: { x: 1 } }]);
  });

  it('skips pings and bare retry hints, handles CRLF and multi-line data', () => {
    const { messages } = parseSse('retry: 3000\n\n: ping\n\nevent: x\r\ndata: a\r\ndata: b\r\n\r\n');
    expect(messages).toEqual([{ id: undefined, event: 'x', data: 'a\nb' }]);
  });

  it('survives a message split mid-way through every position', () => {
    const wire = 'id: 1\nevent: e\ndata: {"n":1}\n\nid: 2\nevent: e\ndata: {"n":2}\n\n';
    for (let cut = 0; cut <= wire.length; cut++) {
      const a = parseSse(wire.slice(0, cut));
      const b = parseSse(a.rest + wire.slice(cut));
      expect([...a.messages, ...b.messages].map(m => (m.data as { n: number }).n)).toEqual([1, 2]);
    }
  });
});
