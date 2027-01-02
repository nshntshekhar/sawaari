import type {
  AdminTrip,
  AdminSosAlert,
  AdminTripOffer,
  AdminUser,
  Driver,
  TripLocation,
  User,
  Vehicle,
  VehicleType,
} from '@sawaari/shared';
import adminUsersJson from './fixtures/admin-users.json';
import driversJson from './fixtures/drivers.json';
import tripsJson from './fixtures/trips.json';
import tripLocationsJson from './fixtures/trip-locations.json';
import sosAlertsJson from './fixtures/sos-alerts.json';
import tripOffersJson from './fixtures/trip-offers.json';
import vehicleTypesJson from './fixtures/vehicle-types.json';

/**
 * The console's mock data source.
 *
 * These files are generated, not written: the seed files load into a
 * real Postgres, backend/tools/generate-fixtures.js reads it back, and
 * admin/tools/generate-fixtures.mjs hydrates the console's view of it. So the
 * ₹90 trip here is the ₹90 the database's own trigger computed.
 *
 * Timestamps are rebased onto the current day at load, exactly as the
 * backend's loader does, so the live board is never empty because the seed
 * grew old.
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const CANONICAL_TRIP_CODE = 'SWR-PAT001';

/** Midnight in Asia/Kolkata for the day containing `epochMs`, as a UTC epoch. */
const istDayStart = (epochMs: number): number =>
  Math.floor((epochMs + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;

function computeShiftMs(): number {
  const reference = (tripsJson as Array<{ tripCode: string; requestedAt: string }>).find(
    (trip) => trip.tripCode === CANONICAL_TRIP_CODE,
  );
  if (!reference) return 0;
  return istDayStart(Date.now()) - istDayStart(Date.parse(reference.requestedAt));
}

const SHIFT_MS = computeShiftMs();

/**
 * Driver positions are shifted so the freshest fix lands on now, rather than
 * being moved whole days like everything else. A GPS fix pinned to the hour
 * the fixtures were generated would have the board reporting every driver as
 * last seen hours ago. Relative recency is preserved, so the driver who was
 * twenty seconds old stays twenty seconds old. Recomputed per load, because
 * a tab left open all afternoon would otherwise drift back out of date.
 */
function computeLocationShiftMs(): number {
  // The console's fixtures nest the driver inside an application record.
  const freshest = (
    driversJson as unknown as Array<{ driver: { locationUpdatedAt: string | null } }>
  ).reduce(
    (latest, application) =>
      application.driver.locationUpdatedAt
        ? Math.max(latest, Date.parse(application.driver.locationUpdatedAt))
        : latest,
    0,
  );
  return freshest === 0 ? SHIFT_MS : Date.now() - freshest;
}

let locationShiftMs = computeLocationShiftMs();

const TIMESTAMP_KEYS = new Set([
  'createdAt',
  'updatedAt',
  'requestedAt',
  'acceptedAt',
  'arrivedAt',
  'startedAt',
  'completedAt',
  'cancelledAt',
  'otpVerifiedAt',
  'locationUpdatedAt',
  'offeredAt',
  'acknowledgedAt',
  'resolvedAt',
  'respondedAt',
  'expiresAt',
  'driverLocationUpdatedAt',
  'lastActiveAt',
  'lastLoginAt',
  'phoneVerifiedAt',
  'emailVerifiedAt',
  'onboardedAt',
  'verifiedAt',
  'recordedAt',
]);

const shiftIso = (value: string): string => new Date(Date.parse(value) + SHIFT_MS).toISOString();

function rebaseValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(rebaseValue);
  if (value === null || typeof value !== 'object') return value;

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] =
      key === 'locationUpdatedAt' && typeof item === 'string'
        ? new Date(Date.parse(item) + locationShiftMs).toISOString()
        : TIMESTAMP_KEYS.has(key) && typeof item === 'string'
          ? shiftIso(item)
          : rebaseValue(item);
  }
  return out;
}

const rebase = <T,>(rows: readonly unknown[]): T[] => rows.map((row) => rebaseValue(row)) as T[];

/**
 * A driver as they arrive in the verification queue: the raw rows, not a
 * finished AdminDriver. Document status is worked out at read time, because
 * how close an expiry date is depends on when you look.
 */
export interface MockDriverApplication {
  driver: Driver;
  user: User | null;
  vehicles: Vehicle[];
}

export interface MockStore {
  admins: AdminUser[];
  trips: AdminTrip[];
  drivers: MockDriverApplication[];
  vehicleTypes: VehicleType[];
  tripLocations: TripLocation[];
  tripOffers: AdminTripOffer[];
  sosAlerts: AdminSosAlert[];
}

let store: MockStore | null = null;

export function mockStore(): MockStore {
  if (store === null) locationShiftMs = computeLocationShiftMs();
  store ??= {
    admins: rebase<AdminUser>(adminUsersJson),
    trips: rebase<AdminTrip>(tripsJson),
    drivers: rebase<MockDriverApplication>(driversJson),
    vehicleTypes: vehicleTypesJson as VehicleType[],
    tripLocations: rebase<TripLocation>(tripLocationsJson),
    tripOffers: rebase<AdminTripOffer>(tripOffersJson),
    sosAlerts: rebase<AdminSosAlert>(sosAlertsJson),
  };
  return store;
}

/** Test helper: forget every mutation the mock services made. */
export function resetMockStore(): void {
  store = null;
}
