const SIZES = {
  sm: 'size-8 text-sm',
  md: 'size-11 text-base',
  lg: 'size-16 text-2xl'
} as const;

/** Hues drawn from the brand palette (green, gilt, blue, red, plum, teal). */
const HUES = [165, 85, 250, 25, 320, 200];

const hash = (text: string) => [...text].reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7);

/** Up to two initials: first and last word of the name. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0].charAt(0);
  const last = words.length > 1 ? words[words.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

/** A round avatar with initials. The tint is picked from the name, so the same person always gets the same colour. */
export default function PersonAvatar({ name, size = 'md' }: { name: string; size?: keyof typeof SIZES }) {
  return (
    <span
      aria-hidden="true"
      className={`avatar-tone flex shrink-0 select-none items-center justify-center rounded-full font-heading font-semibold ${SIZES[size]}`}
      style={{ ['--tone' as string]: HUES[hash(name) % HUES.length] }}
    >
      {initialsOf(name)}
    </span>
  );
}
