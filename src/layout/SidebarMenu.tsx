import { Fragment, useMemo } from 'react';
import { NavLink, useLocation, useNavigate } from '~/router/compat';
import { Separator } from '../components/ui/separator';
import { PiIcon } from '../components/States';
import { useBooks, useLibraries, useShelves } from '../hooks/useApi';
import { useActivity, useNotes } from '../hooks/useJournal';
import { useQuotes } from '../hooks/useQuotes';
import { useAuth } from '../auth/AuthContext';
import { useRoomBadge, useRooms } from '../hooks/useRooms';
import { computeStreaks } from '../utils/streak';
import { todayKey } from '../utils/dates';

interface MenuEntry {
  to: string;
  label: string;
  icon: string;
  count?: number;
  /** Something needs attention: shown as a gold pill, unlike the quiet count. */
  badge?: number;
  alsoMatches?: string[];
}

interface MenuSectionData {
  title: string;
  entries: MenuEntry[];
}

/** Shared shape for every sidebar row. The active row gets a binding-green marker on its edge. */
const RAIL_ITEM =
  'relative flex items-center rounded-lg text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60 ' +
  "before:absolute before:left-0 before:top-2 before:bottom-2 before:w-0.5 before:rounded-full before:bg-transparent before:content-['']";
const ACTIVE =
  'bg-sidebar-accent font-medium text-sidebar-accent-foreground before:bg-primary';
const IDLE = 'text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground';

const SETTINGS_ENTRY: MenuEntry = { to: '/settings', label: 'Settings', icon: 'pi pi-cog' };

const isActive = (pathname: string, entry: MenuEntry) =>
  [entry.to, ...(entry.alsoMatches ?? [])].some(
    prefix => pathname === prefix || pathname.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)
  );

