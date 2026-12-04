import { useEffect, useMemo, useRef, useState } from 'react';
import { BookmarkPlus, Crown, Eye, EyeOff, LocateFixed, MessageSquare, MoreVertical, Highlighter, Trash2, UserMinus, Users } from 'lucide-react';
import type { PresenceEntry, Room, RoomAnnotation, RoomComment, RoomMember } from '../../api/rooms';
import { useRoomAnnotations, useRoomComments, useRoomMutations } from '../../hooks/useRooms';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { LoadingState } from '../States';
import { describeKind } from '../../readers/roomSyncCore';
import { CommentItem, Composer, timeAgo } from './Comments';
import { PresenceAvatar } from './RoomPeople';
import PersonAvatar from '../PersonAvatar';

interface PanelProps {
  room: Room;
  presence: Map<number, PresenceEntry>;
  myUserId: number;
  /** The page the reader is on right now (for "attach to this page"). */
  currentPage: number;
  onJump: (page: number) => void;
  following: number | null;
  onFollow: (userId: number | null) => void;
}

/* ------------------------------- highlights ------------------------------- */

function HighlightCard({
  a,
  thread,
  room,
  myUserId,
  onJump
}: {
  a: RoomAnnotation;
  thread: RoomComment[];
  room: Room;
  myUserId: number;
  onJump: (page: number) => void;
}) {
  const m = useRoomMutations(room.id);
  const [replying, setReplying] = useState<RoomComment | null>(null);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const isOwner = room.role === 'owner';
  const mine = a.userId === myUserId;
  const hasQuote = a.quote.trim().length > 0;
  const showThread = open || thread.length > 0;

  return (
    <article className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10" data-annotation-id={a.id}>
      <header className="flex items-center gap-2 text-xs">
        <PersonAvatar name={a.authorName} size="sm" />
        <div className="min-w-0 flex-1">
          <span className="text-sm font-medium">{mine ? 'You' : a.authorName}</span>
          <span className="ml-2 text-muted-foreground">{timeAgo(a.createdAt)}</span>
        </div>
        <button type="button" onClick={() => onJump(a.page)} className="flex items-center gap-1 rounded-md bg-accent px-2 py-1 font-medium text-accent-foreground hover:bg-accent/70" title={`Go to page ${a.page}`}>
          <LocateFixed className="size-3" /> p. {a.page}
        </button>
      </header>

      {hasQuote ? (
        <div>
          <blockquote
            className={`m-0 break-words border-l-[3px] pl-3 font-heading text-[0.95rem] italic leading-relaxed ${expanded ? '' : 'line-clamp-6'}`}
            style={{ borderColor: a.color ?? 'var(--gilt)' }}
          >
            &ldquo;{a.quote}&rdquo;
          </blockquote>
          {a.quote.length > 280 && (
            <button type="button" onClick={() => setExpanded(v => !v)} aria-expanded={expanded} className="mt-1 pl-3 text-xs font-medium text-primary hover:underline">
              {expanded ? 'Show less' : 'Show more'}
            </button>
          )}
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">Added a {describeKind(a.kind)} on page {a.page}.</p>
      )}

      {showThread && (
        <div className="flex flex-col gap-3 border-t pt-3">
          {thread.map(c => (
            <CommentItem
              key={c.id}
              comment={c}
              myUserId={myUserId}
              isOwner={isOwner}
              onReply={setReplying}
              onEdit={(id, body) => m.editComment.mutateAsync({ id, body })}
              onDelete={id => m.deleteComment.mutate(id)}
            />
          ))}
          <Composer
            placeholder="Reply…"
            replyingTo={replying}
            onCancelReply={() => setReplying(null)}
            busy={m.addComment.isPending}
            onSend={async body => {
              await m.addComment.mutateAsync({ body, annotationId: a.id, replyTo: replying?.id ?? null });
              setReplying(null);
            }}
          />
        </div>
      )}

      <footer className="flex items-center gap-1 text-muted-foreground">
        {!showThread && (
          <Button variant="ghost" size="xs" onClick={() => setOpen(true)}>
            <MessageSquare className="size-3" /> Reply
          </Button>
        )}
        <Button variant="ghost" size="xs" onClick={() => m.saveNote.mutate(a.id)} title="Copy this into your own notes">
          <BookmarkPlus className="size-3" /> Save to my notes
        </Button>
        {(mine || isOwner) && (
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto hover:text-destructive"
            onClick={() => {
              if (window.confirm('Remove this highlight and its discussion for everyone?')) m.deleteAnnotation.mutate(a.id);
            }}
          >
            <Trash2 className="size-3" /> Remove
          </Button>
        )}
      </footer>
    </article>
  );
}

