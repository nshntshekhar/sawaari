import type { GeoPoint, IsoDateTime, Uuid } from './common';
import type { AdminRole } from './enums';
import type { AuthTokens } from './auth';
import type { AdminUser } from './support';
import type { TripDetails, TripQuery } from './trip';

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

export interface AdminLoginInput {
  email: string;
  password: string;
}

export interface AdminSession extends AuthTokens {
  admin: AdminUser;
  /** Everything this admin's role allows. Derived, never stored. */
  permissions: readonly AdminPermission[];
}

// ---------------------------------------------------------------------------
// Permissions
//
// Roles are what the database stores (admin_users.role). Permissions are what
// the code checks. Keeping the mapping here means the API guard and the
// console's navigation cannot drift apart — a role granted a new permission is
// granted it in both places in the same commit.
// ---------------------------------------------------------------------------

export const ADMIN_PERMISSION = [
  'trips.read',
  'trips.write',
  'drivers.read',
  'drivers.verify',
  'drivers.write',
  'riders.read',
  'sos.read',
  'sos.write',
  'tickets.read',
  'tickets.write',
  'pricing.read',
  'pricing.write',
  'promos.read',
  'promos.write',
  'finance.read',
  'finance.write',
  'audit.read',
  'admins.manage',
] as const;
export type AdminPermission = (typeof ADMIN_PERMISSION)[number];

/** Every permission whose name ends in `.read`. */
const READ_ONLY_PERMISSIONS: readonly AdminPermission[] = ADMIN_PERMISSION.filter((permission) =>
  permission.endsWith('.read'),
);

export const ADMIN_ROLE_PERMISSIONS: Readonly<Record<AdminRole, readonly AdminPermission[]>> = {
  super_admin: ADMIN_PERMISSION,

  ops_manager: [
    'trips.read',
    'trips.write',
    'drivers.read',
    'drivers.verify',
    'drivers.write',
    'riders.read',
    'sos.read',
    'sos.write',
    'tickets.read',
    'tickets.write',
    'pricing.read',
    'pricing.write',
    'promos.read',
    'promos.write',
    'finance.read',
    'audit.read',
  ],

  // Answers the phone. Can calm a situation down; cannot change what a ride cost.
  support_agent: [
    'trips.read',
    'drivers.read',
    'riders.read',
    'sos.read',
    'sos.write',
    'tickets.read',
    'tickets.write',
  ],

  finance: [
    'trips.read',
    'drivers.read',
    'riders.read',
    'promos.read',
    'finance.read',
    'finance.write',
    'audit.read',
  ],

  read_only: READ_ONLY_PERMISSIONS,
};

export const permissionsForRole = (role: AdminRole): readonly AdminPermission[] =>
  ADMIN_ROLE_PERMISSIONS[role];

export const roleHasPermission = (role: AdminRole, permission: AdminPermission): boolean =>
  ADMIN_ROLE_PERMISSIONS[role].includes(permission);

/**
 * `cityScope` on admin_users is null for "every city". A scoped admin sees
 * only their cities, and the check lives here so the API filter and the
 * console's city picker agree.
 */
export const adminCanSeeCity = (cityScope: string[] | null | undefined, city: string): boolean =>
  !cityScope || cityScope.length === 0 || cityScope.includes(city);

// ---------------------------------------------------------------------------
// Trips, as the console reads them
// ---------------------------------------------------------------------------

/**
 * A trip with the one extra thing an ops map needs: where the driver actually
 * is. Null when no driver has been assigned, or when the driver's phone has
 * not reported a position.
 */
export interface AdminTrip extends TripDetails {
  driverLocation: GeoPoint | null;
  driverLocationUpdatedAt: IsoDateTime | null;
}

export interface AdminTripQuery extends TripQuery {
  /**
   * Restricts the result to these cities. Absent or empty means every city.
   * The API resolves a scoped admin's `cityScope` into this before it reaches
   * a repository, so a repository never has to know about permissions.
   */
  cities?: string[];
  /** Matches trip code, rider or driver name or phone, or the number plate. */
  search?: string;
}

/** Counters for the live board's header, over the cities the admin can see. */
export interface AdminTripCounts {
  requested: number;
  accepted: number;
  arrived: number;
  inProgress: number;
  /** Live trips with no driver assigned yet — the number ops acts on. */
  unassigned: number;
}

export interface AdminLiveBoard {
  trips: AdminTrip[];
  counts: AdminTripCounts;
  /** Cities this admin may look at; the full list when unscoped. */
  cities: string[];
  asOf: IsoDateTime;
}

export interface AdminUserWithScope extends AdminUser {
  permissions: readonly AdminPermission[];
}

/** What the API hands back from /admin/auth/me. */
export interface AdminProfile {
  admin: AdminUser;
  permissions: readonly AdminPermission[];
}

export interface AdminAuditQuery {
  actorId?: Uuid;
  fromDate?: IsoDateTime;
  toDate?: IsoDateTime;
  page?: number;
  pageSize?: number;
}
