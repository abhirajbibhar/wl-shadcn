import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowLeft, LogOut, MessageSquare, MoreVertical, Settings, Trash2, UserPlus, X } from 'lucide-react';
import { Link, useNavigate, useParams } from '~/router/compat';
import { toast } from 'sonner';
import { roomsApi } from '../api/rooms';
import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { LoadingState } from '../components/States';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '../components/ui/sheet';
import InviteDialog from '../components/rooms/InviteDialog';
import RoomPanel from '../components/rooms/RoomPanel';
import RoomSettingsDialog from '../components/rooms/RoomSettingsDialog';
import { PresenceAvatar } from '../components/rooms/RoomPeople';
import { useRoom, useRoomMutations, useRoomStream } from '../hooks/useRooms';
import PdfReader, { type RoomReaderProps } from '../readers/PdfReader';
import type { RoomViewerHandle, RoomSyncStatus } from '../readers/roomSync';

const PRESENCE_EVERY_MS = 2000;
const MARK_READ_AFTER_MS = 1500;

export default function RoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const id = Number(roomId);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: room, isLoading, error } = useRoom(id);
  const m = useRoomMutations(id);

  const viewer = useRef<RoomViewerHandle | null>(null);
  const [following, setFollowing] = useState<number | null>(null);
  const followingRef = useRef<number | null>(null);
  followingRef.current = following;
  const [page, setPage] = useState(1);
  const [syncStatus, setSyncStatus] = useState<RoomSyncStatus>('loading');
  const [panelOpen, setPanelOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  /* ---- "you have seen this" ---- */
  const readTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const markReadSoon = useCallback(() => {
    clearTimeout(readTimer.current);
    readTimer.current = setTimeout(() => {
      if (document.visibilityState === 'visible') void roomsApi.markRead(id).catch(() => undefined);
    }, MARK_READ_AFTER_MS);
  }, [id]);
  useEffect(() => {
    markReadSoon();
    return () => clearTimeout(readTimer.current);
  }, [markReadSoon]);

  /* ---- live events ---- */
  const onEvent = useCallback(
    (type: string, payload: unknown) => {
      if (type.startsWith('annotation.')) viewer.current?.applyRemote(type, payload);
      if (type === 'presence') {
        const p = payload as { userId: number; online: boolean; page: number | null };
        // Following someone: turn the page when they do.
        if (followingRef.current === p.userId) {
          if (!p.online) setFollowing(null);
          else if (p.page) viewer.current?.scrollToPage(p.page);
        }
      }
      if (type === 'annotation.created' || type === 'comment.created') markReadSoon();
    },
    [markReadSoon]
  );
  const { status, presence } = useRoomStream(id, room?.lastEventId, user?.id, onEvent);

  /* ---- tell the others where I am (throttled) ---- */
  const lastSent = useRef(0);
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sendPresence = useCallback(
    (p: number, total: number) => {
      const send = () => {
        lastSent.current = Date.now();
        void roomsApi.presence(id, p, total).catch(() => undefined);
      };
      clearTimeout(pending.current);
      const wait = PRESENCE_EVERY_MS - (Date.now() - lastSent.current);
      if (wait <= 0) send();
      else pending.current = setTimeout(send, wait); // trailing: the latest page always gets through
    },
    [id]
  );
  useEffect(() => () => clearTimeout(pending.current), []);

  const readerProps = useMemo<RoomReaderProps | undefined>(
    () =>
      user
        ? {
            roomId: id,
            userId: user.id,
            onPage: (p, total) => {
              setPage(p);
              sendPresence(p, total);
            },
            onHandle: h => {
              viewer.current = h;
            },
            onStatus: setSyncStatus
          }
        : undefined,
    [id, user, sendPresence]
  );

  const jump = useCallback((p: number) => {
    viewer.current?.scrollToPage(p);
    setPanelOpen(false);
  }, []);

  /* ---- loading / errors ---- */
  if (isLoading || !user) return <LoadingState label="Opening room…" />;
  if (error || !room) {
    const missing = error instanceof ApiError && error.status === 404;
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="m-0 font-heading text-lg">{missing ? 'This room is not available' : 'Could not open the room'}</p>
        <p className="m-0 max-w-sm text-sm text-muted-foreground">{missing ? 'It may have been deleted, or you are no longer a member.' : (error as Error | null)?.message}</p>
        <Button onClick={() => navigate('/rooms')}>Back to your rooms</Button>
      </div>
    );
  }

  const isOwner = room.role === 'owner';
  const onlineMembers = room.members.filter(mem => presence.get(mem.userId)?.online ?? mem.online);
  const followed = following ? room.members.find(mem => mem.userId === following) : undefined;
  const title = room.book.metadata.title ?? room.book.fileName;

  const panel = (
    <RoomPanel room={room} presence={presence} myUserId={user.id} currentPage={page} onJump={jump} following={following} onFollow={setFollowing} />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* header */}
      <div className="flex shrink-0 items-center gap-3 border-b bg-card px-3 py-2 md:px-4">
        <Button asChild variant="ghost" size="icon" aria-label="Back to reading rooms">
          <Link to="/rooms"><ArrowLeft className="size-4" /></Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="m-0 truncate font-heading text-base font-semibold leading-tight">{room.name}</h1>
          <p className="m-0 truncate text-xs text-muted-foreground">{title}</p>
        </div>

        <div className="hidden items-center gap-1 sm:flex" aria-label="Readers in this room">
          {onlineMembers.slice(0, 5).map(mem => <PresenceAvatar key={mem.userId} name={mem.name} online />)}
          <span className="ml-1 text-xs text-muted-foreground">
            {status === 'live' ? `${onlineMembers.length} here` : status === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
          </span>
        </div>
        {room.archived && <Badge variant="outline">Archived</Badge>}

        {room.canInvite && !room.archived && (
          <Button onClick={() => setInviteOpen(true)}><UserPlus className="size-4" /> <span className="hidden sm:inline">Invite</span></Button>
        )}
        <Button variant="outline" className="lg:hidden" onClick={() => setPanelOpen(true)} aria-label="Open discussion">
          <MessageSquare className="size-4" />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Room menu"><MoreVertical className="size-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {isOwner && <DropdownMenuItem onClick={() => setSettingsOpen(true)}><Settings className="mr-2 size-4" /> Room settings</DropdownMenuItem>}
            {isOwner && (
              <DropdownMenuItem onClick={() => m.update.mutate({ archived: !room.archived })}>
                <Archive className="mr-2 size-4" /> {room.archived ? 'Reopen room' : 'Archive room'}
              </DropdownMenuItem>
            )}
            {isOwner ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive"
                  onClick={async () => {
                    if (!window.confirm('Delete this room, its highlights and its discussion for everyone? This cannot be undone.')) return;
                    await m.remove.mutateAsync();
                    toast.success('Room deleted');
                    navigate('/rooms');
                  }}
                >
                  <Trash2 className="mr-2 size-4" /> Delete room
                </DropdownMenuItem>
              </>
            ) : (
              <DropdownMenuItem
                className="text-destructive"
                onClick={async () => {
                  if (!window.confirm('Leave this room? Your highlights stay for the others.')) return;
                  await m.leave.mutateAsync();
                  navigate('/rooms');
                }}
              >
                <LogOut className="mr-2 size-4" /> Leave room
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* banners */}
      {followed && (
        <div className="flex shrink-0 items-center justify-between gap-2 bg-accent px-4 py-1.5 text-sm text-accent-foreground" role="status">
          <span>Following {followed.name}. Your page moves when theirs does.</span>
          <Button variant="ghost" size="xs" onClick={() => setFollowing(null)}><X className="size-3" /> Stop</Button>
        </div>
      )}
      {syncStatus === 'error' && (
        <div className="shrink-0 bg-destructive/10 px-4 py-1.5 text-sm text-destructive" role="alert">
          Could not load or share annotations. Reload the page to try again; anything you mark now may not reach the others.
        </div>
      )}

      {/* body */}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <PdfReader key={room.id} book={room.book} room={readerProps} />
        </div>
        <aside className="hidden w-[24rem] shrink-0 flex-col border-l bg-background lg:flex" aria-label="Room discussion">{panel}</aside>
      </div>

      <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
        <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
          <SheetHeader className="border-b p-4"><SheetTitle>{room.name}</SheetTitle></SheetHeader>
          <div className="min-h-0 flex-1">{panel}</div>
        </SheetContent>
      </Sheet>

      <InviteDialog room={room} open={inviteOpen} onOpenChange={setInviteOpen} />
      {isOwner && <RoomSettingsDialog room={room} open={settingsOpen} onOpenChange={setSettingsOpen} />}
    </div>
  );
}