function HighlightsTab({ room, myUserId, onJump }: Pick<PanelProps, 'room' | 'myUserId' | 'onJump'>) {
  const { data: annotations, isLoading } = useRoomAnnotations(room.id);
  const { data: comments } = useRoomComments(room.id);
  const [who, setWho] = useState<'all' | 'mine'>('all');

  const byAnnotation = useMemo(() => {
    const map = new Map<string, RoomComment[]>();
    for (const c of comments ?? []) if (c.annotationId) map.set(c.annotationId, [...(map.get(c.annotationId) ?? []), c]);
    return map;
  }, [comments]);

  const shown = useMemo(
    () => [...(annotations ?? [])].filter(a => who === 'all' || a.userId === myUserId).sort((x, y) => x.page - y.page || x.createdAt.localeCompare(y.createdAt)),
    [annotations, who, myUserId]
  );

  if (isLoading) return <LoadingState />;
  if (!annotations || annotations.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
        <span className="flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Highlighter className="size-5" /></span>
        <p className="m-0 font-heading text-lg leading-snug text-foreground/80">Nothing highlighted yet</p>
        <p className="m-0 max-w-xs text-sm text-muted-foreground">Select a passage in the book and mark it. Everyone in the room sees it right away, and can reply.</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{shown.length} shared {shown.length === 1 ? 'mark' : 'marks'}</span>
        <div className="flex gap-1">
          {(['all', 'mine'] as const).map(w => (
            <Button key={w} size="xs" variant={who === w ? 'secondary' : 'ghost'} onClick={() => setWho(w)} aria-pressed={who === w}>
              {w === 'all' ? 'Everyone' : 'Mine'}
            </Button>
          ))}
        </div>
      </div>
      {shown.map(a => (
        <HighlightCard key={a.id} a={a} thread={byAnnotation.get(a.id) ?? []} room={room} myUserId={myUserId} onJump={onJump} />
      ))}
    </div>
  );
}

/* ---------------------------------- chat ---------------------------------- */

function ChatTab({ room, myUserId, currentPage, onJump }: Pick<PanelProps, 'room' | 'myUserId' | 'currentPage' | 'onJump'>) {
  const { data: comments, isLoading } = useRoomComments(room.id);
  const m = useRoomMutations(room.id);
  const [replying, setReplying] = useState<RoomComment | null>(null);
  const [attach, setAttach] = useState(false);
  const list = useMemo(() => (comments ?? []).filter(c => !c.annotationId), [comments]);
  const endRef = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // Stay at the bottom as messages arrive, unless the reader has scrolled up to read.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) endRef.current?.scrollIntoView({ block: 'end' });
  }, [list.length]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [isLoading]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto p-4">
        {isLoading ? (
          <LoadingState />
        ) : list.length === 0 ? (
          <p className="m-0 py-10 text-center text-sm text-muted-foreground">No messages yet. Say hello, or tell the others where you have got to.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {list.map(c => (
              <CommentItem
                key={c.id}
                comment={c}
                myUserId={myUserId}
                isOwner={room.role === 'owner'}
                onReply={setReplying}
                onEdit={(id, body) => m.editComment.mutateAsync({ id, body })}
                onDelete={id => m.deleteComment.mutate(id)}
                onJumpToPage={onJump}
              />
            ))}
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="border-t p-3">
        {room.archived ? (
          <p className="m-0 text-center text-xs text-muted-foreground">This room is archived, so it is read-only.</p>
        ) : (
          <Composer
            placeholder="Message the room…"
            replyingTo={replying}
            onCancelReply={() => setReplying(null)}
            busy={m.addComment.isPending}
            onSend={async body => {
              await m.addComment.mutateAsync({ body, replyTo: replying?.id ?? null, page: attach && !replying ? currentPage : null });
              setReplying(null);
              setAttach(false);
            }}
            extra={
              !replying && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" checked={attach} onChange={e => setAttach(e.target.checked)} className="accent-[var(--primary)]" />
                  Attach to page {currentPage}
                </label>
              )
            }
          />
        )}
      </div>
    </div>
  );
}

/* --------------------------------- readers --------------------------------- */

