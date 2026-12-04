import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from '~/router/compat';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import SegmentedControl from '../components/SegmentedControl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { Badge } from '../components/ui/badge';
import { Progress } from '../components/ui/progress';
import { useAuth } from '../auth/AuthContext';
import { useMedia } from '../hooks/useMedia';
import BookCard, { BookCardSkeleton } from '../components/BookCard';
import BookFilterPanel from '../components/BookFilterPanel';
import CardGrid from '../components/CardGrid';
import PageHeader from '../components/PageHeader';
import SearchField from '../components/SearchField';
import { THIN_SCROLL } from '../utils/scroll';
import { tip } from '../utils/tooltip';
import { EmptyState } from '../components/States';
import ShelfAssignerDialog from '../components/ShelfAssignerDialog';
import { coverUrl } from '../api/types';
import type { Book, ReadStatus } from '../api/types';
import { useBooks, useDeleteBooks, useLibraries, useShelves, useUpdateBookShelves, useUpdateBookStatus } from '../hooks/useApi';
import { applyFilters, isFilterActive, matchesSearch, type FilterSelection } from '../utils/filters';
import { formatDate, formatFileSize, READ_STATUS_LABELS, READ_STATUS_OPTIONS, bookCount } from '../utils/format';
import { SORT_OPTIONS, sortBooks, type SortDirection, type SortField } from '../utils/sort';
import { ArrowDown, ArrowUp, BookOpen, LayoutGrid, List, SlidersHorizontal, Star } from 'lucide-react';

const stored = (key: string, fallback: string) => localStorage.getItem(key) ?? fallback;

type EntityType = 'all' | 'library' | 'shelf' | 'unshelved';

const VIEW_OPTIONS = [
  { label: 'Grid', value: 'grid' },
  { label: 'Table', value: 'table' }
];

