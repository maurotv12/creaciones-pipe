import { enforceAdminRoute } from '@/lib/routeGuard';
import { CostosRouteClient } from './CostosRouteClient';

export const dynamic = 'force-dynamic';

export default async function CostosPage() {
  await enforceAdminRoute();
  return <CostosRouteClient />;
}
