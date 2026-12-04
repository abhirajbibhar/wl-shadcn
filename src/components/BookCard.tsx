import { useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from '~/router/compat';
import { Checkbox } from './ui/checkbox';
import { Skeleton } from './ui/skeleton';
import { Badge } from './ui/badge';
import { BookOpen, Check } from 'lucide-react';
import { bookProgressPercent, coverUrl } from '../api/types';
import type { Book } from '../api/types';
import { READ_STATUS_ICONS, READ_STATUS_LABELS } from '../utils/format';

const COVER_RATIO: CSSProperties = {
  aspectRatio: '2 / 3',
  userSelect: 'none',
  WebkitTouchCallout: 'none'
};
const LONG_PRESS_MS = 500;
const isTouchDevice = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
const TWO_LINES: CSSProperties = {
  display: '-webkit-box',
  WebkitLineClamp: 2,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden'
};

export function CoverPlaceholder({ label, icon }: { label?: string; icon?: string }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-secondary p-4 text-center text-muted-foreground">
      <BookOpen className="size-8 opacity-60" strokeWidth={1.5} />
      {label && <span className="font-heading text-sm font-medium leading-snug text-foreground/80">{label.slice(0, 60)}</span>}
    </div>
  );
}

export default function BookCard({
  book,
  selected,
  selectionEnabled = true,
  selectionActive = false,
  badge,
  onToggleSelect
}: {
  book: Book;
  selected: boolean;
  selectionEnabled?: boolean;
  selectionActive?: boolean;
  badge?: string;
  onToggleSelect?: (book: Book, checked: boolean) => void;
}) {
  const navigate = useNavigate();
  const [coverFailed, setCoverFailed] = useState(false);
  const title = book.metadata.title ?? book.fileName;
  const author = book.metadata.authors?.[0];
  const progress = bookProgressPercent(book);
  const cover = coverUrl(book);
  const open = () => navigate(`/book/${book.id}`);

  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const showCheck = selectionEnabled && (selected || selectionActive || hovered || focused);

  const pressTimer = useRef<number | undefined>(undefined);
  const longPressed = useRef(false);
  const startPress = () => {
    if (!selectionEnabled) return;
    longPressed.current = false;
    pressTimer.current = window.setTimeout(() => {
      longPressed.current = true;
      navigator.vibrate?.(15);
      onToggleSelect?.(book, !selected);
    }, LONG_PRESS_MS);
  };
  const cancelPress = () => window.clearTimeout(pressTimer.current);
  const handleCoverClick = () => {
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    if (selectionEnabled && selectionActive && isTouchDevice()) {
      onToggleSelect?.(book, !selected);
      return;
    }
    open();
  };

  const StatusIcon = READ_STATUS_ICONS[book.readStatus] ?? BookOpen;
  // Progress already shows on the cover, and unread books need no marker. Only
  // statuses that carry information get a mark.
  const quietStatuses = ['UNSET', 'UNREAD', 'READING', 'RE_READING'];
  const showStatus = !quietStatuses.includes(book.readStatus);
  const isRead = book.readStatus === 'READ';
  const bookType = book.primaryFile?.bookType;

  const header = (
    <div
      className={`cover-hinge book-shadow relative cursor-pointer overflow-hidden rounded-[3px_7px_7px_3px] bg-secondary transition-shadow group-hover/book:shadow-lg ${
        selected ? 'ring-2 ring-primary ring-offset-2 ring-offset-background' : ''
      }`}
      style={COVER_RATIO}
      onClick={handleCoverClick}
      onTouchStart={startPress}
      onTouchEnd={cancelPress}
      onTouchMove={cancelPress}
      onTouchCancel={cancelPress}
      onContextMenu={event => {
        if (isTouchDevice()) event.preventDefault();
      }}
      role="button"
      tabIndex={0}
      aria-label={`Open ${title}`}
      onKeyDown={event => {
        if (event.key === 'Enter') open();
      }}
    >
      {cover && !coverFailed ? (
        <img
          src={cover}
          alt={title}
          loading="lazy"
          className="block h-full w-full"
          style={{ objectFit: 'cover' }}
          onError={() => setCoverFailed(true)}
        />
      ) : (
        <CoverPlaceholder label={title} />
      )}

      {selectionEnabled && (
        <div
          className="absolute left-2 top-2 z-10 rounded-md border bg-card p-1 shadow-sm"
          style={{
            opacity: showCheck ? 1 : 0,
            pointerEvents: showCheck ? 'auto' : 'none',
            transition: 'opacity 0.15s ease'
          }}
          onClick={event => event.stopPropagation()}
          onTouchStart={event => event.stopPropagation()}
        >
          <Checkbox
            checked={selected}
            onCheckedChange={v => onToggleSelect?.(book, Boolean(v))}
            aria-label={`Select ${title}`}
          />
        </div>
      )}
      {badge && <Badge variant="secondary" className="absolute left-3 top-2 z-10 text-xs shadow-sm">{badge}</Badge>}

      {showStatus && (
        <span
          className={`absolute right-2 top-2 z-10 flex size-6 items-center justify-center rounded-full shadow-sm ${
            isRead ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground'
          }`}
          title={READ_STATUS_LABELS[book.readStatus]}
        >
          {isRead ? <Check className="size-3.5" strokeWidth={3} /> : <StatusIcon className="size-3.5" />}
          <span className="sr-only">{READ_STATUS_LABELS[book.readStatus]}</span>
        </span>
      )}
      {/* PDF is the default format and would label every cover; only surface other formats. */}
      {bookType && bookType !== 'PDF' && (
        <Badge variant="secondary" className="absolute bottom-3 left-3 z-10 text-xs shadow-sm">
          {bookType}
        </Badge>
      )}
      {progress > 0 && progress < 100 && (
        <div
          className="absolute inset-x-0 bottom-0 z-10 h-1 bg-black/30"
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${progress}% read`}
        >
          <div className="h-full bg-gilt" style={{ width: `${progress}%` }} />
        </div>
      )}
    </div>
  );

  return (
    <div
      className="group/book"
      onPointerEnter={event => event.pointerType === 'mouse' && setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      {header}
      <div className="px-0.5 pt-3">
        <div className="font-heading text-sm font-semibold leading-snug" style={TWO_LINES} title={title}>
          {title}
        </div>
        {author && (
          <div className="mt-1 truncate text-xs text-muted-foreground" title={author}>
            {author}
          </div>
        )}
      </div>
    </div>
  );
}

export function BookCardSkeleton() {
  return (
    <div>
      <Skeleton className="w-full rounded-[3px_7px_7px_3px]" style={{ aspectRatio: '2 / 3' }} />
      <Skeleton className="mt-3 h-4 w-4/5" />
      <Skeleton className="mt-2 h-3 w-3/5" />
    </div>
  );
}
