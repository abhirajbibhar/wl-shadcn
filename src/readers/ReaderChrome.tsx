import type { ReactNode } from 'react';
import { Button } from '../components/ui/button';
import { PiIcon } from '../components/States';
import { tip } from '../utils/tooltip';
import { ArrowLeft, Loader2 } from 'lucide-react';

export function ReaderRoot({ children }: { children: ReactNode }) {
  return (
    <div className="fixed top-0 left-0 flex h-full w-full flex-col z-50 bg-background text-foreground">
      {children}
    </div>
  );
}

export function ReaderBody({ children }: { children: ReactNode }) {
  return <div className="relative flex min-h-0 flex-1 overflow-hidden">{children}</div>;
}

export function ReaderOverlay({ children }: { children: ReactNode }) {
  return (
    <div className="absolute top-0 left-0 flex h-full w-full flex-col items-center justify-center gap-3 p-4 text-center text-muted-foreground">
      {children}
    </div>
  );
}

export function ReaderLoading({ label }: { label: string }) {
  return (
    <ReaderOverlay>
      <Loader2 className="h-8 w-8 animate-spin" />
      <span>{label}</span>
    </ReaderOverlay>
  );
}

export function ReaderMessage({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <ReaderOverlay>
      <h2 className="m-0 text-xl text-foreground">{title}</h2>
      {children}
    </ReaderOverlay>
  );
}

export function ReaderIconButton({
  icon,
  title,
  onClick,
  active = false,
  disabled = false
}: {
  icon: string;
  title: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  tooltipPosition?: 'top' | 'bottom';
}) {
  return (
    <Button
      type="button"
      variant={active ? 'default' : 'ghost'}
      size="icon"
      aria-label={title}
      title={title}
      disabled={disabled}
      onClick={onClick}
    >
      <PiIcon name={icon} className="h-4 w-4" />
    </Button>
  );
}

export function ReaderHeader({
  title,
  subtitle,
  onBack,
  actions
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  actions?: ReactNode;
}) {
  return (
    <div className="flex shrink-0 flex-nowrap items-center justify-between gap-2 border-b bg-card px-2 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <ReaderIconButton icon="pi-arrow-left" title="Back" onClick={onBack} />
        <span className="max-w-[45vw] truncate font-heading font-semibold" title={title}>
          {title}
        </span>
        {subtitle ? (
          <span className="max-w-[30vw] truncate text-sm text-muted-foreground" title={subtitle}>
            {subtitle}
          </span>
        ) : null}
      </div>
      <div className="flex items-center gap-1">{actions}</div>
    </div>
  );
}

export function ReaderFooter({ children }: { children: ReactNode }) {
  return (
    <footer className="flex shrink-0 items-center gap-3 border-t border-border bg-card px-3 py-2">
      {children}
    </footer>
  );
}

export function ReaderSetting({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

export function isFromDrawer(event: KeyboardEvent): boolean {
  return event.target instanceof Element && event.target.closest('[role="dialog"], [data-slot="sheet-content"], .p-sidebar, .p-dialog') !== null;
}