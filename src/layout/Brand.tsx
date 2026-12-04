import { TOPBAR_HEIGHT } from './constants';

export default function Brand({ title, compact = false }: { title: string; compact?: boolean }) {
  return (
    <div
      className={`flex shrink-0 items-center gap-2.5 border-b border-sidebar-border ${
        compact ? 'justify-center' : 'px-4'
      }`}
      style={{ height: TOPBAR_HEIGHT }}
    >
      <img src="/favicon.svg" alt={compact ? title : ''} width={28} height={28} className="shrink-0" />
      {!compact && (
        <span className="truncate font-heading text-lg font-semibold tracking-tight">{title}</span>
      )}
    </div>
  );
}
