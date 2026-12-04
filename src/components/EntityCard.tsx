import type { ReactNode } from 'react';
import { Link } from '~/router/compat';

/** A linked tile: media on top, name and count underneath. The media supplies its own framing. */
export default function EntityCard({
  to,
  name,
  count,
  media
}: {
  to: string;
  name: string;
  count: string;
  media: ReactNode;
}) {
  return (
    <Link to={to} className="group/entity block rounded-lg text-foreground no-underline outline-offset-4">
      {media}
      <div className="px-0.5 pt-3">
        <div className="line-clamp-2 font-heading text-sm font-semibold leading-snug" title={name}>
          {name}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">{count}</div>
      </div>
    </Link>
  );
}
