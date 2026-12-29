import {
  LIVE_TRIP_STATUSES,
  adminCanSeeCity,
  permissionsForRole,
  type AdminLiveBoard,
  type AdminProfile,
  type AdminSession,
  type AdminTrip,
  type AdminTripCounts,
  type AdminTripQuery,
  type AdminUser,
  type Paginated,
  type TripStatusHistoryEntry,
  type Uuid,
} from '@sawaari/shared';
import { clearSession, readSession, writeSession } from '../session-store';
import type { IAdminAuthService, IAdminTripsService, Services } from '../types';
import { ServiceError } from '../types';
import { mockStore } from './store';

/**
 * The console without a backend.
 *
 * This is not a stub that returns whatever the screen wants. It reproduces
 * the rules the API enforces — wrong password is a 401, a city outside your
 * scope is a 403, a scoped operator sees only their cities — because a mock
 * that is more permissive than the server is worse than no mock: it lets a
 * bug reach production looking green.
 */

/** Every seeded console account shares this password; see seed_data.sql. */
const DEMO_PASSWORD = 'Sawaari@123';

/** Matches the backend's JWT_ACCESS_EXPIRES_IN default of 15m. */
const ACCESS_TOKEN_TTL_SECONDS = 900;

/** Enough delay to see a loading state, not enough to be annoying. */
const LATENCY_MS = 180;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * A fake token that still carries who the holder is, so a page reload can
 * restore the session the way a real JWT would. Not signed and not a secret —
 * it never leaves the browser in mock mode.
 */
const encodeToken = (adminId: string): string => `mock.${adminId}`;
const decodeToken = (token: string): string | null =>
  token.startsWith('mock.') ? token.slice('mock.'.length) : null;

function currentAdmin(): AdminUser {
  const stored = readSession();
  const id = stored ? decodeToken(stored.accessToken) : null;
  const admin = id ? mockStore().admins.find((row) => row.id === id) : undefined;
  if (!admin) throw new ServiceError(401, 'Not signed in.');
  return admin;
}

function sessionFor(admin: AdminUser): AdminSession {
  return {
    accessToken: encodeToken(admin.id),
    refreshToken: encodeToken(admin.id),
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    tokenType: 'Bearer',
    admin,
    permissions: permissionsForRole(admin.role),
  };
}

class MockAuthService implements IAdminAuthService {
  async login(email: string, password: string): Promise<AdminSession> {
    await sleep(LATENCY_MS);
    const admin = mockStore().admins.find(
      (row) => row.email.toLowerCase() === email.trim().toLowerCase(),
    );
    // One message for both failures, as the API does, so the response cannot
    // be used to find out which operators exist.
    if (!admin || !admin.isActive || password !== DEMO_PASSWORD) {
      throw new ServiceError(401, 'That email and password do not match an active account.');
    }

    admin.lastLoginAt = new Date().toISOString();
    const session = sessionFor(admin);
    writeSession(session);
    return session;
  }

  async me(): Promise<AdminProfile> {
    await sleep(LATENCY_MS / 3);
    const admin = currentAdmin();
    return { admin, permissions: permissionsForRole(admin.role) };
  }

  async refresh(): Promise<AdminSession> {
    const admin = currentAdmin();
    const session = sessionFor(admin);
    writeSession(session);
    return session;
  }

  async logout(): Promise<void> {
    clearSession();
  }
}

