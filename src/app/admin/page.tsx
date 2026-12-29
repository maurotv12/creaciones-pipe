import { enforceAdminRoute } from '@/lib/routeGuard';
import { AdminRouteClient } from './AdminRouteClient';

export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  await enforceAdminRoute();
  return <AdminRouteClient />;
}