export default function BookBrowserPage() {
  const { libraryId, shelfId } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const isMobile = useMedia('(max-width: 900px)');

  const { data: books, isLoading } = useBooks();
  const { data: libraries } = useLibraries();
  const { data: shelves } = useShelves();
  const updateStatus = useUpdateBookStatus();
  const updateBookShelves = useUpdateBookShelves();
  const deleteBooks = useDeleteBooks();

  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<FilterSelection>({});
  const [sortField, setSortField] = useState<SortField>(() => stored('web-libris-sort-field', 'title') as SortField);
  const [sortDir, setSortDir] = useState<SortDirection>(() => stored('web-libris-sort-dir', 'asc') as SortDirection);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>(() => stored('web-libris-view-mode', 'grid') as 'grid' | 'table');
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [assignerOpen, setAssignerOpen] = useState(false);
  const [tablePage, setTablePage] = useState(0);
  const tablePageSize = 50;

  useEffect(() => {
    localStorage.setItem('web-libris-sort-field', sortField);
    localStorage.setItem('web-libris-sort-dir', sortDir);
    localStorage.setItem('web-libris-view-mode', viewMode);
  }, [sortField, sortDir, viewMode]);

  const entityType: EntityType = shelfId
    ? 'shelf'
    : libraryId
      ? 'library'
      : location.pathname === '/unshelved-books'
        ? 'unshelved'
        : 'all';

  const activeShelf = useMemo(
    () => (shelfId ? shelves?.find(s => s.id === Number(shelfId)) : undefined),
    [shelves, shelfId]
  );
  const activeLibrary = useMemo(
    () => (libraryId ? libraries?.find(l => l.id === Number(libraryId)) : undefined),
    [libraries, libraryId]
  );

  const entityBooks = useMemo(() => {
    const all = books ?? [];
    if (entityType === 'library') return all.filter(b => b.libraryId === Number(libraryId));
    if (entityType === 'shelf') return all.filter(b => b.shelves.some(s => s.id === Number(shelfId)));
    if (entityType === 'unshelved') return all.filter(b => (b.shelves?.length ?? 0) === 0);
    return all;
  }, [books, entityType, libraryId, shelfId]);

  const searched = useMemo(() => entityBooks.filter(book => matchesSearch(book, search)), [entityBooks, search]);
  const filtered = useMemo(() => applyFilters(searched, filters), [searched, filters]);
  const sorted = useMemo(() => sortBooks(filtered, sortField, sortDir), [filtered, sortField, sortDir]);

  const filtersActive = isFilterActive(filters) || search.trim().length > 0;

  const title = (() => {
    const base =
      entityType === 'library'
        ? `Library: ${activeLibrary?.name ?? ''}`
        : entityType === 'shelf'
          ? `Shelf: ${activeShelf?.name ?? ''}`
          : entityType === 'unshelved'
            ? 'Unshelved Books'
            : 'All Books';
    return filtersActive ? `${base} (filtered)` : base;
  })();

  const selectedBooks = sorted.filter(book => selectedIds.has(book.id));

  const toggleSelect = (book: Book) => {
    setSelectedIds(current => {
      const next = new Set(current);
      if (next.has(book.id)) next.delete(book.id);
      else next.add(book.id);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(sorted.map(book => book.id)));
  const clearSelection = () => setSelectedIds(new Set());

  const changeStatus = (status: ReadStatus) => {
    if (selectedIds.size === 0) return;
    updateStatus.mutate({ bookIds: [...selectedIds], status }, { onSuccess: clearSelection });
  };

  const unshelf = () => {
    if (!shelfId || selectedIds.size === 0) return;
    updateBookShelves.mutate(
      { bookIds: [...selectedIds], shelvesToAssign: [], shelvesToUnassign: [Number(shelfId)] },
      { onSuccess: clearSelection }
    );
  };

  const confirmDelete = () => {
    if (window.confirm(`Delete ${selectedIds.size} book(s) and their files? This cannot be undone.`)) {
      deleteBooks.mutate([...selectedIds], { onSuccess: clearSelection });
    }
  };

  const renderGrid = () => (
    <CardGrid>
      {sorted.map(book => (
        <BookCard
          key={book.id}
          book={book}
          selected={selectedIds.has(book.id)}
          selectionActive={selectedIds.size > 0}
          onToggleSelect={b => toggleSelect(b)}
        />
      ))}
    </CardGrid>
  );

  const tableRows = useMemo(
    () =>
      sorted.map(book => ({
        ...book,
        title: book.metadata.title ?? book.fileName,
        author: book.metadata.authors?.join(', ') ?? '',
        seriesName: book.metadata.seriesName ?? ''
      })),
    [sorted]
  );
  type TableRow = (typeof tableRows)[number];

  const pagedRows = tableRows.slice(tablePage * tablePageSize, (tablePage + 1) * tablePageSize);
  const totalPages = Math.max(1, Math.ceil(tableRows.length / tablePageSize));

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const renderTable = () => (
    <div className="overflow-x-auto" style={THIN_SCROLL}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <Checkbox
                checked={sorted.length > 0 && selectedIds.size === sorted.length}
                onCheckedChange={v => (v ? selectAll() : clearSelection())}
                aria-label="Select all"
              />
            </TableHead>
            <TableHead>Title</TableHead>
            <TableHead>Author</TableHead>
            <TableHead>Series</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Rating</TableHead>
            <TableHead>Added</TableHead>
            <TableHead>Size</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pagedRows.map(book => (
            <TableRow key={book.id}>
              <TableCell>
                <Checkbox checked={selectedIds.has(book.id)} onCheckedChange={() => toggleSelect(book)} aria-label={`Select ${book.title}`} />
              </TableCell>
              <TableCell>
                <div className="flex items-center gap-3">
                  {coverUrl(book) ? (
                    <img src={coverUrl(book)} alt="" loading="lazy" className="h-12 w-8 rounded object-cover" />
                  ) : (
                    <div className="flex h-12 w-8 items-center justify-center rounded bg-muted text-muted-foreground">
                      <BookOpen className="size-3.5" />
                    </div>
                  )}
                  <Link to={`/book/${book.id}`} className="font-medium text-foreground no-underline hover:text-primary">
                    {book.title}
                  </Link>
                </div>
              </TableCell>
              <TableCell>{book.author}</TableCell>
              <TableCell>{book.seriesName}</TableCell>
              <TableCell>
                <Badge variant={book.readStatus === 'READ' ? 'default' : 'secondary'}>
                  {READ_STATUS_LABELS[book.readStatus] ?? book.readStatus}
                </Badge>
              </TableCell>
              <TableCell>
                {book.personalRating ? (
                  <span className="flex items-center gap-1 text-sm">
                    <Star className="h-3 w-3" /> {(book.personalRating / 2).toFixed(1)}
                  </span>
                ) : null}
              </TableCell>
              <TableCell>{formatDate(book.addedOn)}</TableCell>
              <TableCell>{formatFileSize(book.fileSizeKb)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {totalPages > 1 && (
        <div className="mt-2 flex items-center justify-end gap-2">
          <Button variant="outline" size="sm" disabled={tablePage === 0} onClick={() => setTablePage(p => p - 1)}>Prev</Button>
          <span className="text-sm text-muted-foreground">{tablePage + 1} / {totalPages}</span>
          <Button variant="outline" size="sm" disabled={tablePage >= totalPages - 1} onClick={() => setTablePage(p => p + 1)}>Next</Button>
        </div>
      )}
    </div>
  );

  const selectedCount = selectedIds.size;

  return (
    <div className={`flex flex-col gap-6 ${isMobile ? '' : 'h-full'}`}>
      <div className="flex shrink-0 flex-col gap-3">
        <PageHeader title={title} subtitle={bookCount(sorted.length)} />

        <div className="flex flex-wrap items-center gap-2">
          <SearchField value={search} onChange={setSearch} placeholder="Search title, author, series, ISBN" className="w-full md:w-80" />
          <Select value={sortField} onValueChange={v => setSortField(v as SortField)}>
            <SelectTrigger className="w-44" aria-label="Sort by">
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map(option => (
                <SelectItem key={option.field} value={option.field}>{option.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))}
            aria-label={sortDir === 'asc' ? 'Sorted ascending. Switch to descending' : 'Sorted descending. Switch to ascending'}
            title={tip('Toggle sort direction').title}
          >
            {sortDir === 'asc' ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />}
          </Button>
          <SegmentedControl
            label="View"
            value={viewMode as 'grid' | 'table'}
            onChange={setViewMode}
            options={[
              { value: 'grid', icon: <LayoutGrid className="size-4" />, ariaLabel: 'Grid view' },
              { value: 'table', icon: <List className="size-4" />, ariaLabel: 'Table view' }
            ]}
          />
          <Button
            variant={filterPanelOpen ? 'secondary' : 'outline'}
            onClick={() => setFilterPanelOpen(open => !open)}
            aria-label="Filters"
            aria-pressed={filterPanelOpen}
            title={tip('Filters').title}
          >
            <SlidersHorizontal className="size-4" />
            Filters
            {isFilterActive(filters) && <span className="size-1.5 rounded-full bg-gilt" aria-label="Filters applied" />}
          </Button>
        </div>
      </div>

      <div className={`flex gap-3 items-start ${isMobile ? '' : 'min-h-0 flex-1'}`}>
        <div className={`min-w-0 flex-1 ${isMobile ? '' : 'h-full overflow-y-auto px-1 pb-12 pt-1'}`} style={isMobile ? undefined : THIN_SCROLL}>
          {isLoading && (
            <CardGrid>
              {Array.from({ length: 12 }).map((_, index) => (
                <BookCardSkeleton key={index} />
              ))}
            </CardGrid>
          )}
          {!isLoading && sorted.length === 0 && (
            <EmptyState icon="pi-book" message={filtersActive ? 'No books match the current filters.' : 'No books yet. Upload some to get started.'} />
          )}
          {!isLoading && sorted.length > 0 && (viewMode === 'grid' ? renderGrid() : renderTable())}
        </div>

        <BookFilterPanel
          visible={filterPanelOpen}
          onHide={() => setFilterPanelOpen(false)}
          books={entityBooks}
          selection={filters}
          onSelectionChange={setFilters}
          onClear={() => {
            setFilters({});
            setSearch('');
          }}
          isMobile={isMobile}
        />
      </div>

      {selectedCount > 0 && (
        <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl border bg-card p-2 shadow-lg">
          <span className="whitespace-nowrap font-medium">
            {selectedCount} selected
          </span>
          <Button variant="outline" size="sm" onClick={() => setAssignerOpen(true)} aria-label="Assign to shelf" title={tip('Assign to shelf').title}>
            Shelf
          </Button>
          {entityType === 'shelf' && (
            <Button variant="outline" size="sm" onClick={unshelf} aria-label="Remove from this shelf" title={tip('Remove from this shelf').title}>
              Unshelf
            </Button>
          )}
          <Select value="" onValueChange={v => changeStatus(v as ReadStatus)}>
            <SelectTrigger className="w-32">
              <SelectValue placeholder="Set status" />
            </SelectTrigger>
            <SelectContent>
              {READ_STATUS_OPTIONS.map(o => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={selectAll} aria-label="Select all" title={tip('Select all').title}>
            All
          </Button>
          <Button variant="outline" size="sm" onClick={clearSelection} aria-label="Clear selection" title={tip('Clear selection').title}>
            Clear
          </Button>
          {user?.permissions.canDeleteBook && (
            <Button variant="destructive" size="sm" onClick={confirmDelete} aria-label="Delete selected" title={tip('Delete selected').title}>
              Delete
            </Button>
          )}
        </div>
      )}

      <ShelfAssignerDialog
        visible={assignerOpen}
        onHide={() => setAssignerOpen(false)}
        books={selectedBooks}
        onDone={clearSelection}
      />
      {updateStatus.isPending && <div className="fixed left-0 top-0 h-0.5 w-full animate-pulse bg-primary" />}
    </div>
  );
}