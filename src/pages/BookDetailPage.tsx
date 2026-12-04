import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from '~/router/compat';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { Badge } from '../components/ui/badge';
import { toast } from 'sonner';
import { Star, Users } from 'lucide-react';
import { bookProgressPercent, coverUrl } from '../api/types';
import type { ReadStatus } from '../api/types';
import type { Note } from '../api/journal';
import CreateRoomDialog from '../components/rooms/CreateRoomDialog';
import { useAuth } from '../auth/AuthContext';
import BookCard, { CoverPlaceholder } from '../components/BookCard';
import BookRow from '../components/BookRow';
import NoteCard, { useConfirmDeleteNote } from '../components/NoteCard';
import NoteDialog from '../components/NoteDialog';
import SectionCard from '../components/SectionCard';
import { EmptyState, LoadingState } from '../components/States';
import { useBook, useBooks, useDeleteBooks, useUpdateBookMetadata, useUpdateBookStatus, useUpdatePersonalRating } from '../hooks/useApi';
import { useNotes } from '../hooks/useJournal';
import { findSeriesByName } from '../utils/entities';
import { formatDate, formatFileSize, READ_STATUS_OPTIONS } from '../utils/format';

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 border-b py-2.5 text-sm last:border-b-0">
      <span className="w-24 shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 break-words">
        {children}
      </span>
    </div>
  );
}

