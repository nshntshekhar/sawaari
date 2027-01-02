import type { GeoPoint, IsoDate, IsoDateTime, Uuid } from './common';
import type {
  AdminRole,
  DriverAvailability,
  DriverVerificationStatus,
  SosStatus,
  TripStatus,
} from './enums';
import type { AuthTokens } from './auth';
import type { AdminUser } from './support';
import type { TripDetails, TripQuery } from './trip';
import type { SosAlert } from './support';
import type { TripOffer } from './dispatch';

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

/**
 * One dispatch offer as the console shows it.
 *
 * The offer itself carries only ids; an operator reading "why did this ride
 * take four minutes to get a driver" needs the names. Resolved by the API, not
 * by a join in the offer repository, so the dispatch tables stay unaware of the
 * console.
 */
export interface AdminTripOffer extends TripOffer {
  driverName: string;
  driverPhone: string;
  vehicleRegistration: string | null;
  /** Seconds between the offer going out and the driver answering it. */
  secondsToAnswer: number | null;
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

// ---------------------------------------------------------------------------
// Driver verification
// ---------------------------------------------------------------------------

/**
 * One document an operator checks before a driver may carry anyone.
 *
 * The schema stores numbers and expiry dates, not scans: `drivers` has
 * `license_photo_url` and nothing else, and `vehicles` has no image columns at
 * all. So a document here is "a number, an expiry date and whether that date
 * has passed" — which is what actually decides whether someone may drive.
 * Reviewing uploaded images needs a documents table and a storage provider;
 * that is MOB-04 and a migration, not something to fake here.
 */
export interface AdminDocument {
  /** 'Driving licence', 'Registration certificate', 'Insurance', … */
  label: string;
  /**
   * Whether its absence should stop an application.
   *
   * A licence is required of everyone. A permit is not: the schema makes
   * `vehicles.permit_number` nullable, and a two-wheeler in Bihar generally
   * carries none — so showing a bike as non-compliant for lacking one would
   * train operators to ignore the flag. An optional document that is absent
   * is reported, not condemned.
   */
  required: boolean;
  /** Licence number, RC number, policy number. Null when not captured. */
  reference: string | null;
  /** ISO date, or null when the document never expires or was not captured. */
  expiry: IsoDate | null;
  status: DocumentStatus;
  /** Negative once expired. Null when there is no expiry date. */
  daysToExpiry: number | null;
  /** A scan, where one exists. Only the licence has a column for it today. */
  photoUrl: string | null;
}

export const DOCUMENT_STATUS = [
  'missing',
  'expired',
  'expiring',
  'valid',
  'not_on_file',
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUS)[number];

/** Inside this many days of expiry, a document is worth chasing. */
export const DOCUMENT_EXPIRY_WARNING_DAYS = 45;

export function documentStatus(
  expiry: IsoDate | null,
  reference: string | null,
  at: Date = new Date(),
  required = true,
): { status: DocumentStatus; daysToExpiry: number | null } {
  if (!reference && !expiry) {
    return { status: required ? 'missing' : 'not_on_file', daysToExpiry: null };
  }
  if (!expiry) return { status: 'valid', daysToExpiry: null };

  const days = Math.floor((Date.parse(`${expiry}T00:00:00Z`) - at.getTime()) / 86_400_000);
  if (days < 0) return { status: 'expired', daysToExpiry: days };
  if (days <= DOCUMENT_EXPIRY_WARNING_DAYS) return { status: 'expiring', daysToExpiry: days };
  return { status: 'valid', daysToExpiry: days };
}

/** A driver as the verification queue shows them. */
export interface AdminDriver {
  id: Uuid;
  userId: Uuid;
  fullName: string;
  phone: string;
  email: string | null;
  profilePhotoUrl: string | null;
  city: string;
  district: string | null;
  state: string;
  pincode: string | null;
  addressLine: string | null;
  dateOfBirth: IsoDate | null;

  verificationStatus: DriverVerificationStatus;
  verifiedAt: IsoDateTime | null;
  verifiedByAdminId: Uuid | null;
  verifiedByAdminName: string | null;
  rejectionReason: string | null;
  availability: DriverAvailability;

