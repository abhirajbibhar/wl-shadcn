import { Link } from '~/router/compat';
import { buttonVariants } from '../components/ui/button';

/** Shown for any URL that matches no route. Standalone, so it works signed in or out. */
export default function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-background p-6 text-center text-foreground">
      <img src="/favicon.svg" alt="" width={40} height={40} />
      <p className="tabular m-0 font-heading text-6xl font-semibold text-primary">404</p>
      <div>
        <h1 className="m-0 text-2xl font-semibold">This page isn&rsquo;t on the shelf</h1>
        <p className="m-0 mt-2 max-w-sm text-muted-foreground">
          The link may be mistyped, or the page may have moved.
        </p>
      </div>
      <Link to="/dashboard" className={buttonVariants({ size: 'lg' })}>
        Back to your library
      </Link>
    </main>
  );
}
