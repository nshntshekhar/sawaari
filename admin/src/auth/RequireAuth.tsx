import { Navigate, Outlet, useLocation } from 'react-router-dom';
import type { AdminPermission } from '@sawaari/shared';
import { useSession } from './session-context';
import { FullPageSpinner } from '../components/FullPageSpinner';

/**
 * The route guard.
 *
 * Checks the same ADMIN_ROLE_PERMISSIONS table the API's
 * AdminPermissionsGuard checks, so a route a role cannot use and an endpoint
 * it cannot call are decided by one list. Hiding a navigation item is a
 * courtesy; this is the boundary — and the server's guard is the real one,
 * because anything here runs on the operator's own machine.
 */
export function RequireAuth({
  permissions = [],
}: {
  permissions?: AdminPermission[];
}): JSX.Element {
  const { status, canAll } = useSession();
  const location = useLocation();

  if (status === 'loading') return <FullPageSpinner label="Checking your session" />;

  if (status === 'anonymous') {
    // Remember where they were headed so login can send them back.
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  if (permissions.length > 0 && !canAll(...permissions)) {
    return <Navigate to="/no-access" replace state={{ required: permissions }} />;
  }

  return <Outlet />;
}
