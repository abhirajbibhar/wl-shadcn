import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from '~/router/compat';
import { Button } from '../components/ui/button';
import { bookProgressPercent, coverUrl } from '../api/types';
import type { Book } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import BookCard, { CoverPlaceholder } from '../components/BookCard';
import BookRow from '../components/BookRow';
import QuoteCard from '../components/QuoteCard';
import { EmptyState, LoadingState } from '../components/States';
import StreakCard from '../components/StreakCard';
import TodayPlanCard from '../components/TodayPlanCard';
import { useBooks } from '../hooks/useApi';
import { useActivity } from '../hooks/useJournal';
import { formatLongDate, greeting, todayKey } from '../utils/dates';
import { computeStreaks } from '../utils/streak';

/** "2 hours ago", "yesterday", "3 weeks ago": how long since the reader last opened a book. */
function timeSince(iso?: string): string | null {
  if (!iso) return null;
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60]
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}

function Section({
  title,
  to,
  linkLabel,
  children
}: {
  title: string;
  to?: string;
  linkLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="m-0 text-xl font-semibold">{title}</h2>
        {to && (
          <Link to={to} className="whitespace-nowrap text-sm text-primary hover:underline">
            {linkLabel}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** The book you were last reading, large, with one click back into it. */
function ResumeHero({ book }: { book: Book }) {
  const navigate = useNavigate();
  const [coverFailed, setCoverFailed] = useState(false);
  const title = book.metadata.title ?? book.fileName;
  const author = book.metadata.authors?.join(', ');
  const progress = bookProgressPercent(book);
  const cover = coverUrl(book);
  const page = book.pdfProgress?.page;
  const pageCount = book.metadata.pageCount;
  const since = timeSince(book.lastReadTime);

  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-5 rounded-xl bg-card p-5 ring-1 ring-foreground/10 sm:grid-cols-[9rem_1fr] sm:gap-6 sm:p-6 md:grid-cols-[11rem_1fr]">
      <button
        type="button"
        onClick={() => navigate(`/book/${book.id}`)}
        aria-label={`Open details for ${title}`}
        className="cover-hinge book-shadow block self-start overflow-hidden rounded-[4px_9px_9px_4px] bg-secondary"
        style={{ aspectRatio: '2 / 3' }}
      >
        {cover && !coverFailed ? (
          <img src={cover} alt="" className="block h-full w-full object-cover" onError={() => setCoverFailed(true)} />
        ) : (
          <CoverPlaceholder label={title} />
        )}
      </button>

      <div className="flex min-w-0 flex-col justify-center gap-4">
        <div className="min-w-0">
          <h2 className="m-0 break-words text-2xl font-semibold leading-tight sm:text-3xl md:text-4xl">{title}</h2>
          {author && <p className="m-0 mt-1.5 text-base text-muted-foreground">{author}</p>}
        </div>

        <div className="max-w-md">
          <div
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={progress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${progress}% read`}
          >
            <div className="h-full rounded-full bg-gilt" style={{ width: `${progress}%` }} />
          </div>
          <p className="tabular m-0 mt-2 text-sm text-muted-foreground">
            {progress}% read
            {page && pageCount ? `, page ${page} of ${pageCount}` : ''}
            {since ? `. Last opened ${since}.` : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={() => navigate(`/read/${book.id}`)}>
            Resume reading
          </Button>
          <Button size="lg" variant="outline" onClick={() => navigate(`/book/${book.id}`)}>
            Book details
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data: books, isLoading } = useBooks();
  const { data: activity } = useActivity();
  const today = todayKey();

  const stats = useMemo(() => computeStreaks(activity ?? {}, today), [activity, today]);

  const continueReading = useMemo(
    () =>
      (books ?? [])
        .filter(b => b.lastReadTime && b.readStatus !== 'READ' && bookProgressPercent(b) > 0 && bookProgressPercent(b) < 100)
        .sort((a, b) => (b.lastReadTime ?? '').localeCompare(a.lastReadTime ?? ''))
        .slice(0, 10),
    [books]
  );
  const recentlyAdded = useMemo(
    () => [...(books ?? [])].sort((a, b) => b.addedOn.localeCompare(a.addedOn)).slice(0, 12),
    [books]
  );

  const name = (user?.name || user?.username || '').split(' ')[0];
  const [current, ...alsoReading] = continueReading;

  // A guest was invited to a room and has no library: their home is the rooms page.
  if (user?.isGuest) return <Navigate to="/rooms" replace />;

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="m-0 text-3xl font-semibold leading-tight md:text-4xl">
          {greeting(new Date().getHours())}
          {name ? `, ${name}` : ''}
        </h1>
        <p className="m-0 mt-2 text-muted-foreground">
          {formatLongDate(today)}.{' '}
          {stats.readToday
            ? 'You have read today. Keep it going.'
            : stats.current > 0
              ? 'A few pages today keeps your streak alive.'
              : 'A few pages today is a great place to begin.'}
        </p>
      </header>

      <QuoteCard />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-8 lg:col-span-8">
          {isLoading ? (
            <LoadingState />
          ) : current ? (
            <ResumeHero book={current} />
          ) : (
            <div className="rounded-xl bg-card p-6 ring-1 ring-foreground/10">
              <h2 className="m-0 text-2xl font-semibold">Nothing in progress</h2>
              <p className="m-0 mt-2 max-w-md text-muted-foreground">
                Open a book from your library and it will wait for you here, at the page you stopped on.
              </p>
              <Button className="mt-4" onClick={() => navigate('/all-books')}>
                Browse your library
              </Button>
            </div>
          )}

          {alsoReading.length > 0 && (
            <Section title="Also in progress">
              <BookRow>
                {alsoReading.map(book => (
                  <BookCard key={book.id} book={book} selected={false} selectionEnabled={false} />
                ))}
              </BookRow>
            </Section>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-6 lg:col-span-4">
          <TodayPlanCard />
          <StreakCard />
        </div>
      </div>

      <Section title="Recently added" to="/all-books" linkLabel="All books">
        {isLoading ? (
          <LoadingState />
        ) : recentlyAdded.length === 0 ? (
          <EmptyState icon="pi-upload" message="Upload your first book to see it here." />
        ) : (
          <BookRow>
            {recentlyAdded.map(book => (
              <BookCard key={book.id} book={book} selected={false} selectionEnabled={false} />
            ))}
          </BookRow>
        )}
      </Section>

    </div>
  );
}
