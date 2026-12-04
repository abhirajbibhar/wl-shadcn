import { Checkbox } from './ui/checkbox';

export default function CheckRow({
  id,
  label,
  count,
  checked,
  onChange
}: {
  id: string;
  label: string;
  count?: number;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={v => onChange(Boolean(v))} />
      <label
        htmlFor={id}
        className={`flex-1 min-w-0 cursor-pointer truncate text-xs ${checked ? 'font-semibold' : ''}`}
        title={label}
      >
        {label}
      </label>
      {count !== undefined && <span className="text-xs text-muted-foreground">{count}</span>}
    </div>
  );
}