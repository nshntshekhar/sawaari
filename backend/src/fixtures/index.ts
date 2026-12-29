/**
 * The mock data source.
 *
 * These JSON files were generated directly from a database loaded with
 * database/schema.sql + database/seed_data.sql, so the fixtures and the real
 * tables agree row for row — including the ₹90 fare and the ₹76.50 driver
 * earning, which the database's own trigger computed.
 *
 * Regenerate after changing the seed:
 *   npm run db:reset && node tools/generate-fixtures.js
 *
 * Timestamps are rebased onto the current day at load time so the driver
 * Earnings screen always has a populated "today" without the fixtures going
 * stale.
 */
import {
  AdminUser,
  CommissionSetting,
  Driver,
  FareRule,
  Payment,
  PromoCode,
  Rating,
  RideRequest,
  SurgeRule,
  Trip,
  User,
  Vehicle,
  VehicleType,
  Wallet,
  WalletTransaction,
} from '@sawaari/shared';
import { CANONICAL_TRIP } from '@sawaari/shared';

import adminUsersJson from './admin-users.json';
import commissionSettingsJson from './commission-settings.json';
import driversJson from './drivers.json';
import fareRulesJson from './fare-rules.json';
import paymentsJson from './payments.json';
import promoCodesJson from './promo-codes.json';
import ratingsJson from './ratings.json';
import rideRequestsJson from './ride-requests.json';
import surgePricingJson from './surge-pricing.json';
import tripsJson from './trips.json';
import usersJson from './users.json';
import vehicleTypesJson from './vehicle-types.json';
import vehiclesJson from './vehicles.json';
import walletTransactionsJson from './wallet-transactions.json';
import walletsJson from './wallets.json';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Midnight in Asia/Kolkata for the day containing `epochMs`, as a UTC epoch. */
const istDayStart = (epochMs: number): number =>
  Math.floor((epochMs + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;

/**
 * How far to move every fixture timestamp so the reference trip lands on
 * today. Whole days, so times of day stay exactly as seeded.
 */
function computeShiftMs(): number {
  const reference = (tripsJson as Array<{ tripCode: string; requestedAt: string }>).find(
    (trip) => trip.tripCode === CANONICAL_TRIP.tripCode,
  );
  if (!reference) return 0;
  return istDayStart(Date.now()) - istDayStart(Date.parse(reference.requestedAt));
}

const SHIFT_MS = computeShiftMs();

/** Keys holding a full timestamp. Date-only columns are deliberately absent. */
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
  'expiresAt',
  'paidAt',
  'refundedAt',
  'locationUpdatedAt',
  'lastActiveAt',
  'phoneVerifiedAt',
  'emailVerifiedAt',
  'onboardedAt',
  'verifiedAt',
  'recordedAt',
  'readAt',
  'sentAt',
  'resolvedAt',
  'acknowledgedAt',
]);

const shiftIso = (value: string): string => new Date(Date.parse(value) + SHIFT_MS).toISOString();

/**
 * Deep clone with timestamps rebased. Cloning matters: each mock repository
 * mutates its own array, and a shared reference would let one test leak into
 * the next.
 */
function rebase<T>(rows: readonly unknown[]): T[] {
  return rows.map((row) => rebaseValue(row)) as T[];
}

function rebaseValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(rebaseValue);
  if (value === null || typeof value !== 'object') return value;

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] =
      TIMESTAMP_KEYS.has(key) && typeof item === 'string' ? shiftIso(item) : rebaseValue(item);
  }
  return out;
}

/** A fresh, independent copy of the seed. Mock repositories call this once. */
export function loadFixtures(): {
  adminUsers: AdminUser[];
  vehicleTypes: VehicleType[];
  users: User[];
  drivers: Driver[];
  vehicles: Vehicle[];
  fareRules: FareRule[];
  commissionSettings: CommissionSetting[];
  surgeRules: SurgeRule[];
  promoCodes: PromoCode[];
  trips: Trip[];
  rideRequests: RideRequest[];
  wallets: Wallet[];
  walletTransactions: WalletTransaction[];
  payments: Payment[];
  ratings: Rating[];
} {
  return {
    adminUsers: rebase<AdminUser>(adminUsersJson),
    vehicleTypes: rebase<VehicleType>(vehicleTypesJson),
    users: rebase<User>(usersJson),
    drivers: rebase<Driver>(driversJson),
    vehicles: rebase<Vehicle>(vehiclesJson),
    fareRules: rebase<FareRule>(fareRulesJson),
    commissionSettings: rebase<CommissionSetting>(commissionSettingsJson),
    surgeRules: rebase<SurgeRule>(surgePricingJson),
    promoCodes: rebase<PromoCode>(promoCodesJson),
    trips: rebase<Trip>(tripsJson),
    rideRequests: rebase<RideRequest>(rideRequestsJson),
    wallets: rebase<Wallet>(walletsJson),
    walletTransactions: rebase<WalletTransaction>(walletTransactionsJson),
    payments: rebase<Payment>(paymentsJson),
    ratings: rebase<Rating>(ratingsJson),
  };
}

export type Fixtures = ReturnType<typeof loadFixtures>;

/**
 * One shared in-memory store for the whole process.
 *
 * Mock repositories are separate classes but they must see each other's
 * writes — accepting a trip has to be visible to the driver repository's
 * availability check, exactly as it would be in one database.
 */
let store: Fixtures | null = null;

export function fixtureStore(): Fixtures {
  store ??= loadFixtures();
  return store;
}

/** Test helper: forget every mutation the mock repositories made. */
export function resetFixtureStore(): void {
  store = null;
}
