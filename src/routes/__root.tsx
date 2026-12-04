import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router';
import '../index.css';
import { AuthProvider } from '~/auth/AuthContext';
import { ThemeProvider } from '~/theme/ThemeContext';
import { TooltipProvider } from '~/components/ui/tooltip';
import NotFoundPage from '~/pages/NotFoundPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false
    }
  }
});

const THEME_BOOTSTRAP = `(function () {
  var mode = 'light';
  try {
    var stored = localStorage.getItem('web-libris.theme');
    mode = stored === 'dark' || (stored !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  } catch (e) {}
  if (mode === 'dark') document.documentElement.classList.add('dark');
})();`;

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1.0' },
      { name: 'theme-color', content: '#ffffff' },
      { title: 'Web Libris' }
    ],
    links: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    scripts: [{ children: THEME_BOOTSTRAP }]
  }),
  shellComponent: RootDocument,
  notFoundComponent: NotFoundPage
});

function RootDocument({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <ThemeProvider>
          <TooltipProvider>
            <QueryClientProvider client={queryClient}>
              <AuthProvider>
                {children ?? <Outlet />}
              </AuthProvider>
            </QueryClientProvider>
          </TooltipProvider>
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  );
}