class MockTripsService implements IAdminTripsService {
  async liveBoard(city?: string): Promise<AdminLiveBoard> {
    await sleep(LATENCY_MS);
    const admin = currentAdmin();
    const cities = resolveCities(admin, city ? [city] : undefined);

    const trips = mockStore()
      .trips.filter((trip) => LIVE_TRIP_STATUSES.includes(trip.status))
      .filter((trip) => (cities ? cities.includes(trip.city) : true))
      .sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));

    return {
      trips,
      counts: countByStatus(trips),
      cities: visibleCities(admin),
      asOf: new Date().toISOString(),
    };
  }

  async list(query: AdminTripQuery): Promise<Paginated<AdminTrip>> {
    await sleep(LATENCY_MS);
    const admin = currentAdmin();
    const cities = resolveCities(admin, query.cities);
    const statuses = query.status
      ? Array.isArray(query.status)
        ? query.status
        : [query.status]
      : null;
    const needle = query.search?.trim().toLowerCase() ?? '';

    const matched = mockStore()
      .trips.filter((trip) => (cities ? cities.includes(trip.city) : true))
      .filter((trip) => (statuses ? statuses.includes(trip.status) : true))
      .filter((trip) => (query.riderId ? trip.riderId === query.riderId : true))
      .filter((trip) => (query.driverId ? trip.driverId === query.driverId : true))
      .filter((trip) =>
        query.fromDate ? Date.parse(trip.requestedAt) >= Date.parse(query.fromDate) : true,
      )
      .filter((trip) =>
        query.toDate ? Date.parse(trip.requestedAt) <= Date.parse(query.toDate) : true,
      )
      .filter((trip) => (needle ? matchesSearch(trip, needle) : true))
      .sort((a, b) => Date.parse(b.requestedAt) - Date.parse(a.requestedAt));

    const page = Math.max(query.page ?? 1, 1);
    const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), 200);

    return {
      items: matched.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      total: matched.length,
      totalPages: Math.max(Math.ceil(matched.length / pageSize), 1),
    };
  }

  async findOne(id: Uuid): Promise<AdminTrip> {
    await sleep(LATENCY_MS / 2);
    const admin = currentAdmin();
    const trip = mockStore().trips.find((row) => row.id === id);
    if (!trip) throw new ServiceError(404, `Trip ${id} was not found`, 'SAWAARI_NOT_FOUND');
    assertCityVisible(admin, trip.city);
    return trip;
  }

  async history(id: Uuid): Promise<TripStatusHistoryEntry[]> {
    await sleep(LATENCY_MS / 2);
    const trip = await this.findOne(id);

    // The real history table is written by trg_trips_50_after_change, one row
    // per transition. The fixtures hold trips rather than their history, so
    // this reconstructs it from the timestamps the trip itself carries —
    // same shape, same order, same actors.
    const entries: TripStatusHistoryEntry[] = [];
    const push = (
      fromStatus: TripStatusHistoryEntry['fromStatus'],
      toStatus: TripStatusHistoryEntry['toStatus'],
      at: string | null,
      changedByType: TripStatusHistoryEntry['changedByType'],
    ): void => {
      if (!at) return;
      entries.push({
        id: entries.length + 1,
        tripId: trip.id,
        fromStatus,
        toStatus,
        changedByType,
        changedById: changedByType === 'rider' ? trip.riderId : trip.driverId,
        location: null,
        note: null,
        createdAt: at,
      });
    };

    push(null, 'requested', trip.requestedAt, 'rider');
    push('requested', 'accepted', trip.acceptedAt, 'driver');
    push('accepted', 'arrived', trip.arrivedAt, 'driver');
    push('arrived', 'in_progress', trip.startedAt, 'driver');
    push('in_progress', 'completed', trip.completedAt, 'driver');
    if (trip.cancelledAt) {
      push(
        entries[entries.length - 1]?.toStatus ?? 'requested',
        'cancelled',
        trip.cancelledAt,
        trip.cancelledByType ?? 'system',
      );
    }
    return entries;
  }
}

// ---------------------------------------------------------------------------
// The same scoping rules AdminTripsService applies on the server
// ---------------------------------------------------------------------------

function visibleCities(admin: AdminUser): string[] {
  if (admin.cityScope && admin.cityScope.length > 0) return [...admin.cityScope].sort();
  return [...new Set(mockStore().trips.map((trip) => trip.city))].sort();
}

function assertCityVisible(admin: AdminUser, city: string): void {
  if (!adminCanSeeCity(admin.cityScope, city)) {
    throw new ServiceError(403, `Your account does not cover ${city}.`, 'SAWAARI_FORBIDDEN');
  }
}

function resolveCities(admin: AdminUser, requested?: string[]): string[] | undefined {
  const scope = admin.cityScope;
  if (!requested || requested.length === 0) {
    return scope && scope.length > 0 ? [...scope] : undefined;
  }
  for (const city of requested) assertCityVisible(admin, city);
  return requested;
}

function matchesSearch(trip: AdminTrip, needle: string): boolean {
  return [
    trip.tripCode,
    trip.rider.fullName,
    trip.rider.phone,
    trip.driver?.fullName,
    trip.driver?.phone,
    trip.driver?.vehicle?.registrationNumber,
  ]
    .filter((value): value is string => typeof value === 'string')
    .some((value) => value.toLowerCase().includes(needle));
}

function countByStatus(trips: readonly AdminTrip[]): AdminTripCounts {
  return {
    requested: trips.filter((trip) => trip.status === 'requested').length,
    accepted: trips.filter((trip) => trip.status === 'accepted').length,
    arrived: trips.filter((trip) => trip.status === 'arrived').length,
    inProgress: trips.filter((trip) => trip.status === 'in_progress').length,
    unassigned: trips.filter((trip) => trip.driverId === null).length,
  };
}

export const mockServices: Services = {
  auth: new MockAuthService(),
  trips: new MockTripsService(),
  kind: 'mock',
};
