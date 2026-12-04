import { useMemo, useState } from 'react';
import { bookCount } from '../utils/format';
import { Link } from '~/router/compat';
import CardGrid from '../components/CardGrid';
import PersonAvatar from '../components/PersonAvatar';
import PageHeader from '../components/PageHeader';
import SearchField from '../components/SearchField';
import { EmptyState, LoadingState } from '../components/States';
import { useBooks } from '../hooks/useApi';
import { deriveAuthors } from '../utils/entities';

export default function AuthorBrowserPage() {
  const { data: books, isLoading } = useBooks();
  const [search, setSearch] = useState('');

  const authors = useMemo(() => deriveAuthors(books ?? []), [books]);
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return needle ? authors.filter(entry => entry.name.toLowerCase().includes(needle)) : authors;
  }, [authors, search]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Authors" subtitle={`${visible.length} authors`}>
        <SearchField value={search} onChange={setSearch} placeholder="Search authors" />
      </PageHeader>

      {isLoading && <LoadingState />}
      {!isLoading && visible.length === 0 && (
        <EmptyState
          icon="pi-users"
          message={search ? 'No authors match your search.' : 'No authors yet. Upload books with embedded author metadata.'}
        />
      )}

      <CardGrid minWidth={240}>
        {visible.map(entry => (
          <Link
            key={entry.id}
            to={`/author/${encodeURIComponent(entry.id)}`}
            className="flex items-center gap-4 rounded-xl bg-card p-4 text-foreground no-underline ring-1 ring-foreground/10 transition-shadow hover:ring-foreground/25"
          >
            <PersonAvatar name={entry.name} />
            <div className="min-w-0">
              <div className="truncate font-heading font-semibold" title={entry.name}>{entry.name}</div>
              <div className="mt-0.5 text-sm text-muted-foreground">{bookCount(entry.books.length)}</div>
            </div>
          </Link>
        ))}
      </CardGrid>
    </div>
  );
}
