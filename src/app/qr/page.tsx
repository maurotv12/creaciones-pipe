import { enforceAdminRoute } from '@/lib/routeGuard';
import { QrRouteClient } from './QrRouteClient';

export const dynamic = 'force-dynamic';

export default async function QrPage() {
  await enforceAdminRoute();
  return <QrRouteClient />;
}
