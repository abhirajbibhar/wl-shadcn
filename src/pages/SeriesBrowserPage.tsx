import { useMemo, useState } from 'react';
import { bookCount } from '../utils/format';
import CardGrid from '../components/CardGrid';
import HingedCover from '../components/HingedCover';
import EntityCard from '../components/EntityCard';
import PageHeader from '../components/PageHeader';
import SearchField from '../components/SearchField';
import { EmptyState, LoadingState } from '../components/States';
import { useBooks } from '../hooks/useApi';
import { deriveSeries } from '../utils/entities';

export default function SeriesBrowserPage() {
  const { data: books, isLoading } = useBooks();
  const [search, setSearch] = useState('');

  const series = useMemo(() => deriveSeries(books ?? []), [books]);
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return needle ? series.filter(entry => entry.name.toLowerCase().includes(needle)) : series;
  }, [series, search]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Series" subtitle={`${visible.length} series`}>
        <SearchField value={search} onChange={setSearch} placeholder="Search series" />
      </PageHeader>

      {isLoading && <LoadingState />}
      {!isLoading && visible.length === 0 && (
        <EmptyState
          icon="pi-objects-column"
          message={search ? 'No series match your search.' : 'No series yet. Set a series name on a book’s metadata.'}
        />
      )}

      <CardGrid minWidth={150}>
        {visible.map(entry => (
          <EntityCard
            key={entry.id}
            to={`/series/${encodeURIComponent(entry.id)}`}
            name={entry.name}
            count={bookCount(entry.books.length)}
            media={<HingedCover book={entry.books[0]} label={entry.name} stack={entry.books.length} />}
          />
        ))}
      </CardGrid>
    </div>
  );
}
