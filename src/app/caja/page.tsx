'use client';

import { CajaModule } from '@/components/CajaModule';
import { useAppState } from '@/lib/appStateContext';

export default function CajaPage() {
  const { sesionActiva, cajasAbiertas, config, refreshGlobalState } = useAppState();

  return (
    <CajaModule
      sesionActiva={sesionActiva}
      cajasAbiertas={cajasAbiertas}
      config={config}
      onRefreshSesion={() => refreshGlobalState()}
    />
  );
}
