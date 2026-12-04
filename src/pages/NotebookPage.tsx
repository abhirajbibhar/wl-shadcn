import { useMemo, useState } from 'react';
import { Link, useSearchParams } from '~/router/compat';
import { Button } from '../components/ui/button';
import { Calendar } from '../components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import PaperArea from '../components/PaperArea';
import { Badge } from '../components/ui/badge';
import { api } from '../api/client';
import type { Mood } from '../api/journal';
import DayBookNotes from '../components/DayBookNotes';
import PageHeader from '../components/PageHeader';
import SectionCard from '../components/SectionCard';
import { LoadingState } from '../components/States';
import TodoList from '../components/TodoList';
import { useBooks } from '../hooks/useApi';
import { useActivity, useNotebookDay, useNotebookEntry, useNotebookMonth } from '../hooks/useJournal';
import { addDays, dateKey, formatDuration, formatLongDate, monthKey, parseDateKey, todayKey } from '../utils/dates';
import { saveBlob } from '../utils/download';
import { ChevronLeft, ChevronRight, Download } from 'lucide-react';

const MOODS: { label: string; value: Mood }[] = [
  { label: 'Great', value: 'great' },
  { label: 'Good', value: 'good' },
  { label: 'Okay', value: 'okay' },
  { label: 'Low', value: 'low' }
];
const MOOD_SEVERITY = { great: 'default', good: 'secondary', okay: 'outline', low: 'destructive' } as const;

const STATUS_LABEL = { idle: '', saving: 'Saving…', saved: 'All changes saved', error: 'Could not save' } as const;

export function DayReading({ date }: { date: string }) {
  const { data: activity } = useActivity();
  const { data: books } = useBooks();
  const day = activity?.[date];
  const entries = Object.entries(day?.books ?? {});

  if (entries.length === 0) {
    return <p className="m-0 text-sm text-muted-foreground">No reading recorded for this day.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="text-sm text-muted-foreground">
        About <strong className="text-foreground">{formatDuration(day?.seconds ?? 0)}</strong> across {entries.length}{' '}
        {entries.length === 1 ? 'book' : 'books'}
      </div>
      {entries.map(([id, info]) => {
        const book = books?.find(b => String(b.id) === id);
        const delta = Math.round(info.endPct - info.startPct);
        return (
          <div key={id} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              {book ? (
                <Link to={`/book/${book.id}`} className="block truncate font-medium no-underline text-foreground">
                  {book.metadata.title ?? book.fileName}
                </Link>
              ) : (
                <span className="text-muted-foreground">Removed book</span>
              )}
              <span className="text-xs text-muted-foreground">
                {Math.round(info.startPct)}% → {Math.round(info.endPct)}%
                {info.seconds >= 60 ? ` · ${formatDuration(info.seconds)}` : ''}
              </span>
            </div>
            {delta !== 0 && <Badge variant={delta > 0 ? 'default' : 'secondary'}>{`${delta > 0 ? '+' : ''}${delta}%`}</Badge>}
          </div>
        );
      })}
    </div>
  );
}

