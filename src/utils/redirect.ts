/**
 * Where to go after signing in. `next` comes from the URL, so it is untrusted:
 * only same-site paths are allowed ("/join/abc"), never another site
 * ("https://evil.test", "//evil.test", "/\evil.test") or a script URL.
 */
export function safeNext(next: string | null | undefined, fallback = '/dashboard'): string {
  if (!next) return fallback;
  if (!next.startsWith('/')) return fallback;
  if (next.startsWith('//') || next.startsWith('/\\')) return fallback;
  if (/[\u0000-\u001f]/.test(next)) return fallback; // control characters can smuggle a different target
  if (next.startsWith('/login')) return fallback; // do not bounce back to the sign-in page
  return next;
}
