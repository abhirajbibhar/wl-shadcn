import PersonAvatar from '../PersonAvatar';

/** An avatar with a small "online" dot. */
export function PresenceAvatar({ name, online, size = 'sm' }: { name: string; online?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className="relative inline-flex shrink-0">
      <PersonAvatar name={name} size={size} />
      {online !== undefined && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-card ${online ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`}
          title={online ? 'Online' : 'Offline'}
        >
          <span className="sr-only">{online ? 'Online' : 'Offline'}</span>
        </span>
      )}
    </span>
  );
}

/** Overlapping avatars, with "+N" for the rest. */
export function AvatarStack({ people, total, max = 4 }: { people: { userId: number; name: string }[]; total: number; max?: number }) {
  const shown = people.slice(0, max);
  const extra = total - shown.length;
  return (
    <span className="flex items-center">
      {shown.map((p, i) => (
        <span key={p.userId} className={`rounded-full ring-2 ring-card ${i > 0 ? '-ml-2' : ''}`} title={p.name}>
          <PersonAvatar name={p.name} size="sm" />
        </span>
      ))}
      {extra > 0 && (
        <span className="-ml-2 flex size-8 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground ring-2 ring-card">
          +{extra}
        </span>
      )}
    </span>
  );
}
