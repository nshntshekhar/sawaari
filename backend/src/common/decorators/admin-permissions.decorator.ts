import { SetMetadata } from '@nestjs/common';
import { AdminPermission } from '@sawaari/shared';

export const ADMIN_PERMISSIONS_KEY = 'sawaari:admin-permissions';

/**
 * Restricts a console route to admins whose role carries every listed
 * permission. Enforced by AdminPermissionsGuard, which runs after the JWT
 * guard and after RolesGuard.
 *
 * Pair it with @Roles('admin'): this decorator checks what an admin may do,
 * not that the caller is an admin at all.
 */
export const RequireAdminPermissions = (
  ...permissions: AdminPermission[]
): MethodDecorator & ClassDecorator => SetMetadata(ADMIN_PERMISSIONS_KEY, permissions);
