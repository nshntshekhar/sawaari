import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ADMIN_PERMISSION,
  ADMIN_ROLE,
  AdminPermission,
  AdminRole,
  JwtPayload,
  permissionsForRole,
} from '@sawaari/shared';
import { AdminPermissionsGuard } from '../src/common/guards/admin-permissions.guard';
import { ADMIN_PERMISSIONS_KEY } from '../src/common/decorators/admin-permissions.decorator';

/**
 * The server half of the console's authorisation, checked against the same
 * table admin/test/permissions.spec.ts checks in the browser. A screen the
 * console hides and an endpoint the API refuses must come from one list; if
 * these two suites ever disagree, that list has split in two.
 */

function contextWith(caller: JwtPayload | undefined): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ user: caller }) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function guardRequiring(...permissions: AdminPermission[]): AdminPermissionsGuard {
  const reflector = new Reflector();
  jest
    .spyOn(reflector, 'getAllAndOverride')
    .mockImplementation((key) => (key === ADMIN_PERMISSIONS_KEY ? permissions : undefined));
  return new AdminPermissionsGuard(reflector);
}

const adminToken = (adminRole: AdminRole): JwtPayload => ({
  sub: '20000001-0000-4000-8000-000000000001',
  phone: '+919431000001',
  role: 'admin',
  adminRole,
});

describe('AdminPermissionsGuard', () => {
  it('lets a route through when it declares no permissions', () => {
    expect(guardRequiring().canActivate(contextWith(adminToken('read_only')))).toBe(true);
  });

  it('refuses an unauthenticated caller', () => {
    expect(() => guardRequiring('trips.read').canActivate(contextWith(undefined))).toThrow(
      ForbiddenException,
    );
  });

  it('refuses a rider token even with a valid signature', () => {
    const rider: JwtPayload = {
      sub: 'b0000001-0000-4000-8000-000000000001',
      phone: '+919431012345',
      role: 'rider',
    };
    expect(() => guardRequiring('trips.read').canActivate(contextWith(rider))).toThrow(
      /console operators/i,
    );
  });

  it('refuses an admin token with no sub-role', () => {
    const malformed: JwtPayload = {
      sub: '20000001-0000-4000-8000-000000000001',
      phone: '+919431000001',
      role: 'admin',
    };
    expect(() => guardRequiring('trips.read').canActivate(contextWith(malformed))).toThrow(
      ForbiddenException,
    );
  });

  it('names the missing permission so the message is actionable', () => {
    expect(() =>
      guardRequiring('pricing.write').canActivate(contextWith(adminToken('support_agent'))),
    ).toThrow(/pricing\.write/);
  });

  it('requires every permission a route declares, not just one', () => {
    // support_agent has tickets.write but not pricing.write.
    expect(() =>
      guardRequiring('tickets.write', 'pricing.write').canActivate(
        contextWith(adminToken('support_agent')),
      ),
    ).toThrow(ForbiddenException);
  });

  it('agrees with permissionsForRole for every role and permission', () => {
    for (const role of ADMIN_ROLE) {
      const granted = permissionsForRole(role);
      for (const permission of ADMIN_PERMISSION) {
        const guard = guardRequiring(permission);
        const call = (): boolean => guard.canActivate(contextWith(adminToken(role)));

        if (granted.includes(permission)) {
          expect(call()).toBe(true);
        } else {
          expect(call).toThrow(ForbiddenException);
        }
      }
    }
  });

  it('opens the live trip board to every role, since all of them can read trips', () => {
    for (const role of ADMIN_ROLE) {
      expect(guardRequiring('trips.read').canActivate(contextWith(adminToken(role)))).toBe(true);
    }
  });
});
