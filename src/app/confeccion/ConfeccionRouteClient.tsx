'use client';

import { ConfeccionModule } from '@/components/ConfeccionModule';
import { useAuth } from '@/lib/authContext';
import { useAppState } from '@/lib/appStateContext';

export function ConfeccionRouteClient() {
  const { isAdmin } = useAuth();
  const { sesionActiva, config } = useAppState();
  if (!isAdmin) return null;
  return <ConfeccionModule sesionActiva={sesionActiva} config={config} />;
}
