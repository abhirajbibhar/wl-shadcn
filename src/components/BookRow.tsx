import { Children, type ReactNode } from 'react';
import { THIN_SCROLL } from '../utils/scroll';

/** Horizontally scrolling row of fixed-width items (touch friendly). */
export default function BookRow({ children, itemWidth = '9.5rem' }: { children: ReactNode; itemWidth?: string }) {
  return (
    // Padding gives the cover shadows room: an x-scrolling box clips anything that spills out of it.
    <div className="-mx-1 flex gap-5 overflow-x-auto px-1 pb-4 pt-1" style={THIN_SCROLL}>
      {Children.map(children, child => (
        <div className="shrink-0" style={{ width: itemWidth }}>
          {child}
        </div>
      ))}
    </div>
  );
}
