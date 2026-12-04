import { useMemo } from 'react';
import { Link } from '~/router/compat';
import { Button } from './ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import PaperArea from './PaperArea';
import { Badge } from './ui/badge';
import type { BookNote, NotebookEntry } from '../api/journal';
import { useBooks } from '../hooks/useApi';
import { useActivity, useNotes } from '../hooks/useJournal';
import { dateKey, formatDuration } from '../utils/dates';
import SectionCard from './SectionCard';
import { X } from 'lucide-react';

export default function DayBookNotes({
  date,
  entry,
  onChange
}: {
  date: string;
  entry: NotebookEntry;
  onChange: (bookNotes: BookNote[]) => void;
}) {
  const { data: books } = useBooks();
  const { data: activity } = useActivity();
  const { data: notes } = useNotes();

  const read = activity?.[date]?.books ?? {};

  const rows = useMemo(() => {
    const ids = Object.keys(read).map(Number);
    for (const note of entry.bookNotes) if (!ids.includes(note.bookId)) ids.push(note.bookId);
    return ids;
  }, [read, entry.bookNotes]);

  const dayNotes = useMemo(() => {
    const byBook = new Map<number, typeof notes>();
    for (const note of notes ?? []) {
      if (dateKey(new Date(note.createdAt)) !== date) continue;
      byBook.set(note.bookId, [...(byBook.get(note.bookId) ?? []), note]);
    }
    return byBook;
  }, [notes, date]);

  const addable = useMemo(
    () =>
      (books ?? [])
        .filter(b => !rows.includes(b.id))
        .map(b => ({ label: b.metadata.title ?? b.fileName, value: String(b.id) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [books, rows]
  );

  const titleOf = (bookId: number) => {
    const book = books?.find(b => b.id === bookId);
    return book ? (book.metadata.title ?? book.fileName) : (entry.bookNotes.find(n => n.bookId === bookId)?.title ?? 'Removed book');
  };

  const setText = (bookId: number, text: string) => {
    const exists = entry.bookNotes.some(n => n.bookId === bookId);
    onChange(
      exists
        ? entry.bookNotes.map(n => (n.bookId === bookId ? { ...n, text } : n))
        : [...entry.bookNotes, { bookId, title: titleOf(bookId), text }]
    );
  };

  return (
    <SectionCard title="Book notes" icon="pi-book">
      {rows.length === 0 ? (
        <p className="mb-3 mt-0 text-sm text-muted-foreground">
          Books you read this day appear here so you can jot something down about each. You can also add one by hand.
        </p>
      ) : (
        <div className="mb-4 flex flex-col gap-6">
          {rows.map(bookId => {
            const info = read[String(bookId)];
            const delta = info ? Math.round(info.endPct - info.startPct) : 0;
            const text = entry.bookNotes.find(n => n.bookId === bookId)?.text ?? '';
            const captured = dayNotes.get(bookId) ?? [];
            const exists = books?.some(b => b.id === bookId);
            return (
              <div key={bookId} className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-col">
                    {exists ? (
                      <Link to={`/book/${bookId}`} className="truncate font-heading font-semibold text-foreground no-underline hover:underline">
                        {titleOf(bookId)}
                      </Link>
                    ) : (
                      <span className="font-medium text-muted-foreground">{titleOf(bookId)}</span>
                    )}
                    {info && (
                      <span className="tabular text-xs text-muted-foreground">
                        {Math.round(info.startPct)}% → {Math.round(info.endPct)}%{info.seconds >= 60 ? ` · ${formatDuration(info.seconds)}` : ''}
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {delta !== 0 && <Badge variant={delta > 0 ? 'default' : 'secondary'}>{`${delta > 0 ? '+' : ''}${delta}%`}</Badge>}
                    {!info && !text.trim() && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={`Remove ${titleOf(bookId)}`}
                        onClick={() => onChange(entry.bookNotes.filter(n => n.bookId !== bookId))}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {captured.length > 0 && (
                  <ul className="m-0 flex flex-col gap-1 border-l-[3px] border-gilt/70 pl-3 text-sm text-muted-foreground" style={{ listStyle: 'none' }}>
                    {captured.slice(0, 4).map(note => (
                      <li key={note.id} className="break-words font-heading italic">
                        {note.quote ? `“${note.quote}”` : note.text}
                      </li>
                    ))}
                    {captured.length > 4 && <li>+{captured.length - 4} more from this day</li>}
                  </ul>
                )}

                <PaperArea
                  value={text}
                  onChange={event => setText(bookId, event.target.value)}
                  rows={2}
                  maxLength={20000}
                  placeholder="What stood out in this book today?"
                  aria-label={`Notes on ${titleOf(bookId)}`}
                  className="min-h-12"
                />
              </div>
            );
          })}
        </div>
      )}

      <Select
        value=""
        onValueChange={v => {
          const bookId = Number(v);
          onChange([...entry.bookNotes, { bookId, title: titleOf(bookId), text: '' }]);
        }}
      >
        <SelectTrigger className="w-full" aria-label="Add a book to this day">
          <SelectValue placeholder="Add a book…" />
        </SelectTrigger>
        <SelectContent>
          {addable.map(o => (
            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
          ))}
          {addable.length === 0 && <SelectItem value="" disabled>No more books</SelectItem>}
        </SelectContent>
      </Select>
    </SectionCard>
  );
}