import { useMemo, useState } from 'react';
import { Link } from '~/router/compat';
import { Calendar } from '../components/ui/calendar';
import { Badge } from '../components/ui/badge';
import PageHeader from '../components/PageHeader';
import SectionCard from '../components/SectionCard';
import StreakCard, { Stat } from '../components/StreakCard';
import { useBooks } from '../hooks/useApi';
import { useActivity, useNotebookEntry } from '../hooks/useJournal';
import { DayReading } from './NotebookPage';
import { dateKey, formatDuration, formatLongDate, monthKey, parseDateKey, todayKey } from '../utils/dates';
import { computeStreaks, isReadDay } from '../utils/streak';

const pad = (n: number) => String(n).padStart(2, '0');

export default function StreakPage() {
  const today = todayKey();
  const { data: activity } = useActivity();
  const [selected, setSelected] = useState(today);
  const [viewMonth, setViewMonth] = useState<Date>(parseDateKey(today));

  const days = activity ?? {};
  const stats = useMemo(() => computeStreaks(days, today), [days, today]);
  const monthStats = useMemo(() => {
    const prefix = `${viewMonth.getFullYear()}-${pad(viewMonth.getMonth() + 1)}`;
    const keys = Object.keys(days).filter(k => k.startsWith(prefix));
    return {
      readDays: keys.filter(k => isReadDay(days[k])).length,
      seconds: keys.reduce((sum, k) => sum + days[k].seconds, 0)
    };
  }, [days, viewMonth]);

  const { data: books } = useBooks();
  const todaySeconds = days[today]?.seconds ?? 0;
  const todayBooks = Object.keys(days[today]?.books ?? {}).length;
  const readingNow = (books ?? []).filter(b => b.readStatus === 'READING' || b.readStatus === 'RE_READING').length;

  const notebook = useNotebookEntry(selected).data;
  const todosDone = notebook?.todos.filter(t => t.done).length ?? 0;

  const readModifiers = useMemo(() => {
    const set = new Set<string>();
    Object.keys(days).forEach(k => { if (isReadDay(days[k])) set.add(k); });
    return set;
  }, [days]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Reading streak" subtitle="Your reading habit, day by day" />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-5">
          <SectionCard title="Calendar" icon="pi-calendar">
            <Calendar
              mode="single"
              selected={parseDateKey(selected)}
              onSelect={d => d && setSelected(dateKey(d))}
              month={viewMonth}
              onMonthChange={setViewMonth}
              disabled={{ after: new Date() }}
              modifiers={{ read: (date) => readModifiers.has(dateKey(date)) }}
              modifiersClassNames={{ read: 'bg-gilt text-gilt-foreground rounded-full' }}
              className="mx-auto [--cell-size:--spacing(10)]"
            />
            <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-block size-2 rounded-full bg-gilt" />
              Days you read
            </p>
          </SectionCard>
          <StreakCard />
        </div>

        <div className="flex flex-col gap-6 lg:col-span-7">
          <SectionCard title="Today" icon="pi-sun">
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Read today" value={formatDuration(todaySeconds)} icon="pi-clock" />
              <Stat label="Books today" value={todayBooks} icon="pi-book" />
              <Stat label="Reading now" value={readingNow} icon="pi-bookmark" />
            </div>
          </SectionCard>

          <SectionCard title="This month" icon="pi-chart-bar">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Current" value={`${stats.current}d`} icon="pi-bolt" />
              <Stat label="Longest" value={`${stats.longest}d`} icon="pi-trophy" />
              <Stat label="Days read" value={monthStats.readDays} icon="pi-check-circle" />
              <Stat label="Time" value={formatDuration(monthStats.seconds)} icon="pi-clock" />
            </div>
          </SectionCard>

          <SectionCard title={formatLongDate(selected)} icon="pi-book">
            <h4 className="mb-2 mt-0 text-sm font-semibold">What I read</h4>
            <DayReading date={selected} />

            <h4 className="mb-2 mt-5 text-sm font-semibold">From my notebook</h4>
            {notebook && (notebook.reflection || notebook.todos.length > 0 || notebook.mood || notebook.bookNotes.some(n => n.text.trim())) ? (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {notebook.mood && <Badge variant="secondary">{notebook.mood}</Badge>}
                  {notebook.todos.length > 0 && (
                    <span className="text-muted-foreground">
                      {todosDone}/{notebook.todos.length} to-dos done
                    </span>
                  )}
                </div>
                {notebook.reflection && (
                  <p className="m-0 leading-relaxed whitespace-pre-wrap break-words">{notebook.reflection}</p>
                )}
                {notebook.bookNotes
                  .filter(n => n.text.trim())
                  .map(n => (
                    <div key={n.bookId} className="text-sm leading-relaxed break-words">
                      <Link to={`/book/${n.bookId}`} className="font-medium text-primary no-underline">
                        {n.title}
                      </Link>
                      <span className="block whitespace-pre-wrap text-muted-foreground">{n.text}</span>
                    </div>
                  ))}
              </div>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">Nothing written for this day.</p>
            )}
            <Link to={selected === today ? '/notebook' : `/notebook?date=${selected}`} className="mt-3 inline-block text-sm text-primary no-underline">
              Open this day in the notebook
            </Link>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}