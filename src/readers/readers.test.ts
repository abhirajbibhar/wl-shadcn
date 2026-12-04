import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clampPage, pagePercentage } from './readerUtils';
import { DEFAULT_READER_SETTINGS, loadReaderSettings } from './settings';

describe('pagePercentage', () => {
  it('computes a one-decimal percentage', () => {
    expect(pagePercentage(1, 3)).toBe(33.3);
    expect(pagePercentage(2, 4)).toBe(50);
    expect(pagePercentage(3, 3)).toBe(100);
  });

  it('guards against empty or bogus inputs', () => {
    expect(pagePercentage(5, 0)).toBe(0);
    expect(pagePercentage(0, 10)).toBe(0);
    expect(pagePercentage(-4, 10)).toBe(0);
    expect(pagePercentage(50, 10)).toBe(100); // clamped
  });
});

describe('clampPage', () => {
  it('clamps into 1..total', () => {
    expect(clampPage(0, 10)).toBe(1);
    expect(clampPage(99, 10)).toBe(10);
    expect(clampPage(4.6, 10)).toBe(5);
    expect(clampPage(5, 0)).toBe(1);
  });
});

describe('loadReaderSettings', () => {
  const store = new Map<string, string>();
  let original: Storage | undefined;

  beforeEach(() => {
    store.clear();
    original = (globalThis as { localStorage?: Storage }).localStorage;
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: key => void store.delete(key),
      clear: () => store.clear(),
      key: index => [...store.keys()][index] ?? null,
      get length() {
        return store.size;
      }
    } as Storage;
  });

  afterEach(() => {
    (globalThis as { localStorage?: Storage }).localStorage = original;
  });

  it('returns defaults when nothing is stored', () => {
    expect(loadReaderSettings()).toEqual(DEFAULT_READER_SETTINGS);
  });

  it('merges stored preferences over defaults', () => {
    store.set('web-libris.reader.settings.v1', JSON.stringify({ pdf: { zoom: 1.5 }, nonsense: true }));
    const settings = loadReaderSettings();
    expect(settings.pdf.zoom).toBe(1.5);
    expect(settings.pdf.fit).toBe(DEFAULT_READER_SETTINGS.pdf.fit);
  });

  it('falls back to defaults on corrupt JSON', () => {
    store.set('web-libris.reader.settings.v1', '{not json');
    expect(loadReaderSettings()).toEqual(DEFAULT_READER_SETTINGS);
  });
});
