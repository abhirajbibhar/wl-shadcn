import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { Room } from '../../api/rooms';
import { useRoomMutations } from '../../hooks/useRooms';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Switch } from '../ui/switch';
import { Textarea } from '../ui/textarea';
import FormField from '../FormField';

export default function RoomSettingsDialog({ room, open, onOpenChange }: { room: Room; open: boolean; onOpenChange: (open: boolean) => void }) {
  const m = useRoomMutations(room.id);
  const [name, setName] = useState(room.name);
  const [description, setDescription] = useState(room.description);
  const [membersCanInvite, setMembersCanInvite] = useState(room.membersCanInvite);

  useEffect(() => {
    if (open) {
      setName(room.name);
      setDescription(room.description);
      setMembersCanInvite(room.membersCanInvite);
    }
  }, [open, room]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Room settings</DialogTitle>
          <DialogDescription>Only you, as the owner, can change these.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <FormField label="Room name" htmlFor="rs-name">
            <Input id="rs-name" value={name} onChange={e => setName(e.target.value)} maxLength={80} />
          </FormField>
          <FormField label="Description" htmlFor="rs-desc">
            <Textarea id="rs-desc" value={description} onChange={e => setDescription(e.target.value)} maxLength={500} rows={3} />
          </FormField>
          <label className="flex items-start gap-3 rounded-lg border p-3 text-sm">
            <Switch checked={membersCanInvite} onCheckedChange={setMembersCanInvite} aria-label="Let members invite others" />
            <span>
              <span className="font-medium">Let members invite others</span>
              <span className="block text-xs text-muted-foreground">Off: only you can create invitation links and send invitations.</span>
            </span>
          </label>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={!name.trim() || m.update.isPending}
            onClick={async () => {
              await m.update.mutateAsync({ name: name.trim(), description: description.trim(), membersCanInvite });
              toast.success('Room updated');
              onOpenChange(false);
            }}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
