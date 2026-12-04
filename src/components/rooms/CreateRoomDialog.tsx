import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '~/router/compat';
import { toast } from 'sonner';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Textarea } from '../ui/textarea';
import FormField from '../FormField';
import { useBooks } from '../../hooks/useApi';
import { useRoomMutations } from '../../hooks/useRooms';

/** Start a reading room on a book. Pass `bookId` to skip the book picker. */
export default function CreateRoomDialog({
  open,
  onOpenChange,
  bookId
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bookId?: number;
}) {
  const navigate = useNavigate();
  const { data: books } = useBooks();
  const { create } = useRoomMutations();
  const [chosen, setChosen] = useState<string>(bookId ? String(bookId) : '');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (open) {
      setChosen(bookId ? String(bookId) : '');
      setName('');
      setDescription('');
    }
  }, [open, bookId]);

  const sorted = useMemo(() => [...(books ?? [])].sort((a, b) => (a.metadata.title ?? a.fileName).localeCompare(b.metadata.title ?? b.fileName)), [books]);
  const book = sorted.find(b => String(b.id) === chosen);

  const submit = async () => {
    if (!book) return;
    const room = await create.mutateAsync({ bookId: book.id, name: name.trim() || undefined, description: description.trim() || undefined });
    toast.success('Room created. Invite someone to read along.');
    onOpenChange(false);
    navigate(`/rooms/${room.id}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Start a reading room</DialogTitle>
          <DialogDescription>Read one book together. Everyone sees the highlights and notes, and can reply to each other.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {!bookId && (
            <FormField label="Book" htmlFor="room-book">
              <Select value={chosen} onValueChange={setChosen}>
                <SelectTrigger id="room-book" className="w-full">
                  <SelectValue placeholder="Choose a book" />
                </SelectTrigger>
                <SelectContent>
                  {sorted.map(b => (
                    <SelectItem key={b.id} value={String(b.id)}>{b.metadata.title ?? b.fileName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          )}
          <FormField label="Room name" htmlFor="room-name">
            <Input id="room-name" value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder={book ? `${book.metadata.title ?? book.fileName} reading room` : 'e.g. Sunday book club'} />
          </FormField>
          <FormField label="Description (optional)" htmlFor="room-desc">
            <Textarea id="room-desc" value={description} onChange={e => setDescription(e.target.value)} maxLength={500} rows={2} placeholder="What are you hoping to get out of this one?" />
          </FormField>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!book || create.isPending} onClick={() => void submit()}>Create room</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
