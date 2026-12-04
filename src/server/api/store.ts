/**
 * File-store keys for book payloads and covers. (Structured data lives in the
 * SQLite database; only the PDF files and cover images are kept as files.)
 */

/** Characters that must never appear inside an R2 path segment. */
const UNSAFE_CHARS = /[/\x00-\x1f:*?"<>|\\]/g;

/** Collapse a user-supplied filename into a safe single path segment. */
export const sanitizeFileName = (name: string): string => {
  const base = (name.split(/[\\/]/).pop() ?? name).trim();
  const cleaned = base.replace(UNSAFE_CHARS, '_').replace(/\s+/g, ' ');
  return cleaned || 'file';
};

/**
 * Payload files keep their original upload name so a raw bucket export is
 * self-describing: `files/<bookId>/<original filename>` and
 * `files/<bookId>/cover.<ext>`. The bookId folder guarantees uniqueness even
 * when two uploads share a filename.
 */
export const fileKey = (bookId: number, fileName: string) =>
  `files/${bookId}/${sanitizeFileName(fileName)}`;

/** Legacy layout (`files/<id>/original.<ext>`) kept for pre-rename records. */
export const legacyFileKey = (bookId: number, fileName: string) =>
  `files/${bookId}/original.${(fileName.split('.').pop() ?? '').toLowerCase()}`;

/** Resolve the stored payload key for a record (new records carry it inline). */
export const resolveFileKey = (record: { id: number; fileName: string; fileKey?: string }) =>
  record.fileKey ?? legacyFileKey(record.id, record.fileName);

/**
 * Annotation sidecar lives beside the book: `files/<id>/<name>.annotation.json`,
 * so copying a book's folder carries its annotations with it.
 */
export const annotationKey = (record: { id: number; fileName: string; fileKey?: string }) =>
  resolveFileKey(record).replace(/\.[^./]+$/, '') + '.annotation.json';

export const coverKey = (bookId: number, ext: string) => `files/${bookId}/cover.${ext.toLowerCase()}`;

/** All keys to delete for a book: payload plus its cover (if any). */
export const bookStorageKeys = (record: {
  id: number;
  fileName: string;
  fileKey?: string;
  coverExt?: string;
}) => {
  const keys = new Set<string>([resolveFileKey(record), legacyFileKey(record.id, record.fileName)]);
  if (record.coverExt) keys.add(coverKey(record.id, record.coverExt));
  keys.add(annotationKey(record));
  return [...keys];
};
