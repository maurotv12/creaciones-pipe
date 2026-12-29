'use client';

import { useRouter } from 'next/navigation';
import { POSModule } from '@/components/POSModule';
import { useAppState } from '@/lib/appStateContext';

export default function PosPage() {
  const router = useRouter();
  const { sesionActiva, cajasAbiertas, config } = useAppState();

  return (
    <POSModule
      sesionActiva={sesionActiva}
      cajasAbiertas={cajasAbiertas}
      config={config}
      onOpenCajaTab={() => router.push('/caja')}
    />
  );
}
