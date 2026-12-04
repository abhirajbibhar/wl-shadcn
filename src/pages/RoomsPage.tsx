import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Link } from '~/router/compat';
import { toast } from 'sonner';
import { briefCover, type RoomSummary } from '../api/rooms';
import { useAuth } from '../auth/AuthContext';
import HingedCover from '../components/HingedCover';
import PageHeader from '../components/PageHeader';
import SectionCard from '../components/SectionCard';
import { EmptyState, LoadingState } from '../components/States';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import CreateRoomDialog from '../components/rooms/CreateRoomDialog';
import { AvatarStack } from '../components/rooms/RoomPeople';
import { timeAgo } from '../components/rooms/Comments';
import { useInbox, useInboxMutations, useRooms } from '../hooks/useRooms';
import { useNavigate } from '~/router/compat';

function RoomCard({ room }: { room: RoomSummary }) {
  const pct = room.myPercentage;
  return (
    <Link
      to={`/rooms/${room.id}`}
      className="group/room flex gap-4 rounded-xl bg-card p-4 text-foreground no-underline ring-1 ring-foreground/10 transition-shadow hover:ring-foreground/25"
    >
      <HingedCover book={briefCover(room.book)} label={room.book.title} className="w-16 shrink-0 self-start" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h3 className="m-0 line-clamp-2 font-heading text-base font-semibold leading-snug">{room.name}</h3>
            {room.unread > 0 && (
              <span className="tabular shrink-0 rounded-md bg-gilt px-1.5 py-0.5 text-xs font-semibold text-gilt-foreground" title={`${room.unread} new since you last looked`}>
                {room.unread} new
              </span>
            )}
          </div>
          <p className="m-0 mt-0.5 truncate text-sm text-muted-foreground">{room.book.title}{room.book.authors[0] ? `, ${room.book.authors[0]}` : ''}</p>
        </div>
        {room.description && <p className="m-0 line-clamp-2 text-sm text-muted-foreground">{room.description}</p>}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <AvatarStack people={room.members} total={room.memberCount} />
            <span className="text-xs text-muted-foreground">
              {room.onlineCount > 0 ? <span className="font-medium text-emerald-600 dark:text-emerald-400">{room.onlineCount} reading now</span> : `${room.memberCount} ${room.memberCount === 1 ? 'reader' : 'readers'}`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {room.role === 'owner' && <Badge variant="secondary">Owner</Badge>}
            {room.archived && <Badge variant="outline">Archived</Badge>}
          </div>
        </div>
        {pct !== null && pct !== undefined && (
          <div className="h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`You are ${Math.round(pct)}% through`}>
            <div className="h-full rounded-full bg-gilt" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    </Link>
  );
}

export default function RoomsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data: rooms, isLoading } = useRooms();
  const { data: inbox } = useInbox();
  const { accept, decline } = useInboxMutations();
  const [creating, setCreating] = useState(false);
  const canCreate = !user?.isGuest;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Reading rooms" subtitle="Read the same book together. Share highlights, reply to each other.">
        {canCreate && (
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" /> New room
          </Button>
        )}
      </PageHeader>

      {(inbox?.length ?? 0) > 0 && (
        <SectionCard title="Invitations" icon="pi-room">
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {inbox!.map(inv => (
              <li key={inv.id} className="flex flex-wrap items-center gap-3">
                <div className="min-w-48 flex-1">
                  <p className="m-0 font-medium">{inv.roomName}</p>
                  <p className="m-0 text-sm text-muted-foreground">
                    {inv.invitedBy} invited you to read &ldquo;{inv.bookTitle}&rdquo; &middot; {timeAgo(inv.createdAt)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    disabled={accept.isPending}
                    onClick={async () => {
                      const r = await accept.mutateAsync(inv.id);
                      toast.success('You joined the room');
                      navigate(`/rooms/${r.roomId}`);
                    }}
                  >
                    Join
                  </Button>
                  <Button variant="outline" disabled={decline.isPending} onClick={() => decline.mutate(inv.id)}>Decline</Button>
                </div>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}

      {isLoading ? (
        <LoadingState />
      ) : (rooms?.length ?? 0) === 0 ? (
        <EmptyState icon="pi-room" message={canCreate ? 'No reading rooms yet. Pick a book and invite someone to read it with you.' : 'You have not joined a reading room yet.'}>
          {canCreate && <Button onClick={() => setCreating(true)}><Plus className="size-4" /> Start a room</Button>}
        </EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rooms!.map(r => <RoomCard key={r.id} room={r} />)}
        </div>
      )}

      <CreateRoomDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
