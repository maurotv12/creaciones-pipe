'use client';

import { ConfiguracionModule } from '@/components/ConfiguracionModule';
import { useAuth } from '@/lib/authContext';
import { useAppState } from '@/lib/appStateContext';

export function ConfiguracionRouteClient() {
  const { isAdmin } = useAuth();
  const { config, refreshGlobalState } = useAppState();
  if (!isAdmin) return null;
  return (
    <ConfiguracionModule
      config={config}
      onRefreshConfig={() => refreshGlobalState()}
    />
  );
}
