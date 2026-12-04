import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '~/router/compat';
import { toast } from 'sonner';
import { ApiError, tokenStore } from '../api/client';
import { briefCover, roomsApi, type InvitePreview } from '../api/rooms';
import { useAuth } from '../auth/AuthContext';
import FormField from '../components/FormField';
import HingedCover from '../components/HingedCover';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { LoadingState } from '../components/States';

const WHY_NOT: Record<Exclude<InvitePreview['state'], 'ok'>, string> = {
  expired: 'This invitation has expired.',
  revoked: 'This invitation was withdrawn.',
  used_up: 'This invitation has already been used by as many people as it allows.',
  archived: 'This reading room has been archived, so it is no longer taking new readers.'
};

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background p-6 text-foreground">
      <div className="flex items-center gap-2.5">
        <img src="/favicon.svg" alt="" width={28} height={28} />
        <span className="font-heading text-lg font-semibold">Web Libris</span>
      </div>
      <div className="w-full max-w-md rounded-xl bg-card p-6 ring-1 ring-foreground/10">{children}</div>
    </main>
  );
}

/** Create a guest account from an invitation link (only offered when an administrator allowed it). */
function GuestSignup({ token, onDone }: { token: string; onDone: (roomId: number) => void }) {
  const { reloadUser } = useAuth();
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await roomsApi.signup(token, { name: name.trim(), username: username.trim(), password });
      tokenStore.save(r.accessToken, r.refreshToken);
      await reloadUser();
      onDone(r.roomId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the account');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <FormField label="Your name" htmlFor="g-name"><Input id="g-name" value={name} onChange={e => setName(e.target.value)} required maxLength={80} autoComplete="name" /></FormField>
      <FormField label="Choose a username" htmlFor="g-user"><Input id="g-user" value={username} onChange={e => setUsername(e.target.value)} required minLength={3} maxLength={32} autoComplete="username" /></FormField>
      <FormField label="Choose a password (8+ characters)" htmlFor="g-pass"><Input id="g-pass" type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" /></FormField>
      {error && <p className="m-0 text-sm text-destructive" role="alert">{error}</p>}
      <Button type="submit" size="lg" disabled={busy}>Create account and join</Button>
      <p className="m-0 text-xs text-muted-foreground">This is a guest account. It can read this room&rsquo;s book and take part in the discussion, nothing else.</p>
    </form>
  );
}

export default function JoinPage() {
  const { token = '' } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const [joining, setJoining] = useState(false);
  const [showSignup, setShowSignup] = useState(false);

  const { data: preview, error, isLoading } = useQuery({
    queryKey: ['invite-preview', token],
    queryFn: () => roomsApi.preview(token),
    retry: false
  });

  if (isLoading || loading) return <Shell><LoadingState label="Checking your invitation…" /></Shell>;

  if (error || !preview) {
    const gone = error instanceof ApiError && error.status === 404;
    return (
      <Shell>
        <h1 className="m-0 text-xl font-semibold">{gone ? 'This link is not valid' : 'Could not check this link'}</h1>
        <p className="m-0 mt-2 text-sm text-muted-foreground">{gone ? 'It may have been mistyped or withdrawn. Ask whoever invited you for a new one.' : (error as Error | null)?.message}</p>
        <Link to={user ? '/rooms' : '/login'} className={`${buttonVariants({ size: 'lg' })} mt-5 w-full`}>{user ? 'Go to your rooms' : 'Sign in'}</Link>
      </Shell>
    );
  }

  const here = `/join/${token}`;
  const join = async () => {
    setJoining(true);
    try {
      const r = await roomsApi.join(token);
      if (r.joined) toast.success('You joined the room');
      navigate(`/rooms/${r.roomId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not join');
      setJoining(false);
    }
  };

  return (
    <Shell>
      <div className="flex gap-5">
        <HingedCover book={briefCover(preview.book)} label={preview.book.title} className="w-24 shrink-0 self-start" />
        <div className="min-w-0">
          <p className="m-0 text-sm text-muted-foreground">{preview.invitedBy} invited you to read</p>
          <h1 className="m-0 mt-1 break-words text-2xl font-semibold leading-tight">{preview.book.title}</h1>
          {preview.book.authors[0] && <p className="m-0 mt-1 text-muted-foreground">{preview.book.authors.join(', ')}</p>}
        </div>
      </div>

      <div className="mt-5 rounded-lg bg-muted/60 p-3 text-sm">
        <p className="m-0 font-medium">{preview.room.name}</p>
        {preview.room.description && <p className="m-0 mt-1 text-muted-foreground">{preview.room.description}</p>}
        <p className="m-0 mt-1 text-xs text-muted-foreground">{preview.room.memberCount} {preview.room.memberCount === 1 ? 'reader is' : 'readers are'} in this room already.</p>
      </div>

      <div className="mt-5 flex flex-col gap-3">
        {preview.state !== 'ok' ? (
          <>
            <p className="m-0 text-sm" role="alert">{WHY_NOT[preview.state]} Ask {preview.invitedBy} for a new link.</p>
            <Link to={user ? '/rooms' : '/login'} className={buttonVariants({ size: 'lg', variant: 'outline' })}>{user ? 'Go to your rooms' : 'Sign in'}</Link>
          </>
        ) : user ? (
          <>
            <Button size="lg" onClick={() => void join()} disabled={joining}>Join this room</Button>
            <p className="m-0 text-center text-xs text-muted-foreground">Joining as {user.name || user.username}.</p>
          </>
        ) : showSignup ? (
          <GuestSignup token={token} onDone={roomId => navigate(`/rooms/${roomId}`)} />
        ) : (
          <>
            <Link to={`/login?next=${encodeURIComponent(here)}`} className={buttonVariants({ size: 'lg' })}>Sign in to join</Link>
            {preview.allowSignup && (
              <Button size="lg" variant="outline" onClick={() => setShowSignup(true)}>I do not have an account</Button>
            )}
            {!preview.allowSignup && <p className="m-0 text-center text-xs text-muted-foreground">You need an account here to join. Ask an administrator to create one for you.</p>}
          </>
        )}
      </div>
    </Shell>
  );
}
