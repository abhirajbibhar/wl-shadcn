import { useEffect, useState } from 'react';
import { Outlet, useLocation } from '~/router/compat';
import { Sheet, SheetContent } from '../components/ui/sheet';
import { THIN_SCROLL } from '../utils/scroll';
import { useMedia } from '../hooks/useMedia';
import { useAuth } from '../auth/AuthContext';
import Brand from './Brand';
import SidebarMenu from './SidebarMenu';
import Topbar from './Topbar';

const SIDEBAR_COLLAPSED_KEY = 'web-libris.sidebar.collapsed';

export default function AppLayout() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  // The reader and an open reading room are full-bleed workspaces, not padded pages.
  const isReaderRoute = pathname.startsWith('/read/') || /^\/rooms\/\d+/.test(pathname);
  // Library pages scroll their grid internally on desktop, so they need a fixed-height box.
  const isBrowserRoute =
    pathname === '/all-books' || pathname === '/unshelved-books' || pathname.startsWith('/library/') || pathname.startsWith('/shelf/');
  const isMobile = useMedia('(max-width: 900px)');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1'
  );

  const toggleCollapsed = () => {
    setCollapsed(previous => {
      const next = !previous;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // Private browsing: the preference simply does not persist.
      }
      return next;
    });
  };

  const handleMenuToggle = () => {
    if (isMobile) setMobileNavOpen(open => !open);
    else toggleCollapsed();
  };

  useEffect(() => {
    if (!isMobile) setMobileNavOpen(false);
  }, [isMobile]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  const brandTitle = 'Web Libris';

  return (
    <div className="fixed top-0 left-0 flex h-full w-full overflow-hidden bg-background text-foreground">
      {isMobile ? (
        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetContent side="left" className="w-72 bg-sidebar p-0 text-sidebar-foreground">
            <Brand title={brandTitle} />
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" style={THIN_SCROLL}>
              <SidebarMenu />
            </div>
          </SheetContent>
        </Sheet>
      ) : (
        <aside
          className="flex shrink-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
          style={{ width: collapsed ? '4.5rem' : '16rem', transition: 'width 0.2s ease' }}
        >
          <Brand title={brandTitle} compact={collapsed} />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto" style={THIN_SCROLL}>
            <SidebarMenu collapsed={collapsed} />
          </div>
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar isMobile={isMobile} onMenuToggle={handleMenuToggle} />
        <main
          style={THIN_SCROLL}
          className={
            isReaderRoute
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
              : 'flex-1 overflow-y-auto px-4 pt-5 md:px-8 md:pt-7'
          }
        >
          {isReaderRoute ? (
            <Outlet />
          ) : (
            // The bottom padding lives inside this box (not on <main>) so it is always part of the
            // scrollable area: content can never end flush against the edge of the viewport.
            // (Desktop library pages scroll their own grid, which carries its own end padding.)
            <div className={`mx-auto w-full max-w-[84rem] ${isBrowserRoute && !isMobile ? 'h-full' : 'min-h-full pb-12'}`}>
              <Outlet />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}