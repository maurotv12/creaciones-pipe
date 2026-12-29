'use client';

import { QrGeneratorModule } from '@/components/QrGeneratorModule';
import { useAuth } from '@/lib/authContext';

export function QrRouteClient() {
  const { isAdmin } = useAuth();
  if (!isAdmin) return null;
  return <QrGeneratorModule />;
}
