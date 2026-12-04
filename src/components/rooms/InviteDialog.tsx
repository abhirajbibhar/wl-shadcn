import { useState } from 'react';
import { Check, Copy, Link2, Share2, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Room, RoomInviteLink } from '../../api/rooms';
import { useAuth } from '../../auth/AuthContext';
import { useRoomInvites, useRoomMutations } from '../../hooks/useRooms';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Switch } from '../ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import FormField from '../FormField';
import { timeAgo } from './Comments';

const fullUrl = (l: RoomInviteLink) => `${window.location.origin}${l.url}`;

const STATUS: Record<RoomInviteLink['status'], { label: string; variant: 'default' | 'secondary' | 'outline' }> = {
  ok: { label: 'Active', variant: 'default' },
  used_up: { label: 'All used', variant: 'secondary' },
  expired: { label: 'Expired', variant: 'secondary' },
  revoked: { label: 'Revoked', variant: 'outline' }
};

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Link copied');
  } catch {
    toast.error('Could not copy. Select the link and copy it yourself.');
  }
}

function describe(l: RoomInviteLink): string {
  const uses = l.maxUses === null ? `${l.uses} joined` : `${l.uses} of ${l.maxUses} used`;
  const when = l.expiresAt ? (l.status === 'expired' ? `expired ${timeAgo(l.expiresAt)}` : `expires ${new Date(l.expiresAt).toLocaleDateString()}`) : 'never expires';
  return `${uses}, ${when}${l.allowSignup ? ', can create accounts' : ''}`;
}

function LinkRow({ link, onRevoke }: { link: RoomInviteLink; onRevoke: () => void }) {
  const live = link.status === 'ok';
  return (
    <li className="flex items-center gap-2 rounded-lg border p-2.5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Badge variant={STATUS[link.status].variant}>{STATUS[link.status].label}</Badge>
          <span className="truncate text-xs text-muted-foreground">{describe(link)}</span>
        </div>
      </div>
      {live && (
        <>
          <Button variant="ghost" size="icon-sm" aria-label="Copy link" title="Copy link" onClick={() => void copy(fullUrl(link))}>
            <Copy className="size-4" />
          </Button>
          <Button variant="ghost" size="icon-sm" className="text-destructive" aria-label="Revoke link" title="Revoke link" onClick={onRevoke}>
            <X className="size-4" />
          </Button>
        </>
      )}
    </li>
  );
}

