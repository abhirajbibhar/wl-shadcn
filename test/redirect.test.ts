import { describe, expect, it } from 'vitest';
import { safeNext } from '../src/utils/redirect';

describe('safeNext', () => {
  it('allows same-site paths, including query strings', () => {
    expect(safeNext('/join/abc123')).toBe('/join/abc123');
    expect(safeNext('/rooms/4?tab=chat')).toBe('/rooms/4?tab=chat');
  });
  it('falls back when there is nothing to go to', () => {
    expect(safeNext(null)).toBe('/dashboard');
    expect(safeNext(undefined)).toBe('/dashboard');
    expect(safeNext('')).toBe('/dashboard');
    expect(safeNext('', '/rooms')).toBe('/rooms');
  });
  it('refuses other sites and tricks that browsers treat as other sites', () => {
    for (const bad of ['https://evil.test', 'http://evil.test/x', '//evil.test', '/\\evil.test', 'javascript:alert(1)', 'evil.test', '/\t/evil.test', '/\n/evil.test']) {
      expect(safeNext(bad)).toBe('/dashboard');
    }
  });
  it('never sends you back to the login page', () => {
    expect(safeNext('/login?next=/join/x')).toBe('/dashboard');
  });
});