export default function BookDetailPage() {
  const [roomOpen, setRoomOpen] = useState(false);
  const { bookId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const id = Number(bookId);

  const { data: book, isLoading } = useBook(id);
  const { data: allBooks } = useBooks();
  const { data: allNotes } = useNotes();
  const confirmDeleteNote = useConfirmDeleteNote();
  const updateStatus = useUpdateBookStatus();
  const updateRating = useUpdatePersonalRating();
  const updateMetadata = useUpdateBookMetadata();
  const deleteBooks = useDeleteBooks();

  const [description, setDescription] = useState('');
  const [editingDescription, setEditingDescription] = useState(false);
  const [noteDialogOpen, setNoteDialogOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<Note | undefined>();

  useEffect(() => {
    if (book) {
      setDescription(book.metadata.description ?? '');
      setEditingDescription(false);
    }
  }, [book]);

  const bookNotes = useMemo(() => (allNotes ?? []).filter(n => n.bookId === id), [allNotes, id]);

  if (isLoading) return <LoadingState />;
  if (!book) {
    return (
      <EmptyState icon="pi-exclamation-circle" message="Book not found.">
        <Button variant="link" onClick={() => navigate('/all-books')}>Back to books</Button>
      </EmptyState>
    );
  }

  const metadata = book.metadata;
  const title = metadata.title ?? book.fileName;
  const cover = coverUrl(book);
  const progress = Math.round(bookProgressPercent(book));
  const canEdit = user?.permissions.canEditMetadata || user?.permissions.admin;
  const readable = book.primaryFile?.bookType === 'PDF';
  const seriesBooks =
    metadata.seriesName && allBooks ? findSeriesByName(allBooks, metadata.seriesName.toLowerCase()) : undefined;
  const seriesSiblings = seriesBooks?.books.filter(other => other.id !== book.id) ?? [];

  const saveDescription = async () => {
    try {
      await updateMetadata.mutateAsync({ bookId: book.id, metadata: { description } });
      setEditingDescription(false);
      toast.success('Description saved');
    } catch (error) {
      toast.error('Save failed', { description: error instanceof Error ? error.message : undefined });
    }
  };

  const confirmDelete = () => {
    if (window.confirm('Delete this book and its file? This cannot be undone.')) {
      deleteBooks.mutate([book.id], { onSuccess: () => navigate('/all-books') });
    }
  };

  const openNoteDialog = (note?: Note) => {
    setEditingNote(note);
    setNoteDialogOpen(true);
  };

  const ratingValue = (book.personalRating ?? 0) / 2;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <Card>
        <CardContent className="md:px-5 md:py-3">
          <div className="flex flex-col gap-6 md:flex-row md:gap-8">
            <div className="mx-auto w-full max-w-[12rem] shrink-0 md:mx-0">
              {cover ? (
                <div className="cover-hinge book-shadow overflow-hidden rounded-[4px_9px_9px_4px]">
                  <img src={cover} alt={title} className="block w-full" />
                </div>
              ) : (
                <div className="cover-hinge book-shadow overflow-hidden rounded-[4px_9px_9px_4px]" style={{ aspectRatio: '2 / 3' }}>
                  <CoverPlaceholder label={title} />
                </div>
              )}
            </div>

            <div className="flex flex-1 flex-col gap-3 text-center md:text-left">
              <div>
                <h1 className="m-0 break-words text-3xl font-semibold leading-tight md:text-4xl">{title}</h1>
                {metadata.subtitle && <p className="m-0 mt-1 font-heading italic text-muted-foreground">{metadata.subtitle}</p>}
                {metadata.authors && metadata.authors.length > 0 && (
                  <p className="m-0 mt-2 text-lg text-muted-foreground">{metadata.authors.join(', ')}</p>
                )}
                {metadata.seriesName && (
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-2 md:justify-start">
                    <Badge variant="secondary">{metadata.seriesName}</Badge>
                    {metadata.seriesNumber != null && (
                      <span className="text-sm text-muted-foreground">
                        #{metadata.seriesNumber}
                        {metadata.seriesTotal ? ` of ${metadata.seriesTotal}` : ''}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap justify-center gap-4 md:justify-start">
                <div className="flex flex-col gap-2 text-left">
                  <label htmlFor="read-status" className="text-sm font-medium text-muted-foreground">
                    Read status
                  </label>
                  <Select value={book.readStatus} onValueChange={v => updateStatus.mutate({ bookIds: [book.id], status: v as ReadStatus })}>
                    <SelectTrigger id="read-status" className="w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {READ_STATUS_OPTIONS.map(o => (
                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2 text-left">
                  <span className="text-sm font-medium text-muted-foreground">My rating</span>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map(star => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => updateRating.mutate({ ids: [book.id], rating: star * 2 })}
                        className="rounded text-gilt transition-transform hover:scale-110"
                        aria-label={`Rate ${star} stars`}
                      >
                        <Star className={`h-5 w-5 ${star <= ratingValue ? 'fill-current' : ''}`} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {progress > 0 && (
                <div className="flex items-center gap-2">
                  <div
                    className="h-2 max-w-md flex-1 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-valuenow={progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${progress}% read`}
                  >
                    <div className="h-full rounded-full bg-gilt" style={{ width: `${progress}%` }} />
                  </div>
                  <span className="tabular whitespace-nowrap text-sm text-muted-foreground">{progress}% read</span>
                </div>
              )}

              <div className="flex flex-wrap justify-center gap-2 md:justify-start">
                {readable && (
                  <Button onClick={() => navigate(`/read/${book.id}`)}>
                    {progress > 0 ? 'Continue reading' : 'Start reading'}
                  </Button>
                )}
                <Button variant="outline" onClick={() => openNoteDialog()}>
                  Add note
                </Button>
                {!user?.isGuest && (
                  <Button variant="outline" onClick={() => setRoomOpen(true)}>
                    <Users className="size-4" /> Read together
                  </Button>
                )}
                {user?.permissions.canDeleteBook && (
                  <Button variant="destructive" onClick={confirmDelete}>
                    Delete
                  </Button>
                )}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-7">
          <SectionCard
            title="About this book"
            icon="pi-info-circle"
            action={
              canEdit && !editingDescription ? (
                <Button variant="ghost" size="sm" onClick={() => setEditingDescription(true)}>
                  {metadata.description ? 'Edit' : 'Add'}
                </Button>
              ) : undefined
            }
          >
            {editingDescription ? (
              <div className="flex flex-col gap-2">
                <Textarea value={description} onChange={event => setDescription(event.target.value)} rows={8} placeholder="Add a description…" aria-label="Description" />
                <div className="flex gap-2">
                  <Button onClick={() => void saveDescription()} disabled={updateMetadata.isPending}>Save</Button>
                  <Button variant="ghost" onClick={() => { setDescription(metadata.description ?? ''); setEditingDescription(false); }}>Cancel</Button>
                </div>
              </div>
            ) : metadata.description ? (
              <p className="m-0 leading-relaxed whitespace-pre-wrap break-words">{metadata.description}</p>
            ) : (
              <p className="m-0 text-muted-foreground">No description yet.</p>
            )}
          </SectionCard>

          <SectionCard
            title={`Notes & highlights${bookNotes.length ? ` (${bookNotes.length})` : ''}`}
            icon="pi-pencil"
            action={<Button variant="ghost" size="sm" onClick={() => openNoteDialog()}>Add</Button>}
          >
            {bookNotes.length === 0 ? (
              <p className="m-0 text-sm text-muted-foreground">Nothing saved from this book yet.</p>
            ) : (
              <div className="flex flex-col gap-3">
                {bookNotes.map(note => (
                  <NoteCard key={note.id} note={note} showBook={false} onEdit={openNoteDialog} onDelete={confirmDeleteNote} />
                ))}
              </div>
            )}
          </SectionCard>
        </div>

        <div className="lg:col-span-5">
          <SectionCard title="Details" icon="pi-list">
            <div className="flex flex-col">
              {metadata.publisher && <MetaRow label="Publisher">{metadata.publisher}</MetaRow>}
              {metadata.publishedDate && <MetaRow label="Published">{formatDate(metadata.publishedDate)}</MetaRow>}
              {metadata.pageCount != null && <MetaRow label="Pages">{metadata.pageCount}</MetaRow>}
              {metadata.language && <MetaRow label="Language">{metadata.language}</MetaRow>}
              {metadata.isbn13 && <MetaRow label="ISBN-13">{metadata.isbn13}</MetaRow>}
              {metadata.isbn10 && <MetaRow label="ISBN-10">{metadata.isbn10}</MetaRow>}
              {metadata.categories && metadata.categories.length > 0 && (
                <MetaRow label="Genres">
                  <span className="flex flex-wrap gap-1">
                    {metadata.categories.map(category => (
                      <Badge key={category} variant="secondary">{category}</Badge>
                    ))}
                  </span>
                </MetaRow>
              )}
              {metadata.tags && metadata.tags.length > 0 && (
                <MetaRow label="Tags">
                  <span className="flex flex-wrap gap-1">
                    {metadata.tags.map(tag => (
                      <Badge key={tag} variant="outline">{tag}</Badge>
                    ))}
                  </span>
                </MetaRow>
              )}
              <MetaRow label="Format">{book.primaryFile?.bookType}</MetaRow>
              <MetaRow label="Size">{formatFileSize(book.fileSizeKb)}</MetaRow>
              <MetaRow label="File">{book.fileName}</MetaRow>
              <MetaRow label="Library">{book.libraryName}</MetaRow>
              <MetaRow label="Added">{formatDate(book.addedOn)}</MetaRow>
              {book.lastReadTime && <MetaRow label="Last read">{formatDate(book.lastReadTime)}</MetaRow>}
            </div>
            {!canEdit && <p className="mt-3 text-xs text-muted-foreground">You can view metadata but not edit it.</p>}
          </SectionCard>
        </div>
      </div>

      {seriesSiblings.length > 0 && (
        <SectionCard title="More in this series" icon="pi-objects-column">
          <BookRow>
            {seriesSiblings.map(sibling => (
              <BookCard
                key={sibling.id}
                book={sibling}
                selected={false}
                selectionEnabled={false}
                badge={sibling.metadata.seriesNumber != null ? `#${sibling.metadata.seriesNumber}` : undefined}
              />
            ))}
          </BookRow>
        </SectionCard>
      )}

      <NoteDialog
        visible={noteDialogOpen}
        onHide={() => setNoteDialogOpen(false)}
        note={editingNote}
        draft={{ bookId: book.id, percentage: progress > 0 ? progress : undefined }}
        lockBook
      />
      <CreateRoomDialog open={roomOpen} onOpenChange={setRoomOpen} bookId={book.id} />
    </div>
  );
}