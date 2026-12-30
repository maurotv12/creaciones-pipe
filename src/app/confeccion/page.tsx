import { enforceAdminRoute } from '@/lib/routeGuard';
import { ConfeccionRouteClient } from './ConfeccionRouteClient';

export const dynamic = 'force-dynamic';

export default async function ConfeccionPage() {
  await enforceAdminRoute();
  return <ConfeccionRouteClient />;
}