export default function InviteDialog({ room, open, onOpenChange }: { room: Room; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user } = useAuth();
  const isAdmin = !!user?.permissions.admin;
  const { data: invites } = useRoomInvites(room.id, open);
  const m = useRoomMutations(room.id);

  const [days, setDays] = useState('7');
  const [uses, setUses] = useState('any');
  const [allowSignup, setAllowSignup] = useState(false);
  const [fresh, setFresh] = useState<RoomInviteLink | null>(null);
  const [username, setUsername] = useState('');
  const [copied, setCopied] = useState(false);

  const create = async () => {
    const link = await m.createInvite.mutateAsync({
      expiresInDays: days === 'never' ? null : Number(days),
      maxUses: uses === 'any' ? null : Number(uses),
      allowSignup: isAdmin && allowSignup
    });
    setFresh(link);
    setCopied(false);
  };

  const share = async (link: RoomInviteLink) => {
    const data = { title: room.name, text: `Join my reading room for ${room.book.metadata.title ?? 'a book'}`, url: fullUrl(link) };
    if (navigator.share) {
      try {
        await navigator.share(data);
        return;
      } catch {
        /* cancelled: fall through to copying */
      }
    }
    await copy(fullUrl(link));
  };

  const inviteUser = async () => {
    const name = username.trim();
    if (!name) return;
    const r = await m.inviteUser.mutateAsync(name);
    toast.success(`Invitation sent to ${r.name}`);
    setUsername('');
  };

  const activeLinks = (invites?.links ?? []).filter(l => l.id !== fresh?.id);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Invite readers</DialogTitle>
          <DialogDescription>They will read &ldquo;{room.book.metadata.title ?? room.book.fileName}&rdquo; with you and see everyone&rsquo;s highlights.</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="link">
          <TabsList>
            <TabsTrigger value="link"><Link2 className="size-4" /> Share a link</TabsTrigger>
            <TabsTrigger value="user"><UserPlus className="size-4" /> By username</TabsTrigger>
          </TabsList>

          <TabsContent value="link" className="mt-4 flex flex-col gap-4">
            {fresh ? (
              <div className="flex flex-col gap-3 rounded-xl bg-accent/50 p-4">
                <p className="m-0 text-sm font-medium">Your link is ready</p>
                <div className="flex gap-2">
                  <Input readOnly value={fullUrl(fresh)} aria-label="Invitation link" onFocus={e => e.currentTarget.select()} />
                  <Button
                    onClick={async () => {
                      await copy(fullUrl(fresh));
                      setCopied(true);
                    }}
                  >
                    {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">{describe(fresh)}</span>
                  <div className="flex gap-1">
                    <Button variant="ghost" size="sm" onClick={() => void share(fresh)}><Share2 className="size-4" /> Share</Button>
                    <Button variant="ghost" size="sm" onClick={() => setFresh(null)}>New link</Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-2 gap-3">
                  <FormField label="Link expires" htmlFor="inv-days">
                    <Select value={days} onValueChange={setDays}>
                      <SelectTrigger id="inv-days" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">After 1 day</SelectItem>
                        <SelectItem value="7">After 7 days</SelectItem>
                        <SelectItem value="30">After 30 days</SelectItem>
                        <SelectItem value="never">Never</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField label="People who can use it" htmlFor="inv-uses">
                    <Select value={uses} onValueChange={setUses}>
                      <SelectTrigger id="inv-uses" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="any">Anyone with the link</SelectItem>
                        <SelectItem value="1">Just one person</SelectItem>
                        <SelectItem value="5">Up to 5</SelectItem>
                        <SelectItem value="10">Up to 10</SelectItem>
                        <SelectItem value="25">Up to 25</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                </div>
                {isAdmin && (
                  <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
                    <Switch checked={allowSignup} onCheckedChange={setAllowSignup} aria-label="Let new people create an account" />
                    <span>
                      <span className="font-medium">Let new people create an account</span>
                      <span className="block text-xs text-muted-foreground">
                        For friends who do not have one yet. They get a guest account that can only read this room&rsquo;s book. Off by default.
                      </span>
                    </span>
                  </label>
                )}
                <Button onClick={() => void create()} disabled={m.createInvite.isPending}>Create link</Button>
                {!isAdmin && (
                  <p className="m-0 text-xs text-muted-foreground">
                    The link works for people who already have an account here. To bring in someone new, ask an administrator to create their account or a guest link.
                  </p>
                )}
              </div>
            )}

            {activeLinks.length > 0 && (
              <div>
                <h3 className="m-0 mb-2 text-sm font-semibold">Links you have made</h3>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {activeLinks.map(l => <LinkRow key={l.id} link={l} onRevoke={() => m.revokeInvite.mutate(l.id)} />)}
                </ul>
              </div>
            )}
          </TabsContent>

          <TabsContent value="user" className="mt-4 flex flex-col gap-4">
            <form
              className="flex gap-2"
              onSubmit={e => {
                e.preventDefault();
                void inviteUser();
              }}
            >
              <Input value={username} onChange={e => setUsername(e.target.value)} placeholder="Their username" aria-label="Username to invite" autoComplete="off" />
              <Button type="submit" disabled={!username.trim() || m.inviteUser.isPending}>Invite</Button>
            </form>
            <p className="m-0 text-xs text-muted-foreground">They will see the invitation in their Reading rooms page and can accept or decline.</p>
            {(invites?.pending.length ?? 0) > 0 && (
              <div>
                <h3 className="m-0 mb-2 text-sm font-semibold">Waiting for an answer</h3>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {invites!.pending.map(p => (
                    <li key={p.id} className="flex items-center gap-2 rounded-lg border p-2.5 text-sm">
                      <span className="flex-1 truncate">{p.name} <span className="text-muted-foreground">@{p.username}</span></span>
                      <Button variant="ghost" size="icon-sm" aria-label={`Withdraw invitation to ${p.name}`} onClick={() => m.revokeInvitation.mutate(p.id)}>
                        <X className="size-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
