import { useState } from 'react';
import { Filter } from 'lucide-react';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Card, CardContent } from './ui/card';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from './ui/sheet';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from './ui/accordion';
import { buildFacets, FILTER_LABELS, isFilterActive, type FilterSelection, type FilterType } from '../utils/filters';
import type { Book } from '../api/types';
import { THIN_SCROLL } from '../utils/scroll';
import { tip } from '../utils/tooltip';
import CheckRow from './CheckRow';
import SearchField from './SearchField';

export default function BookFilterPanel({
  visible,
  onHide,
  books,
  selection,
  onSelectionChange,
  onClear,
  isMobile
}: {
  visible: boolean;
  onHide: () => void;
  books: Book[];
  selection: FilterSelection;
  onSelectionChange: (selection: FilterSelection) => void;
  onClear: () => void;
  isMobile: boolean;
}) {
  const [scopeSearch, setScopeSearch] = useState('');
  const facets = buildFacets(books, selection);

  const toggleValue = (type: FilterType, id: string | number) => {
    const current = selection[type] ?? [];
    const next = current.includes(id) ? current.filter(value => value !== id) : [...current, id];
    onSelectionChange({ ...selection, [type]: next });
  };

  const needle = scopeSearch.trim().toLowerCase();
  const visibleFacets = facets
    .map(facet => ({
      ...facet,
      values: needle ? facet.values.filter(value => value.name.toLowerCase().includes(needle)) : facet.values
    }))
    .filter(facet => facet.values.length > 0);

  const body = (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <SearchField value={scopeSearch} onChange={setScopeSearch} placeholder="Find a filter value" className="flex-1" />
        {isFilterActive(selection) && (
          <Button variant="ghost" size="icon" onClick={onClear} aria-label="Clear all filters" title={tip('Clear all filters').title}>
            <Filter className="h-4 w-4" />
          </Button>
        )}
      </div>
      {visibleFacets.length === 0 ? (
        <span className="text-sm text-muted-foreground">No filter values available.</span>
      ) : (
        <Accordion type="multiple" defaultValue={visibleFacets.map(f => f.type)} className="w-full">
          {visibleFacets.map(facet => {
            const selected = selection[facet.type] ?? [];
            return (
              <AccordionItem key={facet.type} value={facet.type}>
                <AccordionTrigger className="py-2 text-sm font-semibold">
                  <span className="flex w-full items-center justify-between gap-2">
                    <span>{FILTER_LABELS[facet.type]}</span>
                    {selected.length > 0 && <Badge variant="secondary">{selected.length}</Badge>}
                  </span>
                </AccordionTrigger>
                <AccordionContent>
                  <div className="flex max-h-56 flex-col gap-1 overflow-y-auto pr-1" style={THIN_SCROLL}>
                    {facet.values.map(value => (
                      <CheckRow
                        key={String(value.id)}
                        id={`filter-${facet.type}-${String(value.id)}`}
                        label={value.name}
                        count={value.bookCount}
                        checked={selected.includes(value.id)}
                        onChange={() => toggleValue(facet.type, value.id)}
                      />
                    ))}
                  </div>
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <Sheet open={visible} onOpenChange={open => { if (!open) onHide(); }}>
        <SheetContent side="right" className="w-80">
          <SheetHeader>
            <SheetTitle>Filters</SheetTitle>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" style={THIN_SCROLL}>{body}</div>
        </SheetContent>
      </Sheet>
    );
  }

  if (!visible) return null;
  return (
    <div className="max-h-full w-64 shrink-0 overflow-y-auto pb-12" style={THIN_SCROLL}>
      <Card className="py-3">
        <CardContent className="px-4">{body}</CardContent>
      </Card>
    </div>
  );
}