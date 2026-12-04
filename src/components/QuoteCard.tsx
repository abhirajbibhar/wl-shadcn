import { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { QUOTES, type Quote } from '../data/quotes';
import { useBooks } from '../hooks/useApi';
import { useNotes } from '../hooks/useJournal';
import { useQuotes } from '../hooks/useQuotes';
import { todayKey } from '../utils/dates';

const hash = (text: string) => [...text].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);

/**
 * A daily quote, set as a pull-quote rather than another card: the reader's own
 * highlights are mixed in with a few classics.
 */
export default function QuoteCard({ className = '' }: { className?: string }) {
  const { data: notes } = useNotes();
  const { data: books } = useBooks();
  const { data: saved } = useQuotes();
  const [offset, setOffset] = useState(0);

  const pool = useMemo<(Quote & { own?: boolean })[]>(() => {
    const titles = new Map((books ?? []).map(b => [b.id, b.metadata.title ?? b.fileName]));
    const own = (notes ?? [])
      .filter(n => n.type === 'highlight' && n.quote.length <= 400)
      .map(n => ({ text: n.quote, author: titles.get(n.bookId) ?? 'Your library', source: 'Your highlight', own: true }));
    // Quotes you saved on purpose come first; highlights the same passage already covers are skipped.
    const mine = (saved ?? []).map(q => ({ text: q.text, author: q.author || 'Unknown', source: q.source || 'Your quotes', own: true }));
    const seen = new Set(mine.map(q => q.text));
    return [...mine, ...own.filter(q => !seen.has(q.text)), ...QUOTES];
  }, [notes, books, saved]);

  const quote = pool[(hash(todayKey()) + offset) % pool.length];

  return (
    <figure className={`m-0 flex items-start gap-3 border-l-2 border-gilt py-1 pl-5 ${className}`}>
      <div className="min-w-0 flex-1">
        <blockquote className="m-0">
          <p className="m-0 max-w-[62ch] font-heading text-lg italic leading-relaxed text-foreground/90 md:text-xl" style={{ overflowWrap: 'anywhere' }}>
            “{quote.text}”
          </p>
        </blockquote>
        <figcaption className="mt-2 text-sm text-muted-foreground">
          {quote.author}
          {quote.source ? `, ${quote.source}` : ''}
        </figcaption>
      </div>
      <button
        type="button"
        aria-label="Show another quote"
        title="Show another quote"
        onClick={() => setOffset(value => value + 1)}
        className="mt-0.5 shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <RefreshCw className="size-4" />
      </button>
    </figure>
  );
}
