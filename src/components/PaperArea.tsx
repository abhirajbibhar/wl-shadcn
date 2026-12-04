import type { ComponentProps } from 'react';
import { Textarea } from './ui/textarea';

/**
 * A writing surface for journal text: serif, borderless, set in a soft well that
 * lights up while you type. Takes every prop a Textarea does.
 */
export default function PaperArea({ className = '', ...props }: ComponentProps<typeof Textarea>) {
  return (
    <div className="rounded-lg bg-muted/60 px-4 py-3 transition-shadow focus-within:ring-2 focus-within:ring-ring/40">
      <Textarea
        {...props}
        className={`min-h-20 resize-none rounded-none border-0 bg-transparent p-0 font-heading text-base leading-relaxed shadow-none focus-visible:ring-0 dark:bg-transparent md:text-base ${className}`}
      />
    </div>
  );
}