export default function SidebarMenu({ collapsed = false }: { collapsed?: boolean }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { data: books } = useBooks();
  const { data: libraries } = useLibraries();
  const { data: shelves } = useShelves();
  const { data: notes } = useNotes();
  const { data: quotes } = useQuotes();
  const { data: activity } = useActivity();
  const { user } = useAuth();
  const { data: rooms } = useRooms();
  const roomBadge = useRoomBadge();

  const sections = useMemo<MenuSectionData[]>(() => {
    const all = books ?? [];
    const series = new Set(all.map(b => b.metadata.seriesName?.trim().toLowerCase()).filter(Boolean));
    const authors = new Set<string>();
    for (const book of all) {
      for (const author of book.metadata.authors ?? []) authors.add(author.toLowerCase());
    }

    const together: MenuSectionData = {
      title: 'Together',
      entries: [{ to: '/rooms', label: 'Reading rooms', icon: 'pi pi-room', count: rooms?.length ?? 0, badge: roomBadge }]
    };
    // A guest has no library of their own, only the rooms they were invited to.
    if (user?.isGuest) return [together];

    return [
      {
        title: 'Home',
        entries: [
          { to: '/dashboard', label: 'Dashboard', icon: 'pi pi-home' },
          { to: '/all-books', label: 'All Books', icon: 'pi pi-book', count: all.length },
          { to: '/series', label: 'Series', icon: 'pi pi-objects-column', count: series.size },
          { to: '/authors', label: 'Authors', icon: 'pi pi-users', count: authors.size, alsoMatches: ['/author/'] }
        ]
      },
      {
        title: 'Journal',
        entries: [
          { to: '/notes', label: 'Notes & Highlights', icon: 'pi pi-pencil', count: notes?.length ?? 0 },
          { to: '/quotes', label: 'Quotes', icon: 'pi pi-comment', count: quotes?.length ?? 0 },
          { to: '/notebook', label: 'Notebook', icon: 'pi pi-file-edit' },
          {
            to: '/streak',
            label: 'Reading Streak',
            icon: 'pi pi-bolt',
            count: computeStreaks(activity ?? {}, todayKey()).current
          }
        ]
      },
      together,
      {
        title: 'Libraries',
        entries: (libraries ?? []).map(library => ({
          to: `/library/${library.id}/books`,
          label: library.name,
          icon: typeof library.icon === 'string' && library.icon.startsWith('pi ') ? library.icon : 'pi pi-folder',
          count: all.filter(b => b.libraryId === library.id).length
        }))
      },
      {
        title: 'Shelves',
        entries: [
          {
            to: '/unshelved-books',
            label: 'Unshelved',
            icon: 'pi pi-inbox',
            count: all.filter(b => (b.shelves?.length ?? 0) === 0).length
          },
          ...(shelves ?? []).map(shelf => ({
            to: `/shelf/${shelf.id}/books`,
            label: shelf.name,
            icon: typeof shelf.icon === 'string' && shelf.icon.startsWith('pi ') ? shelf.icon : 'pi pi-bookmark',
            count: all.filter(b => b.shelves?.some(s => s.id === shelf.id)).length
          }))
        ]
      }
    ].filter(section => section.entries.length > 0);
  }, [books, libraries, shelves, notes, quotes, activity, rooms, roomBadge, user?.isGuest]);

  if (collapsed) {
    return (
      <div className="flex flex-1 flex-col items-center gap-1 py-3">
        {sections.map((section, index) => (
          <Fragment key={section.title}>
            {index > 0 && <Separator className="my-1.5 w-8" />}
            {section.entries.map(entry => {
              const active = isActive(pathname, entry);
              return (
                <button
                  key={entry.to}
                  type="button"
                  aria-label={entry.badge ? `${entry.label} (${entry.badge} new)` : entry.count ? `${entry.label} (${entry.count})` : entry.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => navigate(entry.to)}
                  title={entry.label}
                  className={`${RAIL_ITEM} size-10 justify-center ${active ? ACTIVE : IDLE}`}
                >
                  <PiIcon name={entry.icon} className="size-[1.125rem]" />
                  {!!entry.badge && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-gilt ring-2 ring-sidebar" />}
                </button>
              );
            })}
          </Fragment>
        ))}
        <div className="mt-auto">
          <button
            type="button"
            aria-label={SETTINGS_ENTRY.label}
            aria-current={isActive(pathname, SETTINGS_ENTRY) ? 'page' : undefined}
            onClick={() => navigate(SETTINGS_ENTRY.to)}
            title={SETTINGS_ENTRY.label}
            className={`${RAIL_ITEM} size-10 justify-center ${isActive(pathname, SETTINGS_ENTRY) ? ACTIVE : IDLE}`}
          >
            <PiIcon name={SETTINGS_ENTRY.icon} className="size-[1.125rem]" />
          </button>
        </div>
      </div>
    );
  }

  const renderLink = (entry: MenuEntry) => {
    const active = isActive(pathname, entry);
    return (
      <NavLink
        key={entry.to}
        to={entry.to}
        aria-current={active ? 'page' : undefined}
        className={`${RAIL_ITEM} h-9 gap-2.5 px-3 ${active ? ACTIVE : IDLE}`}
      >
        <PiIcon name={entry.icon} className="size-4 shrink-0" />
        <span className="flex-1 truncate">{entry.label}</span>
        {/* Zero is noise in a sidebar: only show a count when there is something to count. */}
        {!!entry.badge && (
          <span className="tabular rounded-md bg-gilt px-1.5 text-xs font-semibold text-gilt-foreground" title="Needs your attention">
            {entry.badge > 99 ? '99+' : entry.badge}
          </span>
        )}
        {!entry.badge && !!entry.count && (
          <span className="tabular text-xs text-muted-foreground">{entry.count}</span>
        )}
      </NavLink>
    );
  };

  return (
    <div className="flex flex-1 flex-col">
      <nav className="flex flex-1 flex-col gap-5 px-2.5 py-4" aria-label="Library">
        {sections.map(section => (
          <div key={section.title}>
            <div className="px-3 pb-1.5 text-xs font-medium text-muted-foreground">{section.title}</div>
            <div className="flex flex-col gap-0.5">{section.entries.map(renderLink)}</div>
          </div>
        ))}
      </nav>
      <div className="border-t border-sidebar-border p-2.5">{renderLink(SETTINGS_ENTRY)}</div>
    </div>
  );
}
