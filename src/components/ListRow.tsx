import type { ReactNode } from 'react';
import { PiIcon } from './States';

/** Responsive list row: icon/avatar + text on the left, actions on the right, wrapping on small screens. */
export default function ListRow({
  icon,
  leading,
  title,
  subtitle,
  meta,
  actions
}: {
  icon?: string;
  leading?: ReactNode;
  title: string;
  subtitle?: string;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b py-3 last:border-b-0">
      {leading ??
        (icon && (
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <PiIcon name={icon} className="size-5" />
          </span>
        ))}
      <div className="flex min-w-44 min-h-0 flex-1 flex-col gap-1">
        <span className="truncate font-medium">{title}</span>
        {subtitle && (
          <span className="text-sm text-muted-foreground" style={{ overflowWrap: 'anywhere' }}>
            {subtitle}
          </span>
        )}
        {meta && <div className="mt-1 flex flex-wrap gap-1">{meta}</div>}
      </div>
      {actions && <div className="ml-auto flex shrink-0">{actions}</div>}
    </div>
  );
}