  licenseNumber: string;
  licenseExpiry: IsoDate;
  licensePhotoUrl: string | null;
  aadhaarLast4: string | null;
  aadhaarVerified: boolean;

  /** Payout details, present only to roles that may see them. */
  upiId: string | null;
  bankAccountLast4: string | null;

  ratingAverage: number;
  totalTrips: number;
  createdAt: IsoDateTime;
  onboardedAt: IsoDateTime | null;

  vehicles: AdminDriverVehicle[];
  /** Licence plus every vehicle document, each with its expiry worked out. */
  documents: AdminDocument[];
  /**
   * True when a required document is absent or any document has expired —
   * the queue's headline, and what stops approval.
   */
  hasBlockingDocumentIssue: boolean;
}

export interface AdminDriverVehicle {
  id: Uuid;
  registrationNumber: string;
  make: string | null;
  model: string | null;
  colour: string | null;
  manufactureYear: number | null;
  vehicleTypeName: string;
  status: string;
  isActive: boolean;
}

export interface AdminDriverQuery {
  status?: DriverVerificationStatus | DriverVerificationStatus[];
  cities?: string[];
  /** Matches name, phone, licence number or a number plate. */
  search?: string;
  page?: number;
  pageSize?: number;
}

/** Counters for the queue's header. */
export interface AdminVerificationCounts {
  pending: number;
  documentsSubmitted: number;
  verified: number;
  rejected: number;
  suspended: number;
  /** Awaiting a decision: pending + documents_submitted. */
  awaitingReview: number;
}

export interface AdminDriverBoard {
  drivers: AdminDriver[];
  counts: AdminVerificationCounts;
  cities: string[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// ---------------------------------------------------------------------------
// SOS
// ---------------------------------------------------------------------------

/**
 * A panic-button alert as the inbox shows it.
 *
 * The alert row itself holds ids and a status. An operator answering one needs
 * to know who is in trouble, where, and which ride they are on — so the names,
 * the phone numbers and the trip are resolved by the API before the console
 * ever sees it. The phone numbers are the point: the first thing an operator
 * does is call somebody.
 */
export interface AdminSosAlert extends SosAlert {
  /** 'Priya Singh' — the rider or driver who pressed the button. */
  raisedByName: string;
  raisedByPhone: string;
  tripCode: string | null;
  /** Null for an alert raised outside a ride. */
  city: string | null;
  tripStatus: TripStatus | null;
  /** The other party on the ride, if there is one. */
  counterpartName: string | null;
  counterpartPhone: string | null;
  vehicleRegistration: string | null;
  /** Who acknowledged it, resolved for display. */
  acknowledgedByName: string | null;
  /** Seconds the alert has been open, or how long it took to close. */
  secondsOpen: number;
}

/** Counters for the inbox header. Open is the only one that matters at 2am. */
export interface AdminSosCounts {
  raised: number;
  acknowledged: number;
  resolved: number;
  falseAlarm: number;
  /** raised + acknowledged — the ones still needing somebody. */
  open: number;
}

export interface AdminSosBoard {
  alerts: AdminSosAlert[];
  counts: AdminSosCounts;
  cities: string[];
}

export interface AdminSosQuery {
  status?: SosStatus | SosStatus[];
  cities?: string[];
  /** Include closed alerts. The inbox defaults to open ones only. */
  includeClosed?: boolean;
}

export interface ResolveSosInput {
  /**
   * What it turned out to be. Written into the permanent record and read back
   * long afterwards, which is why the minimum length is enforced in the
   * database and not only here.
   */
  resolutionNote: string;
  /** True closes it as a false alarm rather than a genuine incident. */
  falseAlarm?: boolean;
}

/** Matches fn_sos_alerts_validate. Both sides refuse a shorter reason. */
export const MIN_SOS_RESOLUTION_LENGTH = 10;

export interface RejectDriverInput {
  /** Shown to the driver, so it has to say what to fix. */
  reason: string;
}

/** Why a rejection reason has to be more than a shrug. */
export const MIN_REJECTION_REASON_LENGTH = 10;
export const MAX_REJECTION_REASON_LENGTH = 500;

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
