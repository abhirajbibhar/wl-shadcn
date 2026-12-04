import { useState } from 'react';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
import { Progress } from './ui/progress';
import { X, Plus } from 'lucide-react';
import type { TodoItem } from '../api/journal';

export default function TodoList({
  todos,
  onChange,
  idPrefix,
  placeholder = 'Add a to-do and press Enter'
}: {
  todos: TodoItem[];
  onChange: (todos: TodoItem[]) => void;
  idPrefix: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState('');
  const done = todos.filter(t => t.done).length;

  const add = () => {
    const text = draft.trim();
    if (!text) return;
    onChange([...todos, { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, done: false }]);
    setDraft('');
  };

  return (
    <div className="flex flex-col gap-3">
      {todos.length > 0 && (
        <div className="flex items-center gap-2">
          <Progress value={Math.round((done / todos.length) * 100)} className="flex-1 h-1.5" />
          <span className="whitespace-nowrap text-xs text-muted-foreground">
            {done}/{todos.length} done
          </span>
        </div>
      )}

      <div className="flex flex-col gap-1">
        {todos.map(todo => (
          <div key={todo.id} className="flex items-center gap-2 py-1">
            <Checkbox
              id={`${idPrefix}-${todo.id}`}
              checked={todo.done}
              onCheckedChange={v => onChange(todos.map(t => (t.id === todo.id ? { ...t, done: Boolean(v) } : t)))}
            />
            <label
              htmlFor={`${idPrefix}-${todo.id}`}
              className={`flex-1 min-w-0 cursor-pointer text-sm break-words ${todo.done ? 'line-through text-muted-foreground' : ''}`}
            >
              {todo.text}
            </label>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label={`Remove ${todo.text}`}
              onClick={() => onChange(todos.filter(t => t.id !== todo.id))}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
        {todos.length === 0 && <span className="text-sm text-muted-foreground">Nothing planned yet.</span>}
      </div>

      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
          placeholder={placeholder}
          maxLength={300}
          className="flex-1 min-w-0"
          aria-label="New to-do"
        />
        <Button onClick={add} disabled={!draft.trim()} aria-label="Add to-do" size="icon">
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}