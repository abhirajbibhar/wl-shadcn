/**
 * Tooltip props for a button, only on devices that can really hover.
 * On touch screens a tap leaves the tooltip stuck open, so there the button
 * simply gets no tooltip (it keeps its aria-label).
 *
 * Returns native `title` attribute props so any button component can spread them.
 */
export function tip(
  label: string,
  _position?: string
): { title?: string } {
  if (typeof window === 'undefined' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    return {};
  }
  return { title: label };
}