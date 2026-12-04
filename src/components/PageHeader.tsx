import type { ReactNode } from 'react';

/** Page title with an optional count line and a slot for toolbar controls. */
export default function PageHeader({
  title,
  subtitle,
  leading,
  children
}: {
  title: string;
  subtitle?: string;
  /** Optional avatar or icon shown before the title. */
  leading?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 items-center gap-4">
        {leading}
        <div className="min-w-0">
          <h1 className="m-0 text-2xl font-semibold leading-tight md:text-3xl">{title}</h1>
          {subtitle && <p className="m-0 mt-1 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
