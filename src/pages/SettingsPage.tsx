import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, AvatarFallback } from '../components/ui/avatar';
import { Button } from '../components/ui/button';
import { Checkbox } from '../components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Separator } from '../components/ui/separator';
import { Badge } from '../components/ui/badge';
import { toast } from 'sonner';
import { api } from '../api/client';
import type { Library, Permissions, Shelf, User } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import FormField from '../components/FormField';
import ListRow from '../components/ListRow';
import PageHeader from '../components/PageHeader';
import PersonAvatar from '../components/PersonAvatar';
import SectionCard from '../components/SectionCard';
import { useTheme } from '../theme/ThemeContext';
import { PiIcon } from '../components/States';
import { queryKeys, useLibraries, useShelves, useUsers } from '../hooks/useApi';
import { Check, Pencil, Trash2, KeyRound, Plus, RefreshCw } from 'lucide-react';

function useToast() {
  return { toast };
}

const FORM_MESSAGE_CLASS = '';

/* ------------------------------ libraries ------------------------------- */

function LibrariesSection() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { data: libraries } = useLibraries();
  const canManage = Boolean(user?.permissions.canManageLibrary || user?.permissions.admin);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Library | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [rescanning, setRescanning] = useState(false);

  const rescanCovers = async () => {
    setRescanning(true);
    try {
      const result = await api.post<{ covers: number; fixed: number }>('/api/v1/books/covers/rescan');
      await queryClient.invalidateQueries({ queryKey: queryKeys.books });
      toast.success(result.fixed > 0 ? `Re-linked ${result.fixed} ${result.fixed === 1 ? 'cover' : 'covers'}` : 'Covers are up to date', {
        description: `${result.covers} cover ${result.covers === 1 ? 'file' : 'files'} found in storage`
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not scan covers');
    } finally {
      setRescanning(false);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setName('');
    setError(null);
    setDialogOpen(true);
  };

  const openEdit = (library: Library) => {
    setEditing(library);
    setName(library.name);
    setError(null);
    setDialogOpen(true);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      if (editing) {
        await api.put(`/api/v1/libraries/${editing.id}`, { name });
        toast.success('Library updated');
      } else {
        await api.post('/api/v1/libraries', { name });
        toast.success('Library created');
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.libraries });
      setDialogOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const remove = (library: Library) => {
    if (!window.confirm(`Delete library "${library.name}" and ALL books inside it?`)) return;
    (async () => {
      try {
        await api.delete(`/api/v1/libraries/${library.id}`);
        await queryClient.invalidateQueries({ queryKey: queryKeys.libraries });
        await queryClient.invalidateQueries({ queryKey: queryKeys.books });
        toast.success('Library deleted');
      } catch (err) {
        toast.error('Delete failed', { description: err instanceof Error ? err.message : undefined });
      }
    })();
  };

  return (
    <div className="flex flex-col gap-6">
      <SectionCard
        title="Libraries"
        icon="pi-folder"
        action={canManage && <Button onClick={openCreate}><Plus className="mr-2 h-4 w-4" /> New Library</Button>}
      >
        <div className="flex flex-col">
          {(libraries ?? []).length === 0 && <p className="m-0 text-muted-foreground">No libraries yet.</p>}
          {(libraries ?? []).map(library => (
            <ListRow
              key={library.id}
              icon="pi-folder"
              title={library.name}
              subtitle={`${library.bookCount ?? 0} ${library.bookCount === 1 ? 'book' : 'books'}`}
              actions={
                canManage ? (
                  <>
                    <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${library.name}`} onClick={() => openEdit(library)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label={`Delete ${library.name}`} onClick={() => remove(library)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </>
                ) : undefined
              }
            />
          ))}
        </div>
      </SectionCard>

      {canManage && (
        <SectionCard title="Maintenance" icon="pi-wrench">
          <p className="mb-3 mt-0 text-sm text-muted-foreground">
            Book covers missing even though the image is in storage? Re-scan links every cover file in the bucket back to its book.
          </p>
          <Button variant="outline" onClick={() => void rescanCovers()} disabled={rescanning}>
            {rescanning ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
            Re-scan covers
          </Button>
        </SectionCard>
      )}

      <Dialog open={dialogOpen} onOpenChange={open => { if (!open) setDialogOpen(false); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Library' : 'New Library'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="flex flex-col gap-3">
            {error && <p className="text-sm text-destructive">{error}</p>}
            <FormField label="Name" htmlFor="library-name">
              <Input id="library-name" value={name} onChange={event => setName(event.target.value)} required autoFocus />
            </FormField>
            <DialogFooter>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* -------------------------------- shelves ------------------------------- */

function ShelvesSection() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { data: shelves } = useShelves();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Shelf | null>(null);
  const [name, setName] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setIsPublic(false);
    setError(null);
    setDialogOpen(true);
  };

  const openEdit = (shelf: Shelf) => {
    setEditing(shelf);
    setName(shelf.name);
    setIsPublic(Boolean(shelf.publicShelf));
    setError(null);
    setDialogOpen(true);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      if (editing) {
        await api.put(`/api/v1/shelves/${editing.id}`, { name, publicShelf: isPublic });
        toast.success('Shelf updated');
      } else {
        await api.post('/api/v1/shelves', { name, publicShelf: isPublic });
        toast.success('Shelf created');
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.shelves });
      await queryClient.invalidateQueries({ queryKey: queryKeys.books });
      setDialogOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const remove = (shelf: Shelf) => {
    if (!window.confirm(`Delete shelf "${shelf.name}"? Books stay in the library.`)) return;
    (async () => {
      try {
        await api.delete(`/api/v1/shelves/${shelf.id}`);
        await queryClient.invalidateQueries({ queryKey: queryKeys.shelves });
        await queryClient.invalidateQueries({ queryKey: queryKeys.books });
        toast.success('Shelf deleted');
      } catch (err) {
        toast.error('Delete failed', { description: err instanceof Error ? err.message : undefined });
      }
    })();
  };

  return (
    <div className="flex flex-col gap-6">
      <SectionCard
        title="Shelves"
        icon="pi-bookmark"
        action={<Button onClick={openCreate}><Plus className="mr-2 h-4 w-4" /> New Shelf</Button>}
      >
        <div className="flex flex-col">
          {(shelves ?? []).length === 0 && <p className="m-0 text-muted-foreground">No shelves yet.</p>}
          {(shelves ?? []).map(shelf => (
            <ListRow
              key={shelf.id}
              icon="pi-bookmark"
              title={shelf.name}
              subtitle={`${shelf.bookCount ?? 0} ${shelf.bookCount === 1 ? 'book' : 'books'}`}
              meta={<Badge variant={shelf.publicShelf ? 'default' : 'secondary'}>{shelf.publicShelf ? 'Public' : 'Private'}</Badge>}
              actions={
                <>
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${shelf.name}`} onClick={() => openEdit(shelf)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive"
                    aria-label={`Delete ${shelf.name}`}
                    onClick={() => remove(shelf)}
                    disabled={Boolean(shelf.userId && shelf.userId !== user?.id && !user?.permissions.admin)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              }
            />
          ))}
        </div>
      </SectionCard>

      <Dialog open={dialogOpen} onOpenChange={open => { if (!open) setDialogOpen(false); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Shelf' : 'New Shelf'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="flex flex-col gap-3">
            {error && <p className="text-sm text-destructive">{error}</p>}
            <FormField label="Name" htmlFor="shelf-name">
              <Input id="shelf-name" value={name} onChange={event => setName(event.target.value)} required autoFocus />
            </FormField>
            <div className="flex items-center gap-2">
              <Checkbox checked={isPublic} onCheckedChange={v => setIsPublic(Boolean(v))} id="shelf-public" />
              <Label htmlFor="shelf-public" className="cursor-pointer">Visible to all users</Label>
            </div>
            <DialogFooter>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* --------------------------------- users -------------------------------- */

const PERMISSION_LABELS: { key: keyof Permissions; label: string }[] = [
  { key: 'admin', label: 'Admin' },
  { key: 'canUpload', label: 'Can upload' },
  { key: 'canDownload', label: 'Can download' },
  { key: 'canDeleteBook', label: 'Can delete books' },
  { key: 'canEditMetadata', label: 'Can edit metadata' },
  { key: 'canManageLibrary', label: 'Can manage libraries' },
  { key: 'canManageUsers', label: 'Can manage users' }
];

const defaultPermissions = (): Permissions => ({
  admin: false,
  canUpload: true,
  canDownload: true,
  canDeleteBook: false,
  canEditMetadata: true,
  canManageLibrary: false,
  canManageUsers: false
});

function UsersSection() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { data: users } = useUsers(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [form, setForm] = useState({ username: '', name: '', email: '', password: '' });
  const [permissions, setPermissions] = useState<Permissions>(defaultPermissions());
  const [error, setError] = useState<string | null>(null);
  const [passwordReset, setPasswordReset] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');

  if (!user?.permissions.admin) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-amber-700 dark:text-amber-400">Admin access is required to manage users.</p>
      </div>
    );
  }

  const openCreate = () => {
    setEditing(null);
    setForm({ username: '', name: '', email: '', password: '' });
    setPermissions(defaultPermissions());
    setError(null);
    setDialogOpen(true);
  };

  const openEdit = (target: User) => {
    setEditing(target);
    setForm({ username: target.username, name: target.name, email: target.email, password: '' });
    setPermissions({ ...target.permissions });
    setError(null);
    setDialogOpen(true);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      if (editing) {
        await api.put(`/api/v1/users/${editing.id}`, { name: form.name, email: form.email, permissions });
        toast.success('User updated');
      } else {
        await api.post('/api/v1/users', { ...form, permissions });
        toast.success('User created');
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.users });
      setDialogOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const resetPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (!passwordReset) return;
    try {
      await api.post(`/api/v1/users/${passwordReset.id}/password`, { password: newPassword });
      toast.success('Password reset');
      setPasswordReset(null);
      setNewPassword('');
    } catch (err) {
      toast.error('Reset failed', { description: err instanceof Error ? err.message : undefined });
    }
  };

  const remove = (target: User) => {
    if (!window.confirm(`Delete user "${target.username}"?`)) return;
    (async () => {
      try {
        await api.delete(`/api/v1/users/${target.id}`);
        await queryClient.invalidateQueries({ queryKey: queryKeys.users });
        toast.success('User deleted');
      } catch (err) {
        toast.error('Delete failed', { description: err instanceof Error ? err.message : undefined });
      }
    })();
  };

  return (
    <div className="flex flex-col gap-6">
      <SectionCard
        title="Users"
        icon="pi-users"
        action={<Button onClick={openCreate}><Plus className="mr-2 h-4 w-4" /> New User</Button>}
      >
        <div className="flex flex-col">
          {(users ?? []).length === 0 && <p className="m-0 text-muted-foreground">No users.</p>}
          {(users ?? []).map(target => (
            <ListRow
              key={target.id}
              leading={
                <Avatar className="h-10 w-10 shrink-0">
                  <AvatarFallback>{(target.name || target.username).charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
              }
              title={target.name || target.username}
              subtitle={`@${target.username} · ${target.email}`}
              meta={
                target.permissions.admin ? (
                  <Badge variant="secondary">Admin</Badge>
                ) : PERMISSION_LABELS.filter(label => target.permissions[label.key]).length > 0 ? (
                  <span className="flex flex-wrap gap-1">
                    {PERMISSION_LABELS.filter(label => target.permissions[label.key]).map(label => (
                      <Badge key={label.key} variant="outline">{label.label}</Badge>
                    ))}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">No permissions</span>
                )
              }
              actions={
                <>
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Edit ${target.username}`} onClick={() => openEdit(target)}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Reset password for ${target.username}`} onClick={() => { setPasswordReset(target); setNewPassword(''); }}>
                    <KeyRound className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label={`Delete ${target.username}`} onClick={() => remove(target)} disabled={target.id === user.id}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              }
            />
          ))}
        </div>
      </SectionCard>

      <Dialog open={dialogOpen} onOpenChange={open => { if (!open) setDialogOpen(false); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing.username}` : 'New User'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={save} className="flex flex-col gap-3">
            {error && <p className="text-sm text-destructive">{error}</p>}
            {!editing && (
              <FormField label="Username" htmlFor="user-username">
                <Input id="user-username" value={form.username} onChange={event => setForm(current => ({ ...current, username: event.target.value }))} required />
              </FormField>
            )}
            <FormField label="Name" htmlFor="user-name">
              <Input id="user-name" value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} required />
            </FormField>
            <FormField label="Email" htmlFor="user-email">
              <Input id="user-email" type="email" value={form.email} onChange={event => setForm(current => ({ ...current, email: event.target.value }))} required />
            </FormField>
            {!editing && (
              <FormField label="Password" htmlFor="user-password">
                <Input id="user-password" type="password" value={form.password} onChange={event => setForm(current => ({ ...current, password: event.target.value }))} required minLength={8} />
              </FormField>
            )}
            <Separator />
            <span className="font-medium text-sm">Permissions</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PERMISSION_LABELS.map(permission => (
                <div key={permission.key} className="flex items-center gap-2 py-1">
                  <Checkbox
                    checked={permissions[permission.key]}
                    onCheckedChange={v => setPermissions(current => ({ ...current, [permission.key]: Boolean(v) }))}
                    id={`perm-${permission.key}`}
                  />
                  <Label htmlFor={`perm-${permission.key}`} className="cursor-pointer text-sm">{permission.label}</Label>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(passwordReset)} onOpenChange={open => { if (!open) setPasswordReset(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{passwordReset ? `Reset password for ${passwordReset.username}` : ''}</DialogTitle>
          </DialogHeader>
          <form onSubmit={resetPassword} className="flex flex-col gap-3">
            <FormField label="New Password" htmlFor="reset-password">
              <Input id="reset-password" type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} required minLength={8} autoFocus />
            </FormField>
            <DialogFooter>
              <Button type="submit">Reset Password</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* -------------------------------- account ------------------------------- */

const THEME_SWATCH = {
  light: { bg: 'oklch(0.982 0.005 160)', side: 'oklch(0.94 0.01 160)', card: 'oklch(0.996 0.002 160)', line: 'oklch(0.86 0.01 160)', primary: 'oklch(0.42 0.085 165)' },
  dark: { bg: 'oklch(0.19 0.012 170)', side: 'oklch(0.155 0.012 170)', card: 'oklch(0.26 0.014 170)', line: 'oklch(0.36 0.014 170)', primary: 'oklch(0.8 0.1 165)' }
} as const;

/** A miniature of the app in one theme, so the choice is visible before you make it. */
function ThemeTile({ value, label, active, onSelect }: { value: 'light' | 'dark'; label: string; active: boolean; onSelect: () => void }) {
  const c = THEME_SWATCH[value];
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className={`overflow-hidden rounded-xl text-left transition-shadow ${
        active ? 'ring-2 ring-primary' : 'ring-1 ring-foreground/15 hover:ring-foreground/30'
      }`}
    >
      <div aria-hidden="true" className="flex h-24" style={{ background: c.bg }}>
        <div className="w-1/4" style={{ background: c.side }} />
        <div className="flex flex-1 flex-col gap-2 p-3">
          <span className="h-2 w-1/2 rounded-full" style={{ background: c.primary }} />
          <span className="h-2 w-3/4 rounded-full" style={{ background: c.line }} />
          <span className="mt-auto h-7 rounded-md" style={{ background: c.card, boxShadow: `inset 0 0 0 1px ${c.line}` }} />
        </div>
      </div>
      <div className="flex items-center justify-between bg-card px-3 py-2 text-sm font-medium">
        {label}
        {active && <Check className="size-4 text-primary" />}
      </div>
    </button>
  );
}

function AccountSection() {
  const { user, logoutAll } = useAuth();
  const { mode, setMode } = useTheme();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const update = (key: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm(current => ({ ...current, [key]: event.target.value }));

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (form.newPassword !== form.confirmPassword) {
      setError('New passwords do not match');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/api/v1/auth/password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword
      });
      toast.success('Password changed');
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change password');
    } finally {
      setSubmitting(false);
    }
  };

  const clearSession = async () => {
    try {
      await logoutAll();
    } catch {
      // worst case the tokens are still cleared below
    }
    window.location.href = '/login';
  };

  return (
    <div className="flex flex-col gap-6">
      <SectionCard title="Profile" icon="pi-user">
        <div className="flex items-center gap-4">
          <PersonAvatar name={user?.name || user?.username || '?'} size="lg" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-heading text-xl font-semibold">{user?.name || user?.username}</span>
              {user?.permissions.admin && <Badge variant="secondary">Admin</Badge>}
            </div>
            <span className="text-sm text-muted-foreground">@{user?.username}</span>
            {user?.email && <span className="break-words text-sm text-muted-foreground">{user.email}</span>}
          </div>
        </div>
      </SectionCard>
      <SectionCard title="Appearance" icon="pi-palette">
        <p className="mb-4 mt-0 text-sm text-muted-foreground">Also available from the user menu in the top bar.</p>
        <div className="grid max-w-md grid-cols-2 gap-3" role="group" aria-label="Theme">
          <ThemeTile value="light" label="Light" active={mode === 'light'} onSelect={() => setMode('light')} />
          <ThemeTile value="dark" label="Dark" active={mode === 'dark'} onSelect={() => setMode('dark')} />
        </div>
      </SectionCard>
      <SectionCard title="Change password" icon="pi-key">
        <form onSubmit={submitPassword} className="flex max-w-sm flex-col gap-4">
          <FormField label="Current Password" htmlFor="settings-current-password">
            <Input id="settings-current-password" type="password" value={form.currentPassword} onChange={update('currentPassword')} required />
          </FormField>
          <FormField label="New Password" htmlFor="settings-new-password">
            <Input id="settings-new-password" type="password" value={form.newPassword} onChange={update('newPassword')} required minLength={8} />
          </FormField>
          <FormField label="Confirm New Password" htmlFor="settings-confirm-password">
            <Input id="settings-confirm-password" type="password" value={form.confirmPassword} onChange={update('confirmPassword')} required />
          </FormField>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={submitting} className="mt-2 self-start">
            {submitting ? 'Saving…' : 'Change Password'}
          </Button>
        </form>
      </SectionCard>
      <SectionCard title="Sessions" icon="pi-shield">
        <p className="mb-3 mt-0 text-sm text-muted-foreground">Sign out of this and every other device where you are logged in.</p>
        <Button variant="destructive" onClick={clearSession} className="self-start">Logout everywhere</Button>
      </SectionCard>
    </div>
  );
}

/* --------------------------------- page --------------------------------- */

type SettingsSectionKey = 'libraries' | 'shelves' | 'users' | 'account';

const SECTION_ICONS: Record<SettingsSectionKey, string> = {
  libraries: 'pi pi-folder',
  shelves: 'pi pi-bookmark',
  users: 'pi pi-users',
  account: 'pi pi-user'
};

export default function SettingsPage() {
  const { user } = useAuth();
  const isAdmin = Boolean(user?.permissions.admin);
  const [active, setActive] = useState<SettingsSectionKey>('libraries');

  const items: { key: SettingsSectionKey; label: string; description: string }[] = [
    { key: 'libraries', label: 'Libraries', description: 'Create, rename and delete libraries.' },
    { key: 'shelves', label: 'Shelves', description: 'Organize books into public or private shelves.' },
    ...(isAdmin
      ? [{ key: 'users' as const, label: 'Users', description: 'Manage accounts and permissions.' }]
      : []),
    { key: 'account', label: 'Account', description: 'Your profile, appearance and security.' }
  ];

  const activeItem = items.find(item => item.key === active) ?? items[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Settings" />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8">
        <div role="tablist" aria-label="Settings sections" className="flex gap-1 overflow-x-auto lg:sticky lg:top-0 lg:flex-col lg:self-start lg:overflow-visible">
          {items.map(item => {
            const selected = item.key === activeItem.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActive(item.key)}
                className={`relative flex h-9 shrink-0 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors before:absolute before:bottom-2 before:left-0 before:top-2 before:hidden before:w-0.5 before:rounded-full before:bg-primary before:content-[''] lg:before:block ${
                  selected
                    ? 'bg-accent font-medium text-accent-foreground'
                    : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground lg:before:bg-transparent'
                }`}
              >
                <PiIcon name={SECTION_ICONS[item.key]} className="size-4 shrink-0" />
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="min-w-0 max-w-3xl" role="tabpanel">
          <h2 className="sr-only">{activeItem.label}</h2>
          <p className="m-0 mb-5 text-muted-foreground">{activeItem.description}</p>
          {activeItem.key === 'libraries' && <LibrariesSection />}
          {activeItem.key === 'shelves' && <ShelvesSection />}
          {activeItem.key === 'users' && <UsersSection />}
          {activeItem.key === 'account' && <AccountSection />}
        </div>
      </div>
    </div>
  );
}
