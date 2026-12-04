import { useMemo, useState } from 'react';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Badge } from '../components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu';
import { toast } from 'sonner';
import { Copy, MoreVertical, Pencil, Star, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { QuoteItem } from '../api/quotes';
import CardGrid from '../components/CardGrid';
import PageHeader from '../components/PageHeader';
import SearchField from '../components/SearchField';
import { EmptyState, LoadingState } from '../components/States';
import { useBooks } from '../hooks/useApi';
import { useCreateQuote, useDeleteQuote, useQuotes, useQuotesFromNotes, useUpdateQuote } from '../hooks/useQuotes';
import { saveBlob } from '../utils/download';

const parseTags = (text: string) => [...new Set(text.split(',').map(t => t.trim().toLowerCase()).filter(Boolean))];

export default function QuotesPage() {
  const { data: quotes, isLoading } = useQuotes();
  const { data: books } = useBooks();
  const create = useCreateQuote();
  const update = useUpdateQuote();
  const remove = useDeleteQuote();
  const fromNotes = useQuotesFromNotes();

  const [search, setSearch] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [editing, setEditing] = useState<QuoteItem | null>(null);
  const [open, setOpen] = useState(false);

  const titles = useMemo(() => new Map((books ?? []).map(b => [b.id, b.metadata.title ?? b.fileName])), [books]);
  const allTags = useMemo(() => [...new Set((quotes ?? []).flatMap(q => q.tags))].sort(), [quotes]);
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (quotes ?? []).filter(q => {
      if (favoritesOnly && !q.favorite) return false;
      if (tag && !q.tags.includes(tag)) return false;
      return !needle || [q.text, q.author, q.source, q.tags.join(' ')].some(v => v.toLowerCase().includes(needle));
    });
  }, [quotes, search, tag, favoritesOnly]);

  const download = async (format: 'csv' | 'json') => {
    try {
      saveBlob(await api.blob(`/api/v1/quotes/export?format=${format}`), `quotes.${format}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Export failed');
    }
  };

  const importFromNotes = async () => {
    try {
      const { added } = await fromNotes.mutateAsync(undefined);
      toast(added > 0 ? `Added ${added} ${added === 1 ? 'quote' : 'quotes'} from your highlights` : 'No new highlights to add');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Import failed');
    }
  };

  const confirmDelete = (q: QuoteItem) => {
    if (window.confirm('Delete this quote? The original note or highlight is not affected.')) {
      remove.mutate(q.id);
    }
  };

  const openNew = () => {
    setEditing(null);
    setOpen(true);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Quotes" subtitle={`${visible.length} ${visible.length === 1 ? 'quote' : 'quotes'}`}>
        <Button onClick={openNew}>Add quote</Button>
        <Button variant="outline" onClick={() => void importFromNotes()} disabled={fromNotes.isPending}>
          {fromNotes.isPending ? 'Importing…' : 'From highlights'}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Export" disabled={!quotes?.length}>
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onClick={() => void download('csv')}>Download CSV</DropdownMenuItem>
            <DropdownMenuItem onClick={() => void download('json')}>Download JSON</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2">
        <SearchField value={search} onChange={setSearch} placeholder="Search quotes, authors, tags" />
        <Button variant={favoritesOnly ? 'secondary' : 'outline'} onClick={() => setFavoritesOnly(v => !v)} aria-pressed={favoritesOnly}>
          <Star className={`size-4 ${favoritesOnly ? 'fill-gilt text-gilt' : ''}`} /> Favourites
        </Button>
        {allTags.map(t => (
          <Button key={t} variant={tag === t ? 'secondary' : 'ghost'} size="sm" onClick={() => setTag(tag === t ? null : t)} aria-pressed={tag === t}>
            #{t}
          </Button>
        ))}
      </div>

      {isLoading && <LoadingState />}
      {!isLoading && visible.length === 0 && (
        <EmptyState icon="pi-comment" message={quotes?.length ? 'No quotes match your filters.' : 'No quotes yet. Add one by hand, or pull in the highlights you have already made.'}>
          {!quotes?.length && (
            <div className="flex gap-2">
              <Button onClick={openNew}>Add a quote</Button>
              <Button variant="outline" onClick={() => void importFromNotes()}>From highlights</Button>
            </div>
          )}
        </EmptyState>
      )}

      <CardGrid minWidth={320}>
        {visible.map(q => (
          <div key={q.id} className="flex h-full flex-col gap-3 rounded-xl bg-card p-5 ring-1 ring-foreground/10">
            <blockquote className="m-0 border-l-2 border-gilt pl-4 font-heading italic leading-relaxed break-words">
              “{q.text}”
            </blockquote>
            <div className="break-words pl-4 text-sm text-muted-foreground">
              {[q.author, q.source, q.location ? `p. ${q.location}` : ''].filter(Boolean).join(', ') || 'Unknown source'}
            </div>
            {q.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 pl-4">
                {q.tags.map(t => (
                  <Badge key={t} variant="secondary">#{t}</Badge>
                ))}
              </div>
            )}
            <div className="mt-auto flex justify-end gap-0.5 pt-2">
              <Button variant="ghost" size="icon-sm" title={q.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-label={q.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={q.favorite} onClick={() => update.mutate({ id: q.id, favorite: !q.favorite })}>
                <Star className={`size-4 ${q.favorite ? 'fill-gilt text-gilt' : ''}`} />
              </Button>
              <Button variant="ghost" size="icon-sm" title="Copy quote" aria-label="Copy quote" onClick={() => { void navigator.clipboard?.writeText(`“${q.text}”${q.author ? `, ${q.author}` : ''}`); toast.success('Quote copied'); }}>
                <Copy className="size-4" />
              </Button>
              <Button variant="ghost" size="icon-sm" title="Edit quote" aria-label="Edit quote" onClick={() => { setEditing(q); setOpen(true); }}>
                <Pencil className="size-4" />
              </Button>
              <Button variant="ghost" size="icon-sm" className="text-destructive" title="Delete quote" aria-label="Delete quote" onClick={() => confirmDelete(q)}>
                <Trash2 className="size-4" />
              </Button>
            </div>
          </div>
        ))}
      </CardGrid>

      <QuoteDialog
        key={editing?.id ?? 'new'}
        visible={open}
        quote={editing}
        bookOptions={[...titles.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))}
        onHide={() => setOpen(false)}
        onSave={async input => {
          if (editing) await update.mutateAsync({ id: editing.id, ...input });
          else await create.mutateAsync(input);
          setOpen(false);
        }}
      />
    </div>
  );
}

function QuoteDialog({
  visible,
  quote,
  bookOptions,
  onHide,
  onSave
}: {
  visible: boolean;
  quote: QuoteItem | null;
  bookOptions: { label: string; value: number }[];
  onHide: () => void;
  onSave: (input: { text: string; author: string; source: string; location: string; tags: string[]; bookId?: number | null }) => Promise<void>;
}) {
  const [text, setText] = useState(quote?.text ?? '');
  const [author, setAuthor] = useState(quote?.author ?? '');
  const [source, setSource] = useState(quote?.source ?? '');
  const [location, setLocation] = useState(quote?.location ?? '');
  const [tags, setTags] = useState(quote?.tags.join(', ') ?? '');
  const [bookId, setBookId] = useState<string>(quote?.bookId ? String(quote.bookId) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!text.trim()) {
      setError('The quote needs some text.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSave({ text, author, source, location, tags: parseTags(tags), bookId: bookId ? Number(bookId) : null });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={visible} onOpenChange={open => { if (!open) onHide(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{quote ? 'Edit quote' : 'New quote'}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="q-text" className="font-medium">Quote</label>
            <Textarea id="q-text" value={text} onChange={e => setText(e.target.value)} rows={4} maxLength={5000} autoFocus />
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="q-author" className="font-medium">Author</label>
              <Input id="q-author" value={author} onChange={e => setAuthor(e.target.value)} maxLength={300} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="q-source" className="font-medium">Source</label>
              <Input id="q-source" value={source} onChange={e => setSource(e.target.value)} maxLength={300} placeholder="Book, article, speech…" />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="q-book" className="font-medium">Book in your library</label>
              <Select value={bookId} onValueChange={setBookId}>
                <SelectTrigger id="q-book" className="w-full">
                  <SelectValue placeholder="Optional" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">None</SelectItem>
                  {bookOptions.map(o => (
                    <SelectItem key={o.value} value={String(o.value)}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="q-loc" className="font-medium">Page</label>
              <Input id="q-loc" value={location} onChange={e => setLocation(e.target.value)} maxLength={100} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="q-tags" className="font-medium">Tags</label>
            <Input id="q-tags" value={tags} onChange={e => setTags(e.target.value)} placeholder="stoicism, courage" />
            <small className="text-muted-foreground">Separate with commas.</small>
          </div>
          {error && <small className="text-destructive" role="alert">{error}</small>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onHide}>Cancel</Button>
          <Button onClick={() => void submit()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}