import { Link } from '~/router/compat';
import { Button } from './ui/button';
import type { Note } from '../api/journal';
import { useDeleteNote } from '../hooks/useJournal';
import { tip } from '../utils/tooltip';
import { NOTE_COLOR_VAR } from './NoteDialog';
import { Copy, MessageSquare, Pencil, Trash2 } from 'lucide-react';

export default function NoteCard({
  note,
  bookTitle,
  showBook = true,
  onEdit,
  onDelete,
  onQuote
}: {
  note: Note;
  bookTitle?: string;
  showBook?: boolean;
  onEdit: (note: Note) => void;
  onDelete: (note: Note) => void;
  onQuote?: (note: Note) => void;
}) {
  const meta = [
    note.source ? 'From PDF' : null,
    note.chapter,
    note.location && note.source ? `p. ${note.location}` : null,
    note.percentage !== undefined ? `${Math.round(note.percentage)}%` : null,
    new Date(note.createdAt).toLocaleDateString()
  ].filter(Boolean);

  return (
    <article className="flex h-full flex-col gap-3 rounded-xl bg-card p-5 ring-1 ring-foreground/10">
      {note.quote && (
        <blockquote
          className="m-0 break-words border-l-[3px] pl-4 font-heading italic leading-relaxed"
          style={{ borderColor: NOTE_COLOR_VAR[note.color] }}
        >
          “{note.quote}”
        </blockquote>
      )}
      {note.text && (
        <p className={`m-0 whitespace-pre-wrap break-words text-sm leading-relaxed ${note.quote ? 'pl-4 text-muted-foreground' : ''}`}>
          {note.text}
        </p>
      )}
      <div className="mt-auto flex items-end justify-between gap-2 pt-2">
        <div className={`flex min-w-0 flex-col gap-0.5 text-xs text-muted-foreground ${note.quote ? 'pl-4' : ''}`}>
          {showBook && bookTitle && (
            <Link to={`/book/${note.bookId}`} className="truncate font-medium text-primary no-underline hover:underline">
              {bookTitle}
            </Link>
          )}
          <span className="truncate">{meta.join(', ')}</span>
        </div>
        <div className="flex shrink-0 gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Copy"
            title={tip('Copy').title}
            onClick={() => void navigator.clipboard?.writeText([note.quote, note.text].filter(Boolean).join('\n\n'))}
          >
            <Copy className="size-4" />
          </Button>
          {onQuote && note.quote && (
            <Button variant="ghost" size="icon-sm" aria-label="Save as quote" title={tip('Save as quote').title} onClick={() => onQuote(note)}>
              <MessageSquare className="size-4" />
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" aria-label="Edit" title="Edit" onClick={() => onEdit(note)}>
            <Pencil className="size-4" />
          </Button>
          <Button variant="ghost" size="icon-sm" className="text-destructive" aria-label="Delete" title="Delete" onClick={() => onDelete(note)}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>
    </article>
  );
}

export function useConfirmDeleteNote() {
  const remove = useDeleteNote();
  return (note: Note) => {
    if (window.confirm('Delete this note? This cannot be undone.')) {
      remove.mutate(note.id);
    }
  };
}