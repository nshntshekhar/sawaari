import { describe, expect, it } from 'vitest';
import {
  ADMIN_PERMISSION,
  ADMIN_ROLE,
  ADMIN_ROLE_PERMISSIONS,
  adminCanSeeCity,
  permissionsForRole,
  roleHasPermission,
} from '@sawaari/shared';
import { NAV_ITEMS } from '../src/navigation/nav-items';

/**
 * The role table is the one thing the console and the API both depend on. If
 * it drifts, a screen appears that the server then refuses — so it is checked
 * from both sides: these tests here, and
 * backend/test/admin-permissions.spec.ts against the guard.
 */
describe('admin role permissions', () => {
  it('covers every role in the database enum', () => {
    for (const role of ADMIN_ROLE) {
      expect(ADMIN_ROLE_PERMISSIONS[role], `no permissions defined for ${role}`).toBeDefined();
    }
  });

  it('only grants permissions that exist', () => {
    for (const role of ADMIN_ROLE) {
      for (const permission of permissionsForRole(role)) {
        expect(ADMIN_PERMISSION).toContain(permission);
      }
    }
  });

  it('gives super_admin everything', () => {
    for (const permission of ADMIN_PERMISSION) {
      expect(roleHasPermission('super_admin', permission)).toBe(true);
    }
  });

  it('never lets read_only write', () => {
    for (const permission of permissionsForRole('read_only')) {
      expect(permission.endsWith('.read')).toBe(true);
    }
  });

  it('lets a support agent act on an SOS but not change a fare', () => {
    expect(roleHasPermission('support_agent', 'sos.write')).toBe(true);
    expect(roleHasPermission('support_agent', 'tickets.write')).toBe(true);
    expect(roleHasPermission('support_agent', 'pricing.write')).toBe(false);
    expect(roleHasPermission('support_agent', 'finance.write')).toBe(false);
    expect(roleHasPermission('support_agent', 'admins.manage')).toBe(false);
  });

  it('lets finance move money but not verify drivers', () => {
    expect(roleHasPermission('finance', 'finance.write')).toBe(true);
    expect(roleHasPermission('finance', 'drivers.verify')).toBe(false);
  });

  it('reserves operator management for super_admin', () => {
    for (const role of ADMIN_ROLE) {
      expect(roleHasPermission(role, 'admins.manage')).toBe(role === 'super_admin');
    }
  });
});

describe('navigation', () => {
  it('asks only for permissions that exist', () => {
    for (const item of NAV_ITEMS) {
      for (const permission of item.permissions) {
        expect(ADMIN_PERMISSION).toContain(permission);
      }
    }
  });

  it('shows a super admin every section', () => {
    const permissions = permissionsForRole('super_admin');
    const visible = NAV_ITEMS.filter((item) =>
      item.permissions.every((permission) => permissions.includes(permission)),
    );
    expect(visible).toHaveLength(NAV_ITEMS.length);
  });

  it('hides money and admin sections from a support agent', () => {
    const permissions = permissionsForRole('support_agent');
    const visible = NAV_ITEMS.filter((item) =>
      item.permissions.every((permission) => permissions.includes(permission)),
    ).map((item) => item.to);

    expect(visible).toContain('/live');
    expect(visible).toContain('/sos');
    expect(visible).not.toContain('/pricing');
    expect(visible).not.toContain('/settlements');
    expect(visible).not.toContain('/operators');
  });

  it('gives every unbuilt section a tracker id, so nothing says "coming soon"', () => {
    for (const item of NAV_ITEMS.filter((candidate) => !candidate.ready)) {
      expect(item.tracker, `${item.to} has no tracker id`).toMatch(/^[A-Z]{3}-\d{2}$/);
    }
  });
});

describe('city scope', () => {
  it('treats null and empty as every city', () => {
    expect(adminCanSeeCity(null, 'Patna')).toBe(true);
    expect(adminCanSeeCity([], 'Gaya')).toBe(true);
    expect(adminCanSeeCity(undefined, 'Muzaffarpur')).toBe(true);
  });

  it('refuses a city outside the scope', () => {
    expect(adminCanSeeCity(['Patna'], 'Patna')).toBe(true);
    expect(adminCanSeeCity(['Patna'], 'Gaya')).toBe(false);
  });
});
