import { Navigate, Outlet, useLocation } from '~/router/compat';
import { Loader2 } from 'lucide-react';
import { tokenStore } from '../api/client';
import { useAuth } from './AuthContext';

export default function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (!tokenStore.access) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (loading || !user) {
    return (
      <div className="flex h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return <Outlet />;
}