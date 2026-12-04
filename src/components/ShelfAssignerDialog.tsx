import { useEffect, useState } from 'react';
import { THIN_SCROLL } from '../utils/scroll';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { toast } from 'sonner';
import { useShelves, useUpdateBookShelves } from '../hooks/useApi';
import type { Book } from '../api/types';
import CheckRow from './CheckRow';

export default function ShelfAssignerDialog({
  visible,
  onHide,
  books,
  onDone
}: {
  visible: boolean;
  onHide: () => void;
  books: Book[];
  onDone?: () => void;
}) {
  const { data: shelves } = useShelves();
  const updateShelves = useUpdateBookShelves();
  const [selected, setSelected] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (!visible || !shelves) return;
    const common = new Set<number>();
    for (const shelf of shelves) {
      if (books.length > 0 && books.every(book => book.shelves.some(s => s.id === shelf.id))) {
        common.add(shelf.id);
      }
    }
    setSelected(common);
  }, [visible, shelves, books]);

  const toggle = (id: number, checked: boolean) => {
    setSelected(current => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const apply = async () => {
    const bookIds = books.map(book => book.id);
    const shelvesToAssign: number[] = [];
    const shelvesToUnassign: number[] = [];
    for (const shelf of shelves ?? []) {
      const isSelected = selected.has(shelf.id);
      const allOnShelf = books.every(book => book.shelves.some(s => s.id === shelf.id));
      const noneOnShelf = books.every(book => !book.shelves.some(s => s.id === shelf.id));
      if (isSelected && noneOnShelf) shelvesToAssign.push(shelf.id);
      if (!isSelected && allOnShelf) shelvesToUnassign.push(shelf.id);
    }
    if (shelvesToAssign.length === 0 && shelvesToUnassign.length === 0) {
      onHide();
      return;
    }
    try {
      await updateShelves.mutateAsync({ bookIds, shelvesToAssign, shelvesToUnassign });
      toast.success('Shelves updated');
      onHide();
      onDone?.();
    } catch (error) {
      toast.error('Could not update shelves', { description: error instanceof Error ? error.message : undefined });
    }
  };

  return (
    <Dialog open={visible} onOpenChange={open => { if (!open) onHide(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Assign to Shelf</DialogTitle>
        </DialogHeader>
        {shelves && shelves.length > 0 ? (
          <div className="max-h-80 overflow-y-auto" style={THIN_SCROLL}>
            {shelves.map(shelf => (
              <CheckRow
                key={shelf.id}
                id={`shelf-assign-${shelf.id}`}
                label={shelf.name}
                count={shelf.bookCount ?? 0}
                checked={selected.has(shelf.id)}
                onChange={checked => toggle(shelf.id, checked)}
              />
            ))}
          </div>
        ) : (
          <p className="m-0 text-muted-foreground">No shelves yet. Create one from Settings → Shelves.</p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onHide}>Cancel</Button>
          <Button onClick={() => void apply()} disabled={updateShelves.isPending}>Apply</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}