import { Link } from '~/router/compat';
import { Skeleton } from './ui/skeleton';
import { useNotebookDay } from '../hooks/useJournal';
import { todayKey } from '../utils/dates';
import SectionCard from './SectionCard';
import TodoList from './TodoList';

/** Today's to-dos from the notebook, editable right from the dashboard. */
export default function TodayPlanCard() {
  const today = todayKey();
  const { entry, update, status, isLoading } = useNotebookDay(today);

  return (
    <SectionCard
      title="Today’s plan"
      icon="pi-list-check"
      action={
        <Link to="/notebook" className="whitespace-nowrap text-sm text-primary hover:underline">
          Open notebook
        </Link>
      }
    >
      {isLoading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-[70%]" />
        </div>
      ) : (
        <>
          <TodoList todos={entry.todos} onChange={todos => update({ todos })} idPrefix="plan" />
          {status === 'error' && <small className="mt-2 block text-destructive">Could not save. Check your connection.</small>}
        </>
      )}
    </SectionCard>
  );
}
