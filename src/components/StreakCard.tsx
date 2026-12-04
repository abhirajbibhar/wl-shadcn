import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { Link } from '~/router/compat';
import { useActivity } from '../hooks/useJournal';
import { parseDateKey, todayKey } from '../utils/dates';
import { computeStreaks, isReadDay, lastDays } from '../utils/streak';
import { PiIcon } from './States';
import SectionCard from './SectionCard';

export function Stat({ label, value, icon }: { label: string; value: string | number; icon?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">{label}</span>
      <span className="tabular flex items-center gap-2 font-heading text-2xl font-semibold leading-none">
        {icon && <PiIcon name={icon} className="size-[1.125rem] shrink-0 text-muted-foreground" />}
        {value}
      </span>
    </div>
  );
}

/** Streak summary plus the last seven days at a glance. */
export default function StreakCard({ className }: { className?: string }) {
  const { data: activity } = useActivity();
  const today = todayKey();
  const stats = useMemo(() => computeStreaks(activity ?? {}, today), [activity, today]);
  const week = lastDays(today, 7);

  return (
    <SectionCard
      className={className}
      title="Reading streak"
      icon="pi-bolt"
      action={
        <Link to="/streak" className="whitespace-nowrap text-sm text-primary hover:underline">
          Calendar
        </Link>
      }
    >
      <div className="mb-4 flex gap-8">
        <Stat label="Current" value={`${stats.current} ${stats.current === 1 ? 'day' : 'days'}`} />
        <Stat label="Longest" value={`${stats.longest} ${stats.longest === 1 ? 'day' : 'days'}`} />
      </div>
      <div className="flex justify-between gap-1" role="list" aria-label="Last seven days">
        {week.map(key => {
          const read = isReadDay(activity?.[key]);
          const isToday = key === today;
          return (
            <div key={key} role="listitem" className="flex flex-col items-center gap-1.5">
              <span
                className={`flex size-8 items-center justify-center rounded-full ${
                  read ? 'bg-gilt text-gilt-foreground' : 'bg-muted text-transparent'
                } ${isToday ? 'ring-2 ring-primary/40 ring-offset-2 ring-offset-card' : ''}`}
                title={`${key}${read ? ': read' : ''}`}
              >
                {read ? <Check className="size-4" strokeWidth={2.5} /> : <span className="size-4" />}
              </span>
              <span className={`text-xs ${isToday ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>
                {parseDateKey(key).toLocaleDateString(undefined, { weekday: 'narrow' })}
              </span>
            </div>
          );
        })}
      </div>
      {!stats.readToday && (
        <p className="m-0 mt-4 text-sm text-muted-foreground">
          {stats.current > 0 ? 'Read a little today to keep your streak going.' : 'Read a few pages today to start a streak.'}
        </p>
      )}
    </SectionCard>
  );
}