export default function NotebookPage() {
  const [params, setParams] = useSearchParams();
  const today = todayKey();
  const requested = params.get('date');
  const date = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : today;
  const goTo = (key: string) => setParams(key === today ? {} : { date: key }, { replace: true });

  const { entry, update, status, isLoading } = useNotebookDay(date);
  const monthData = useNotebookMonth(monthKey(date));
  const previousDay = addDays(date, -1);
  const previous = useNotebookEntry(previousDay).data;
  const [downloadError, setDownloadError] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const downloadMarkdown = async () => {
    setDownloadError(false);
    try {
      await new Promise(resolve => setTimeout(resolve, 900));
      const blob = await api.blob(`/api/v1/notebook/${date}/markdown`);
      const [y, m, d] = date.split('-');
      saveBlob(blob, `${d}-${m}-${y}.md`);
    } catch {
      setDownloadError(true);
    }
  };

  const carryable = useMemo(() => {
    const existing = new Set(entry.todos.map(t => t.text.toLowerCase()));
    return (previous?.todos ?? []).filter(t => !t.done && !existing.has(t.text.toLowerCase()));
  }, [previous, entry.todos]);

  const history = useMemo(
    () => Object.values(monthData.data?.days ?? {}).sort((a, b) => b.date.localeCompare(a.date)),
    [monthData.data]
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Notebook" subtitle={formatLongDate(date)}>
        <span className="hidden min-w-32 text-right text-xs text-muted-foreground sm:inline-block" role="status" aria-live="polite">
          {STATUS_LABEL[status]}
        </span>
        <div className="flex items-center rounded-lg border bg-background p-0.5">
          <Button variant="ghost" size="icon-sm" aria-label="Previous day" onClick={() => goTo(addDays(date, -1))}>
            <ChevronLeft className="size-4" />
          </Button>
          <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm" className="tabular">{parseDateKey(date).toLocaleDateString()}</Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar mode="single" selected={parseDateKey(date)} onSelect={d => { if (d) { goTo(dateKey(d)); setCalendarOpen(false); } }} />
            </PopoverContent>
          </Popover>
          <Button variant="ghost" size="icon-sm" aria-label="Next day" onClick={() => goTo(addDays(date, 1))}>
            <ChevronRight className="size-4" />
          </Button>
        </div>
        {date !== today && <Button variant="outline" onClick={() => goTo(today)}>Today</Button>}
        <Button variant="ghost" size="icon" aria-label="Download this day as Markdown" title="Download as Markdown" onClick={() => void downloadMarkdown()}>
          <Download className="size-4" />
        </Button>
      </PageHeader>
      {downloadError && <small className="text-destructive">Nothing to download yet. Write something for this day first.</small>}

      {isLoading ? (
        <LoadingState />
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-6 lg:col-span-7">
            <SectionCard
              title="To-do"
              icon="pi-list-check"
              action={
                carryable.length > 0 ? (
                  <Button variant="ghost" size="sm" onClick={() => update({ todos: [...entry.todos, ...carryable.map(t => ({ ...t, id: `${t.id}-c`, done: false }))] })}>
                    Carry over {carryable.length}
                  </Button>
                ) : undefined
              }
            >
              <TodoList todos={entry.todos} onChange={todos => update({ todos })} idPrefix="notebook" />
            </SectionCard>

            <SectionCard title="How was my reading today?" icon="pi-face-smile">
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Mood">
                  {MOODS.map(m => {
                    const active = entry.mood === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => update({ mood: active ? null : m.value })}
                        className={`h-8 rounded-lg border px-4 text-sm transition-colors ${
                          active ? 'border-transparent bg-primary font-medium text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
                <PaperArea
                  value={entry.reflection}
                  onChange={event => update({ reflection: event.target.value })}
                  rows={5}
                  maxLength={20000}
                  placeholder="What did you read, how did it feel, what stood out?"
                  aria-label="Reading reflection"
                />
              </div>
            </SectionCard>

            <DayBookNotes date={date} entry={entry} onChange={bookNotes => update({ bookNotes })} />

            <SectionCard title="Thoughts & learnings" icon="pi-lightbulb">
              <PaperArea
                value={entry.thoughts}
                onChange={event => update({ thoughts: event.target.value })}
                rows={5}
                maxLength={20000}
                placeholder="Ideas, questions, things to remember…"
                aria-label="Thoughts and learnings"
              />
            </SectionCard>
          </div>

          <div className="flex flex-col gap-6 lg:sticky lg:top-0 lg:col-span-5">
            <SectionCard title={date === today ? 'Today’s reading progress' : 'Reading that day'} icon="pi-chart-line">
              <DayReading date={date} />
            </SectionCard>

            <SectionCard title="This month" icon="pi-calendar">
              {history.length === 0 ? (
                <p className="m-0 text-sm text-muted-foreground">No entries yet this month.</p>
              ) : (
                <div className="flex flex-col">
                  {history.map(day => (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => goTo(day.date)}
                      aria-current={day.date === date ? 'date' : undefined}
                      className={`flex items-center justify-between gap-2 rounded-md px-3 py-2 text-left transition-colors hover:bg-accent ${day.date === date ? 'bg-accent font-medium' : 'bg-transparent'}`}
                    >
                      <span className="text-sm font-medium">
                        {parseDateKey(day.date).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {day.todos > 0 && `${day.done}/${day.todos} done`}
                        {day.mood && <Badge variant="secondary">{day.mood}</Badge>}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      )}

    </div>
  );
}