import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import {
  AlertCircle,
  ArrowLeft,
  Book,
  Bookmark,
  Calendar,
  ChartBar,
  ChartLine,
  CheckCircle,
  Clock,
  Folder,
  Home,
  Inbox,
  FilePen,
  Info,
  Key,
  Lightbulb,
  MessageSquare,
  List,
  ListChecks,
  Palette,
  Pencil,
  Play,
  PlusCircle,
  Shield,
  MessagesSquare,
  Settings,
  Smile,
  Sun,
  Trophy,
  Upload,
  User,
  Users,
  Wrench,
  Zap,
  Columns3
} from 'lucide-react';

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'pi-arrow-left': ArrowLeft,
  'pi-bolt': Zap,
  'pi-book': Book,
  'pi-bookmark': Bookmark,
  'pi-calendar': Calendar,
  'pi-chart-bar': ChartBar,
  'pi-chart-line': ChartLine,
  'pi-check-circle': CheckCircle,
  'pi-clock': Clock,
  'pi-cog': Settings,
  'pi-comment': MessageSquare,
  'pi-exclamation-circle': AlertCircle,
  'pi-face-smile': Smile,
  'pi-folder': Folder,
  'pi-file-edit': FilePen,
  'pi-home': Home,
  'pi-inbox': Inbox,
  'pi-info-circle': Info,
  'pi-key': Key,
  'pi-lightbulb': Lightbulb,
  'pi-list': List,
  'pi-list-check': ListChecks,
  'pi-objects-column': Columns3,
  'pi-palette': Palette,
  'pi-pencil': Pencil,
  'pi-play': Play,
  'pi-plus-circle': PlusCircle,
  'pi-shield': Shield,
  'pi-sun': Sun,
  'pi-trophy': Trophy,
  'pi-upload': Upload,
  'pi-user': User,
  'pi-users': Users,
  'pi-room': MessagesSquare,
  'pi-wrench': Wrench
};

export function PiIcon({ name, className }: { name: string; className?: string }) {
  const key = name.trim().split(/\s+/).pop() ?? name;
  const Icon = ICONS[key] ?? Info;
  return <Icon className={className} />;
}

export function EmptyState({
  icon,
  message,
  children
}: {
  icon: string;
  message: string;
  children?: ReactNode;
}) {
  const Icon = ICONS[icon] ?? Info;
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-16 text-center">
      <span className="flex size-14 items-center justify-center rounded-xl bg-accent text-accent-foreground">
        <Icon className="size-6" />
      </span>
      <p className="m-0 text-balance font-heading text-lg leading-snug text-foreground/80">{message}</p>
      {children && <div className="flex flex-wrap items-center justify-center gap-2">{children}</div>}
    </div>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-sm text-muted-foreground" role="status">
      <Loader2 className="size-6 animate-spin" />
      <span>{label}</span>
    </div>
  );
}