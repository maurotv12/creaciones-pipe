import { enforceAdminRoute } from '@/lib/routeGuard';
import { ConfiguracionRouteClient } from './ConfiguracionRouteClient';

export const dynamic = 'force-dynamic';

export default async function ConfiguracionPage() {
  await enforceAdminRoute();
  return <ConfiguracionRouteClient />;
}
