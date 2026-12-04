import type { ReactNode } from 'react';

export interface SegmentOption<T extends string> {
  value: T;
  /** Visible text. Omit for an icon-only option. */
  label?: string;
  icon?: ReactNode;
  /** Required for icon-only options. */
  ariaLabel?: string;
}

/**
 * A single-choice toggle group. Same 32px height as buttons, inputs and selects,
 * so it lines up in any toolbar.
 */
export default function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  label
}: {
  value: T;
  onChange: (value: T) => void;
  options: SegmentOption<T>[];
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex h-8 shrink-0 items-center self-start justify-self-start rounded-lg border bg-background p-0.5">
      {options.map(option => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            aria-label={option.ariaLabel}
            title={option.ariaLabel ?? option.label}
            onClick={() => onChange(option.value)}
            className={`flex h-full items-center justify-center gap-1.5 rounded-md text-sm transition-colors ${
              option.label ? 'px-3' : 'aspect-square'
            } ${active ? 'bg-accent font-medium text-accent-foreground' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
