import { useState } from 'react';
import { coverUrl } from '../api/types';
import type { Book } from '../api/types';
import { CoverPlaceholder } from './BookCard';

/**
 * A book cover with the hardcover hinge. `stack` draws that many page-blocks peeking out
 * behind it, to suggest a set of several books (a series).
 */
export default function HingedCover({
  book,
  label,
  stack = 0,
  className = ''
}: {
  book?: Pick<Book, 'id' | 'coverUpdatedOn' | 'coverExt'>;
  label: string;
  stack?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const cover = book ? coverUrl(book) : undefined;
  const layers = Math.min(Math.max(stack - 1, 0), 2);

  return (
    <div className={`relative ${className}`} style={{ paddingRight: layers * 7, paddingTop: layers * 5 }}>
      {/* Layer k is offset k steps up and to the right of the front cover; the farthest is drawn first. */}
      {Array.from({ length: layers }, (_, i) => layers - i).map(k => (
        <span
          key={k}
          aria-hidden="true"
          className="absolute rounded-[3px_7px_7px_3px] bg-card shadow-sm ring-1 ring-foreground/25"
          style={{ left: k * 7, right: (layers - k) * 7, top: (layers - k) * 5, bottom: k * 5 }}
        />
      ))}
      <div
        className="cover-hinge book-shadow relative overflow-hidden rounded-[3px_7px_7px_3px] bg-secondary"
        style={{ aspectRatio: '2 / 3' }}
      >
        {cover && !failed ? (
          <img
            src={cover}
            alt={label}
            loading="lazy"
            className="block h-full w-full object-cover"
            onError={() => setFailed(true)}
          />
        ) : (
          <CoverPlaceholder label={label} />
        )}
      </div>
    </div>
  );
}
