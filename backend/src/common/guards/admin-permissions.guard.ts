import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminPermission, JwtPayload, roleHasPermission } from '@sawaari/shared';
import { ADMIN_PERMISSIONS_KEY } from '../decorators/admin-permissions.decorator';
import { AuthenticatedRequest } from '../decorators/current-user.decorator';

/**
 * The second half of console authorisation.
 *
 * RolesGuard answers "is this an admin?". This answers "is this admin allowed
 * to do this?", from the role-to-permission table in @sawaari/shared — the
 * same table the console uses to decide which navigation items to render, so
 * a hidden screen and a refused request can never disagree.
 */
@Injectable()
export class AdminPermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<AdminPermission[]>(ADMIN_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!required || required.length === 0) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const caller = request.user as JwtPayload | undefined;

    if (!caller || caller.role !== 'admin' || !caller.adminRole) {
      throw new ForbiddenException('This endpoint is for console operators.');
    }

    // Captured so the narrowing above survives into the callback.
    const adminRole = caller.adminRole;
    const missing = required.filter((permission) => !roleHasPermission(adminRole, permission));
    if (missing.length > 0) {
      throw new ForbiddenException(
        `Your role (${adminRole}) does not allow: ${missing.join(', ')}`,
      );
    }
    return true;
  }
}
