import { useRef, useState } from 'react';
import { useNavigate } from '~/router/compat';
import PersonAvatar from '../components/PersonAvatar';
import { Button } from '../components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../components/ui/dropdown-menu';
import { Switch } from '../components/ui/switch';
import { Upload, PanelLeft, Settings, LogOut, Sun, Moon } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import UploadDialog from '../components/UploadDialog';
import { useTheme } from '../theme/ThemeContext';
import { TOPBAR_HEIGHT } from './constants';

export default function Topbar({
  isMobile,
  onMenuToggle
}: {
  isMobile: boolean;
  onMenuToggle?: () => void;
}) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { isDark, setMode } = useTheme();
  const [uploadOpen, setUploadOpen] = useState(false);
  const displayName = user?.name || user?.username || '';
  const initial = displayName.trim().charAt(0).toUpperCase() || '?';

  return (
    <>
      <header
        className="flex shrink-0 items-center justify-between border-b bg-background px-3 md:px-5"
        style={{ height: TOPBAR_HEIGHT }}
      >
        <Button variant="ghost" size="icon" onClick={onMenuToggle} aria-label={isMobile ? 'Open menu' : 'Toggle sidebar'}>
          <PanelLeft className="size-[1.125rem]" />
        </Button>
        <div className="flex items-center gap-2">
          {user?.permissions.canUpload && (
            <Button onClick={() => setUploadOpen(true)} aria-label="Upload books" size={isMobile ? 'icon' : 'default'}>
              <Upload className="h-4 w-4" />
              {!isMobile && <span className="ml-2">Upload</span>}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="User menu"
                aria-haspopup
                className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <PersonAvatar name={displayName || '?'} size="sm" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {displayName && (
                <>
                  <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
                    Signed in as <span className="font-medium text-foreground">{displayName}</span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                <Settings className="mr-2 h-4 w-4" /> Settings
              </DropdownMenuItem>
              <div className="flex items-center justify-between px-2 py-1.5">
                <span className="flex items-center text-sm">
                  {isDark ? <Moon className="mr-2 h-4 w-4" /> : <Sun className="mr-2 h-4 w-4" />}
                  Dark mode
                </span>
                <Switch checked={isDark} onCheckedChange={v => setMode(v ? 'dark' : 'light')} aria-label="Dark mode" />
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => void logout()}>
                <LogOut className="mr-2 h-4 w-4" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <UploadDialog visible={uploadOpen} onHide={() => setUploadOpen(false)} />
    </>
  );
}