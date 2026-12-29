'use client';

import { VentasModule } from '@/components/VentasModule';
import { useAppState } from '@/lib/appStateContext';

export default function VentasPage() {
  const { sesionActiva, config, refreshGlobalState } = useAppState();

  return (
    <VentasModule
      sesionActiva={sesionActiva}
      config={config}
      onRefreshData={() => refreshGlobalState()}
    />
  );
}
