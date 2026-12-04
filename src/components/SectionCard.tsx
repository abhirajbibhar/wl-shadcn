import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader } from './ui/card';
import { PiIcon } from './States';

export default function SectionCard({
  title,
  icon,
  action,
  children,
  className
}: {
  title: string;
  icon?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className="flex items-center justify-between gap-2">
        <h3 className="m-0 flex min-w-0 items-center gap-2 text-[0.95rem] font-semibold">
          {icon && <PiIcon name={icon} className="size-4 shrink-0 text-muted-foreground" />}
          <span className="truncate">{title}</span>
        </h3>
        {action}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
