/** Pure helpers shared by the readers (kept free of DOM for testing). */

/** Reading progress as a 0-100 number with one decimal, never out of range. */
export function pagePercentage(page: number, total: number): number {
  if (total <= 0 || page <= 0) return 0;
  const raw = (page / total) * 100;
  return Math.min(100, Math.max(0, Math.round(raw * 10) / 10));
}

export function clampPage(page: number, total: number): number {
  if (!Number.isFinite(page)) return 1;
  return Math.min(Math.max(1, Math.round(page)), Math.max(1, total));
}
