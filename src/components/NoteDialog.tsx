import { useEffect, useMemo, useState } from 'react';
import SegmentedControl from './SegmentedControl';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Textarea } from './ui/textarea';
import { Label } from './ui/label';
import { NOTE_COLORS, type Note, type NoteColor, type NoteInput, type NoteType } from '../api/journal';
import { useBooks } from '../hooks/useApi';
import { useCreateNote, useUpdateNote } from '../hooks/useJournal';
import FormField from './FormField';

export const NOTE_COLOR_VAR: Record<NoteColor, string> = {
  yellow: '#facc15',
  green: '#4ade80',
  blue: '#60a5fa',
  pink: '#f472b6',
  purple: '#c084fc'
};

const TYPE_OPTIONS = [
  { label: 'Highlight', value: 'highlight' },
  { label: 'Note', value: 'note' }
];

export interface NoteDraft {
  bookId?: number;
  quote?: string;
  location?: string;
  chapter?: string;
  percentage?: number;
}

export default function NoteDialog({
  visible,
  onHide,
  note,
  draft,
  lockBook = false,
  onSaved
}: {
  visible: boolean;
  onHide: () => void;
  note?: Note;
  draft?: NoteDraft;
  lockBook?: boolean;
  onSaved?: () => void;
}) {
  const { data: books } = useBooks();
  const create = useCreateNote();
  const update = useUpdateNote();
  const [bookId, setBookId] = useState<number | null>(null);
  const [type, setType] = useState<NoteType>('note');
  const [quote, setQuote] = useState('');
  const [text, setText] = useState('');
  const [color, setColor] = useState<NoteColor>('yellow');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setBookId(note?.bookId ?? draft?.bookId ?? null);
    setQuote(note?.quote ?? draft?.quote ?? '');
    setText(note?.text ?? '');
    setColor(note?.color ?? 'yellow');
    setType(note?.type ?? (draft?.quote ? 'highlight' : 'note'));
  }, [visible, note, draft]);

  const bookOptions = useMemo(
    () => (books ?? []).map(book => ({ label: book.metadata.title ?? book.fileName, value: String(book.id) })),
    [books]
  );

  const saving = create.isPending || update.isPending;
  const canSave = bookId !== null && (type === 'highlight' ? quote.trim().length > 0 : quote.trim() || text.trim());

  const save = async () => {
    setError(null);
    try {
      if (note) {
        await update.mutateAsync({ id: note.id, quote, text, color });
      } else {
        const input: NoteInput = {
          bookId: bookId!,
          type,
          quote,
          text,
          color,
          location: draft?.location,
          chapter: draft?.chapter,
          percentage: draft?.percentage
        };
        await create.mutateAsync(input);
      }
      onSaved?.();
      onHide();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    }
  };

  return (
    <Dialog open={visible} onOpenChange={open => { if (!open) onHide(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{note ? 'Edit note' : type === 'highlight' ? 'New highlight' : 'New note'}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {!lockBook && !note && (
            <FormField label="Book" htmlFor="note-book">
              <Select value={bookId !== null ? String(bookId) : ''} onValueChange={v => setBookId(Number(v))}>
                <SelectTrigger id="note-book" className="w-full">
                  <SelectValue placeholder="Choose a book" />
                </SelectTrigger>
                <SelectContent>
                  {bookOptions.map(o => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          )}
          {!note && (
            <SegmentedControl label="Type" value={type} onChange={setType} options={TYPE_OPTIONS as { label: string; value: NoteType }[]} />
          )}
          <FormField label={type === 'highlight' ? 'Highlighted text' : 'Quote (optional)'} htmlFor="note-quote">
            <Textarea id="note-quote" value={quote} onChange={e => setQuote(e.target.value)} rows={3} maxLength={5000} />
          </FormField>
          <FormField label={type === 'highlight' ? 'Comment (optional)' : 'Note'} htmlFor="note-text">
            <Textarea id="note-text" value={text} onChange={e => setText(e.target.value)} rows={4} maxLength={5000} />
          </FormField>
          <div className="flex items-center gap-2" role="radiogroup" aria-label="Colour">
            <span className="text-sm font-medium mr-1">Colour</span>
            {NOTE_COLORS.map(option => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={color === option}
                aria-label={option}
                onClick={() => setColor(option)}
                className="h-7 w-7 cursor-pointer rounded-full border-2"
                style={{
                  background: NOTE_COLOR_VAR[option],
                  borderColor: color === option ? 'var(--foreground)' : 'transparent'
                }}
              />
            ))}
          </div>
          {error && <small className="text-destructive">{error}</small>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onHide}>Cancel</Button>
          <Button onClick={() => void save()} disabled={!canSave || saving}>{note ? 'Save' : 'Add'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}