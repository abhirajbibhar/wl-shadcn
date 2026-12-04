import { useMemo, useState } from 'react';
import { Button } from '../components/ui/button';
import SegmentedControl from '../components/SegmentedControl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { toast } from 'sonner';
import type { Note } from '../api/journal';
import CardGrid from '../components/CardGrid';
import NoteCard, { useConfirmDeleteNote } from '../components/NoteCard';
import NoteDialog from '../components/NoteDialog';
import PageHeader from '../components/PageHeader';
import SearchField from '../components/SearchField';
import { EmptyState, LoadingState } from '../components/States';
import { useBooks } from '../hooks/useApi';
import { useImportAnnotations, useNotes } from '../hooks/useJournal';
import { useQuotesFromNotes } from '../hooks/useQuotes';

const TYPE_FILTERS = [
  { label: 'All', value: 'all' },
  { label: 'Highlights', value: 'highlight' },
  { label: 'Notes', value: 'note' }
];

export default function NotesPage() {
  const { data: notes, isLoading } = useNotes();
  const { data: books } = useBooks();
  const confirmDelete = useConfirmDeleteNote();
  const importPdf = useImportAnnotations();
  const toQuote = useQuotesFromNotes();

  const say = (severity: 'success' | 'info' | 'error', summary: string) => {
    if (severity === 'error') toast.error(summary);
    else if (severity === 'info') toast.info(summary);
    else toast.success(summary);
  };

  const importFromPdfs = async () => {
    try {
      const { imported, books } = await importPdf.mutateAsync(undefined);
      say(imported > 0 ? 'success' : 'info', imported > 0 ? `Imported ${imported} from your PDF annotations` : books === 0 ? 'No annotated PDFs yet. Highlight something in a PDF first.' : 'Nothing new to import');
    } catch (error) {
      say('error', error instanceof Error ? error.message : 'Import failed');
    }
  };
  const saveAsQuote = async (note: Note) => {
    try {
      const { added } = await toQuote.mutateAsync([note.id]);
      say(added > 0 ? 'success' : 'info', added > 0 ? 'Saved to Quotes' : 'Already in your Quotes');
    } catch (error) {
      say('error', error instanceof Error ? error.message : 'Could not save quote');
    }
  };
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [bookId, setBookId] = useState<string>('');
  const [editing, setEditing] = useState<Note | undefined>();
  const [dialogOpen, setDialogOpen] = useState(false);

  const titles = useMemo(() => new Map((books ?? []).map(b => [b.id, b.metadata.title ?? b.fileName])), [books]);
  const bookOptions = useMemo(() => {
    const ids = [...new Set((notes ?? []).map(n => n.bookId))];
    return ids.map(id => ({ label: titles.get(id) ?? `Book ${id}`, value: String(id) })).sort((a, b) => a.label.localeCompare(b.label));
  }, [notes, titles]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (notes ?? []).filter(n => {
      if (type !== 'all' && n.type !== type) return false;
      if (bookId && n.bookId !== Number(bookId)) return false;
      if (!needle) return true;
      return [n.quote, n.text, n.chapter, titles.get(n.bookId)].some(v => v?.toLowerCase().includes(needle));
    });
  }, [notes, type, bookId, search, titles]);

  const openNew = () => {
    setEditing(undefined);
    setDialogOpen(true);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Notes & Highlights" subtitle={`${visible.length} ${visible.length === 1 ? 'entry' : 'entries'}`}>
        <Button onClick={openNew}>New</Button>
        <Button variant="outline" onClick={() => void importFromPdfs()} disabled={importPdf.isPending}>
          {importPdf.isPending ? 'Importing…' : 'Import from PDFs'}
        </Button>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search notes" className="w-full md:w-80" />
        <SegmentedControl label="Type" value={type} onChange={setType} options={TYPE_FILTERS} />
        <Select value={bookId} onValueChange={setBookId}>
          <SelectTrigger className="w-full sm:w-56" aria-label="Filter by book">
            <SelectValue placeholder="All books" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="">All books</SelectItem>
            {bookOptions.map(o => (
              <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {isLoading && <LoadingState />}
      {!isLoading && visible.length === 0 && (
        <EmptyState icon="pi-pencil" message={notes && notes.length > 0 ? 'No notes match your filters.' : 'No notes yet. Capture a passage or thought from any book.'}>
          {(!notes || notes.length === 0) && <Button onClick={openNew}>Add your first note</Button>}
        </EmptyState>
      )}

      <CardGrid minWidth={320}>
        {visible.map(note => (
          <NoteCard
            key={note.id}
            note={note}
            bookTitle={titles.get(note.bookId)}
            onEdit={n => {
              setEditing(n);
              setDialogOpen(true);
            }}
            onDelete={confirmDelete}
            onQuote={n => void saveAsQuote(n)}
          />
        ))}
      </CardGrid>

      <NoteDialog visible={dialogOpen} onHide={() => setDialogOpen(false)} note={editing} />
    </div>
  );
}