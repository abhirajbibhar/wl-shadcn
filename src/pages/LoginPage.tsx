import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from '~/router/compat';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { useAuth } from '../auth/AuthContext';
import FormField from '../components/FormField';
import { useSetupStatus } from '../hooks/useApi';
import { LogIn } from 'lucide-react';
import { safeNext } from '../utils/redirect';

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // An invitation link sends people here first; afterwards they continue to it.
  // Captured once: after we navigate away the URL loses ?next=, and a recomputed
  // value would fall back to the dashboard and redirect a second time.
  const [destination] = useState(() => safeNext(searchParams.get('next')));
  const { user, login } = useAuth();
  const { data: setupStatus } = useSetupStatus();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const sessionExpired = searchParams.get('reason') === 'session_expired';

  useEffect(() => {
    if (user) navigate(destination, { replace: true });
  }, [user, navigate, destination]);

  const setupRequired = setupStatus?.setupRequired ?? false;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (setupRequired && !username && !password) {
      setError('No admin account exists. Set ADMIN_USER and ADMIN_PASSWORD secrets in the Cloudflare dashboard, then sign in.');
      return;
    }
    setSubmitting(true);
    try {
      await login(username, password);
      navigate(destination, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-background text-foreground lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
      <aside
        className="relative hidden flex-col justify-between overflow-hidden p-12 lg:flex"
        style={{ background: 'oklch(0.3 0.062 165)', color: 'oklch(0.96 0.01 160)' }}
      >
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" width={32} height={32} />
          <span className="font-heading text-xl font-semibold">Web Libris</span>
        </div>
        <div className="max-w-md">
          <h2 className="m-0 text-4xl font-semibold leading-tight">Your library, kept where you keep it.</h2>
          <p className="m-0 mt-4 text-base" style={{ color: 'oklch(0.85 0.02 160)' }}>
            Read your PDFs, mark the passages that matter, and pick up on the page you stopped at.
          </p>
        </div>
        <Shelf />
      </aside>

      <main className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <img src="/favicon.svg" alt="" width={32} height={32} />
            <span className="font-heading text-xl font-semibold">Web Libris</span>
          </div>
          <h1 className="m-0 text-3xl font-semibold">Welcome back</h1>
          <p className="m-0 mb-6 mt-2 text-muted-foreground">Sign in to your library.</p>
          <form className="flex flex-col gap-4" onSubmit={submit}>
            {sessionExpired && (
              <p className="m-0 text-sm text-amber-700 dark:text-amber-400" role="status">
                Your session expired, please sign in again.
              </p>
            )}
            {error && (
              <p className="m-0 text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            <FormField label="Username" htmlFor="login-username">
              <Input
                id="login-username"
                value={username}
                onChange={event => setUsername(event.target.value)}
                autoComplete="username"
                autoFocus
                required
              />
            </FormField>
            <FormField label="Password" htmlFor="login-password">
              <Input
                id="login-password"
                type="password"
                value={password}
                onChange={event => setPassword(event.target.value)}
                required
                autoComplete="current-password"
              />
            </FormField>
            <Button type="submit" size="lg" disabled={submitting} className="mt-2">
              {submitting ? 'Signing in…' : (<><LogIn className="mr-2 h-4 w-4" /> Sign in</>)}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}

/** A row of book spines: decorative, hidden from assistive tech. */
const SPINES: { h: number; w: number; bg: string; band?: string }[] = [
  { h: 168, w: 34, bg: 'oklch(0.42 0.1 20)', band: 'oklch(0.78 0.13 85)' },
  { h: 196, w: 28, bg: 'oklch(0.86 0.04 85)' },
  { h: 150, w: 40, bg: 'oklch(0.4 0.07 250)', band: 'oklch(0.86 0.04 85)' },
  { h: 184, w: 30, bg: 'oklch(0.7 0.12 75)' },
  { h: 160, w: 36, bg: 'oklch(0.24 0.02 170)', band: 'oklch(0.78 0.13 85)' },
  { h: 204, w: 32, bg: 'oklch(0.5 0.08 165)' },
  { h: 172, w: 26, bg: 'oklch(0.9 0.02 160)' },
  { h: 190, w: 38, bg: 'oklch(0.46 0.09 320)', band: 'oklch(0.86 0.04 85)' }
];

const SHELF: typeof SPINES = [
  ...SPINES,
  ...[...SPINES].reverse().map((spine, i) => ({ ...spine, h: spine.h - 14 + ((i * 11) % 28), w: spine.w + (i % 3) * 3 }))
];

function Shelf() {
  return (
    <div aria-hidden="true" className="flex flex-col">
      <div className="flex items-end gap-1.5">
        {SHELF.map((spine, index) => (
          <div
            key={index}
            className="relative rounded-t-[3px]"
            style={{ height: spine.h, width: spine.w, background: spine.bg }}
          >
            {spine.band && (
              <>
                <span className="absolute inset-x-0 top-5 h-1" style={{ background: spine.band }} />
                <span className="absolute inset-x-0 top-8 h-px" style={{ background: spine.band }} />
              </>
            )}
          </div>
        ))}
      </div>
      <div className="h-2 rounded-sm" style={{ background: 'oklch(0.22 0.04 165)' }} />
    </div>
  );
}