function ReaderRow({
  m,
  live,
  room,
  isMe,
  following,
  onFollow,
  onJump
}: {
  m: RoomMember;
  live: PresenceEntry | undefined;
  room: Room;
  isMe: boolean;
  following: boolean;
  onFollow: (id: number | null) => void;
  onJump: (page: number) => void;
}) {
  const actions = useRoomMutations(room.id);
  const online = live?.online ?? m.online;
  const page = live?.page ?? m.page;
  const pct = live?.percentage ?? m.percentage;
  const iAmOwner = room.role === 'owner';

  return (
    <li className="flex flex-col gap-2 rounded-xl bg-card p-3 ring-1 ring-foreground/10">
      <div className="flex items-center gap-3">
        <PresenceAvatar name={m.name} online={online} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate font-medium">{isMe ? 'You' : m.name}</span>
            {m.role === 'owner' && <Badge variant="secondary"><Crown className="size-3" /> Owner</Badge>}
            {m.isGuest && <Badge variant="outline">Guest</Badge>}
          </div>
          <p className="m-0 text-xs text-muted-foreground">{online ? (page ? `Reading page ${page}` : 'Here now') : page ? `Last on page ${page}` : 'Not started'}</p>
        </div>
        {iAmOwner && !isMe && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Manage ${m.name}`}><MoreVertical className="size-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => window.confirm(`Make ${m.name} the owner? You will become a regular member.`) && actions.transfer.mutate(m.userId)}>
                <Crown className="mr-2 size-4" /> Make owner
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive" onClick={() => window.confirm(`Remove ${m.name} from this room?`) && actions.removeMember.mutate(m.userId)}>
                <UserMinus className="mr-2 size-4" /> Remove from room
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {pct !== null && pct !== undefined && (
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${m.name} has read ${Math.round(pct)}%`}>
          <div className="h-full rounded-full bg-gilt" style={{ width: `${pct}%` }} />
        </div>
      )}
      {!isMe && page && (
        <div className="flex gap-1">
          <Button variant="ghost" size="xs" onClick={() => onJump(page)}><LocateFixed className="size-3" /> Go to page {page}</Button>
          {online && (
            <Button variant={following ? 'secondary' : 'ghost'} size="xs" aria-pressed={following} onClick={() => onFollow(following ? null : m.userId)} title="Your view will follow theirs as they turn pages">
              {following ? <EyeOff className="size-3" /> : <Eye className="size-3" />} {following ? 'Stop following' : 'Follow'}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function ReadersTab({ room, presence, myUserId, following, onFollow, onJump }: Pick<PanelProps, 'room' | 'presence' | 'myUserId' | 'following' | 'onFollow' | 'onJump'>) {
  const ordered = useMemo(
    () => [...room.members].sort((a, b) => Number(b.userId === myUserId) - Number(a.userId === myUserId) || Number(presence.get(b.userId)?.online ?? b.online) - Number(presence.get(a.userId)?.online ?? a.online)),
    [room.members, presence, myUserId]
  );
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-4">
      {ordered.map(m => (
        <ReaderRow key={m.userId} m={m} live={presence.get(m.userId)} room={room} isMe={m.userId === myUserId} following={following === m.userId} onFollow={onFollow} onJump={onJump} />
      ))}
    </ul>
  );
}

/* ---------------------------------- panel ---------------------------------- */

export default function RoomPanel(props: PanelProps) {
  const { room, presence } = props;
  const { data: annotations } = useRoomAnnotations(room.id);
  const online = room.members.filter(m => presence.get(m.userId)?.online ?? m.online).length;

  return (
    <Tabs defaultValue="highlights" className="flex h-full min-h-0 flex-col gap-0">
      <div className="border-b p-2">
        <TabsList className="w-full">
          <TabsTrigger value="highlights" className="flex-1 px-2"><Highlighter className="size-4" /> Highlights{annotations?.length ? <span className="tabular hidden text-xs text-muted-foreground sm:inline">{annotations.length}</span> : null}</TabsTrigger>
          <TabsTrigger value="chat" className="flex-1 px-2"><MessageSquare className="size-4" /> Chat</TabsTrigger>
          <TabsTrigger value="readers" className="flex-1 px-2"><Users className="size-4" /> Readers<span className="tabular hidden text-xs text-muted-foreground sm:inline">{online}/{room.members.length}</span></TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="highlights" className="m-0 min-h-0 flex-1 overflow-y-auto"><HighlightsTab room={room} myUserId={props.myUserId} onJump={props.onJump} /></TabsContent>
      <TabsContent value="chat" className="m-0 flex min-h-0 flex-1 flex-col"><ChatTab room={room} myUserId={props.myUserId} currentPage={props.currentPage} onJump={props.onJump} /></TabsContent>
      <TabsContent value="readers" className="m-0 min-h-0 flex-1 overflow-y-auto"><ReadersTab {...props} /></TabsContent>
    </Tabs>
  );
}
