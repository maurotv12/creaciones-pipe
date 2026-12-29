'use client';

import { AdminModule } from '@/components/AdminModule';
import { useAuth } from '@/lib/authContext';
import { useAppState } from '@/lib/appStateContext';

export function AdminRouteClient() {
  const { isAdmin } = useAuth();
  const { config, refreshGlobalState } = useAppState();
  if (!isAdmin) return null;
  return <AdminModule config={config} onRefreshData={() => refreshGlobalState()} />;
}
