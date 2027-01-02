import {
  LIVE_TRIP_STATUSES,
  MAX_REJECTION_REASON_LENGTH,
  MIN_REJECTION_REASON_LENGTH,
  adminCanSeeCity,
  buildDocuments,
  permissionsForRole,
  type AdminDriver,
  type AdminDriverBoard,
  type AdminDriverQuery,
  type AdminVerificationCounts,
  type DriverVerificationStatus,
  type AdminLiveBoard,
  type AdminProfile,
  type AdminSession,
  type AdminTrip,
  type AdminTripCounts,
  type AdminTripQuery,
  type AdminUser,
  type Paginated,
  type AdminSosAlert,
  type AdminSosBoard,
  type AdminSosQuery,
  type AdminTripOffer,
  type ResolveSosInput,
  type SosStatus,
  MIN_SOS_RESOLUTION_LENGTH,
  type TripLocation,
  type TripStatusHistoryEntry,
  type Uuid,
} from '@sawaari/shared';
import { clearSession, readSession, writeSession } from '../session-store';
import type {
  IAdminAuthService,
  IAdminDriversService,
  IAdminSosService,
  IAdminTripsService,
  Services,
} from '../types';
import { ServiceError } from '../types';
import { mockStore, type MockDriverApplication } from './store';

/**
 * The console without a backend.
 *
 * This is not a stub that returns whatever the screen wants. It reproduces
 * the rules the API enforces — wrong password is a 401, a city outside your
 * scope is a 403, a scoped operator sees only their cities — because a mock
 * that is more permissive than the server is worse than no mock: it lets a
 * bug reach production looking green.
 */

