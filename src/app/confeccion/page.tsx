'use client';

import { ConfeccionModule } from '@/components/ConfeccionModule';
import { useAppState } from '@/lib/appStateContext';

export default function ConfeccionPage() {
  const { sesionActiva, config } = useAppState();

  return <ConfeccionModule sesionActiva={sesionActiva} config={config} />;
}
