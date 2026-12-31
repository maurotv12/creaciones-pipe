'use client';

import { CostosDashboardModule } from '@/components/CostosDashboardModule';
import { useAuth } from '@/lib/authContext';
import { useAppState } from '@/lib/appStateContext';

export function CostosRouteClient() {
  const { isAdmin } = useAuth();
  const { config, refreshGlobalState } = useAppState();
  if (!isAdmin) return null;
  return <CostosDashboardModule config={config} onRefreshData={() => refreshGlobalState()} />;
}