/** Every demo console account shares this password; see demo_data.sql. */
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

  async locations(id: Uuid): Promise<TripLocation[]> {
    await sleep(LATENCY_MS / 2);
    const trip = await this.findOne(id);
    return mockStore()
      .tripLocations.filter((point) => point.tripId === trip.id)
      .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  }

  async offers(id: Uuid): Promise<AdminTripOffer[]> {
    await sleep(LATENCY_MS / 2);
    const trip = await this.findOne(id);
    return mockStore()
      .tripOffers.filter((offer) => offer.tripId === trip.id)
      .sort((a, b) => a.wave - b.wave || a.distanceMetres - b.distanceMetres);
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


/**
 * Driver verification without a backend.
 *
 * Reproduces what the API refuses, not what the screen would like: an expired
 * document blocks approval, a rejection needs a usable reason, a driver on a
 * trip cannot be re-decided, and a scoped operator sees only their cities.
 */
class MockDriversService implements IAdminDriversService {
  async board(query: AdminDriverQuery): Promise<AdminDriverBoard> {
    await sleep(LATENCY_MS);
    const admin = currentAdmin();
    const cities = resolveCities(admin, query.cities);
    const statuses = query.status
      ? Array.isArray(query.status)
        ? query.status
        : [query.status]
      : null;
    const needle = query.search?.trim().toLowerCase() ?? '';

    const inScope = mockStore().drivers.filter((row) =>
      cities ? cities.includes(row.driver.city) : true,
    );

    const matched = inScope
      .filter((row) => (statuses ? statuses.includes(row.driver.verificationStatus) : true))
      .filter((row) => (needle ? matchesDriverSearch(row, needle) : true))
      // Oldest application first: whoever has waited longest is at the top.
      .sort((a, b) => Date.parse(a.driver.createdAt) - Date.parse(b.driver.createdAt));

    const page = Math.max(query.page ?? 1, 1);
    const pageSize = Math.min(Math.max(query.pageSize ?? 20, 1), 200);

    return {
      drivers: matched
        .slice((page - 1) * pageSize, page * pageSize)
        .map((row) => toAdminDriver(row)),
      counts: countByVerification(inScope),
      cities: visibleCities(admin),
      page,
      pageSize,
      total: matched.length,
      totalPages: Math.max(Math.ceil(matched.length / pageSize), 1),
    };
  }

  async findOne(id: Uuid): Promise<AdminDriver> {
    await sleep(LATENCY_MS / 2);
    return toAdminDriver(requireApplication(currentAdmin(), id));
  }

  async verify(id: Uuid): Promise<AdminDriver> {
    await sleep(LATENCY_MS);
    const admin = currentAdmin();
    const row = requireApplication(admin, id);
    if (row.driver.verificationStatus === 'verified') return toAdminDriver(row);

    assertDecidable(row);

    const expired = toAdminDriver(row).documents.filter(
      (document) => document.status === 'expired',
    );
    if (expired.length > 0) {
      throw new ServiceError(
        403,
        `Cannot verify: ${expired.map((document) => document.label).join(', ')} ` +
          `${expired.length === 1 ? 'has' : 'have'} expired. Ask the driver to re-submit.`,
        'SAWAARI_FORBIDDEN',
      );
    }

    const now = new Date().toISOString();
    row.driver.verificationStatus = 'verified';
    row.driver.verifiedAt = now;
    row.driver.rejectionReason = null;
    row.driver.onboardedAt ??= now;
    row.driver.updatedAt = now;
    decidedBy.set(row.driver.id, admin.id);

    return toAdminDriver(row);
  }

  async reject(id: Uuid, reason: string): Promise<AdminDriver> {
    await sleep(LATENCY_MS);
    const admin = currentAdmin();
    const row = requireApplication(admin, id);
    assertDecidable(row);

    const trimmed = reason.trim();
    if (trimmed.length < MIN_REJECTION_REASON_LENGTH) {
      throw new ServiceError(
        400,
        `A rejection reason must be at least ${MIN_REJECTION_REASON_LENGTH} characters — the ` +
          'driver is shown it, so it has to say what to fix.',
        'SAWAARI_FORBIDDEN',
      );
    }

    row.driver.verificationStatus = 'rejected';
    row.driver.rejectionReason = trimmed.slice(0, MAX_REJECTION_REASON_LENGTH);
    row.driver.verifiedAt = null;
    row.driver.availability = 'offline';
    row.driver.updatedAt = new Date().toISOString();
    decidedBy.set(row.driver.id, admin.id);

    return toAdminDriver(row);
  }
}

/** Who last decided each driver, for the length of a mock session. */
const decidedBy = new Map<Uuid, Uuid>();

function requireApplication(admin: AdminUser, id: Uuid): MockDriverApplication {
  const row = mockStore().drivers.find((candidate) => candidate.driver.id === id);
  if (!row) throw new ServiceError(404, `Driver ${id} was not found`, 'SAWAARI_NOT_FOUND');
  assertCityVisible(admin, row.driver.city);
  return row;
}

function assertDecidable(row: MockDriverApplication): void {
  if (row.driver.availability === 'on_trip') {
    throw new ServiceError(
      403,
      'This driver is on a trip. Wait for it to finish before changing their verification.',
      'SAWAARI_FORBIDDEN',
    );
  }
  if (row.driver.verificationStatus === 'suspended') {
    throw new ServiceError(
      403,
      'This driver is suspended. Lift the suspension before verifying them.',
      'SAWAARI_FORBIDDEN',
    );
  }
}

function matchesDriverSearch(row: MockDriverApplication, needle: string): boolean {
  return [
    row.user?.fullName,
    row.user?.phone,
    row.driver.licenseNumber,
    ...row.vehicles.map((vehicle) => vehicle.registrationNumber),
  ]
    .filter((value): value is string => typeof value === 'string')
    .some((value) => value.toLowerCase().includes(needle));
}

function countByVerification(
  rows: readonly MockDriverApplication[],
): AdminVerificationCounts {
  const count = (status: DriverVerificationStatus): number =>
    rows.filter((row) => row.driver.verificationStatus === status).length;

  const pending = count('pending');
  const documentsSubmitted = count('documents_submitted');
  return {
    pending,
    documentsSubmitted,
    verified: count('verified'),
    rejected: count('rejected'),
    suspended: count('suspended'),
    awaitingReview: pending + documentsSubmitted,
  };
}

function toAdminDriver(row: MockDriverApplication): AdminDriver {
  const { driver, user, vehicles } = row;
  const documents = buildDocuments(driver, vehicles, mockStore().vehicleTypes);
  const decidedByAdminId = decidedBy.get(driver.id) ?? null;
  const decidedByAdmin = decidedByAdminId
    ? mockStore().admins.find((admin) => admin.id === decidedByAdminId)
    : undefined;

  return {
    id: driver.id,
    userId: driver.userId,
    fullName: user?.fullName ?? 'Unknown',
    phone: user?.phone ?? '',
    email: user?.email ?? null,
    profilePhotoUrl: user?.profilePhotoUrl ?? null,
    city: driver.city,
    district: driver.district,
    state: driver.state,
    pincode: driver.pincode,
    addressLine: driver.addressLine,
    dateOfBirth: driver.dateOfBirth,

    verificationStatus: driver.verificationStatus,
    verifiedAt: driver.verifiedAt,
    verifiedByAdminId: decidedByAdminId,
    verifiedByAdminName: decidedByAdmin?.fullName ?? null,
    rejectionReason: driver.rejectionReason,
    availability: driver.availability,

    licenseNumber: driver.licenseNumber,
    licenseExpiry: driver.licenseExpiry,
    licensePhotoUrl: null,
    aadhaarLast4: driver.aadhaarLast4,
    aadhaarVerified: driver.aadhaarVerified,

    upiId: driver.upiId,
    bankAccountLast4: driver.bankAccountLast4,

    ratingAverage: driver.ratingAverage,
    totalTrips: driver.totalTrips,
    createdAt: driver.createdAt,
    onboardedAt: driver.onboardedAt,

    vehicles: vehicles.map((vehicle) => ({
      id: vehicle.id,
      registrationNumber: vehicle.registrationNumber,
      make: vehicle.make,
      model: vehicle.model,
      colour: vehicle.colour,
      manufactureYear: vehicle.manufactureYear,
      vehicleTypeName:
        mockStore().vehicleTypes.find((type) => type.id === vehicle.vehicleTypeId)?.name ??
        'Unknown',
      status: vehicle.status,
      isActive: vehicle.id === driver.activeVehicleId,
    })),
    documents,
    hasBlockingDocumentIssue: documents.some(
      (document) => document.status === 'expired' || document.status === 'missing',
    ),
  };
}


/**
 * The inbox, with the rules the database enforces.
 *
 * Reproduced rather than trusted to the screen, for the same reason every
 * other mock here does it: an alert that can be closed without being picked
 * up, or closed with no reason, would pass in fixtures mode and fail against
 * the API — and this is the one screen where that matters most.
 */
class MockSosService implements IAdminSosService {
  async board(query: AdminSosQuery = {}): Promise<AdminSosBoard> {
    await sleep(LATENCY_MS / 2);
    const admin = currentAdmin();

    const statuses: SosStatus[] = query.status
      ? (Array.isArray(query.status) ? query.status : [query.status])
      : query.includeClosed
        ? []
        : ['raised', 'acknowledged'];

    // An alert raised outside a ride has no city. It goes to every operator
    // rather than none — the same call the API makes.
    const visible = mockStore().sosAlerts.filter(
      (alert) => alert.city === null || adminCanSeeCity(admin.cityScope, alert.city),
    );

    const alerts = visible
      .filter((alert) => statuses.length === 0 || statuses.includes(alert.status))
      .map((alert) => ({ ...alert, secondsOpen: secondsOpen(alert) }))
      .sort(byUrgency);

    const count = (status: SosStatus): number =>
      visible.filter((alert) => alert.status === status).length;

    return {
      alerts,
      counts: {
        raised: count('raised'),
        acknowledged: count('acknowledged'),
        resolved: count('resolved'),
        falseAlarm: count('false_alarm'),
        open: count('raised') + count('acknowledged'),
      },
      cities: visibleCities(admin),
    };
  }

  async acknowledge(id: Uuid): Promise<AdminSosAlert> {
    await sleep(LATENCY_MS);
    const admin = currentAdmin();
    this.requireWrite(admin);
    const alert = this.require(id, admin);

    if (alert.status !== 'raised') {
      throw new ServiceError(
        409,
        alert.status === 'acknowledged'
          ? 'Another operator has already picked this alert up.'
          : `This alert is already ${alert.status.replace('_', ' ')}.`,
        'SAWAARI_SOS_INVALID_TRANSITION',
      );
    }

    alert.status = 'acknowledged';
    alert.acknowledgedByAdminId = admin.id;
    alert.acknowledgedByName = admin.fullName;
    alert.acknowledgedAt = new Date().toISOString();
    alert.updatedAt = alert.acknowledgedAt;
    return { ...alert, secondsOpen: secondsOpen(alert) };
  }

  async resolve(id: Uuid, input: ResolveSosInput): Promise<AdminSosAlert> {
    await sleep(LATENCY_MS);
    const admin = currentAdmin();
    this.requireWrite(admin);
    const alert = this.require(id, admin);

    if (alert.status !== 'acknowledged') {
      throw new ServiceError(
        409,
        alert.status === 'raised'
          ? 'Acknowledge this alert before closing it — somebody has to have looked at it.'
          : `This alert is already ${alert.status.replace('_', ' ')}.`,
        'SAWAARI_SOS_INVALID_TRANSITION',
      );
    }
    if (input.resolutionNote.trim().length < MIN_SOS_RESOLUTION_LENGTH) {
      throw new ServiceError(
        400,
        `Say what it turned out to be, in at least ${MIN_SOS_RESOLUTION_LENGTH} characters.`,
        'SAWAARI_SOS_NO_REASON',
      );
    }

    alert.status = input.falseAlarm ? 'false_alarm' : 'resolved';
    alert.resolutionNote = input.resolutionNote.trim();
    alert.resolvedAt = new Date().toISOString();
    alert.updatedAt = alert.resolvedAt;
    return { ...alert, secondsOpen: secondsOpen(alert) };
  }

  /**
   * The API puts this on the controller as a permission guard, so it fires
   * before anything is read. The mock has to refuse in the same order, or a
   * read-only operator learns the state of an alert they may not act on —
   * and, worse, the demo teaches them they can answer one.
   */
  private requireWrite(admin: AdminUser): void {
    if (!permissionsForRole(admin.role).includes('sos.write')) {
      throw new ServiceError(
        403,
        'Your account can read alerts but not answer them.',
        'SAWAARI_FORBIDDEN',
      );
    }
  }

  private require(id: Uuid, admin: AdminUser): AdminSosAlert {
    const alert = mockStore().sosAlerts.find((candidate) => candidate.id === id);
    if (!alert) throw new ServiceError(404, `SOS alert ${id} was not found`, 'SAWAARI_NOT_FOUND');
    if (alert.city !== null) assertCityVisible(admin, alert.city);
    return alert;
  }
}

/** Live alerts keep counting; closed ones are frozen at how long they took. */
const secondsOpen = (alert: AdminSosAlert): number =>
  Math.max(
    0,
    Math.round(
      ((alert.resolvedAt ? Date.parse(alert.resolvedAt) : Date.now()) -
        Date.parse(alert.createdAt)) /
        1000,
    ),
  );

/**
 * Nobody on it, then somebody on it, then done — oldest first within each. An
 * alert still waiting for anybody outranks one another operator has already
 * picked up. The same order the API applies.
 */
function byUrgency(a: AdminSosAlert, b: AdminSosAlert): number {
  const rank = (status: SosStatus): number =>
    status === 'raised' ? 0 : status === 'acknowledged' ? 1 : 2;
  const ra = rank(a.status);
  const rb = rank(b.status);
  if (ra !== rb) return ra - rb;
  if (ra === 2) return b.createdAt.localeCompare(a.createdAt);
  return a.createdAt.localeCompare(b.createdAt);
}

export const mockServices: Services = {
  auth: new MockAuthService(),
  trips: new MockTripsService(),
  drivers: new MockDriversService(),
  sos: new MockSosService(),
  kind: 'mock',
};
