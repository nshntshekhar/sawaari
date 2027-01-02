import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_IDS, LIVE_TRIP_STATUSES } from '@sawaari/shared';
import type { AdminDriver } from '@sawaari/shared';
import { mockServices } from '../src/services/mock';
import { resetMockStore } from '../src/services/mock/store';
import { clearSession } from '../src/services/session-store';
import { ServiceError } from '../src/services/types';

/**
 * The mock has to behave like the API, not like whatever the screens find
 * convenient — a wrong password is a 401, a city outside your scope is a 403,
 * and a scoped operator sees only their cities. These tests are the contract;
 * backend/test/admin-permissions.spec.ts asserts the same rules on the server.
 */

// The mock session lives in localStorage, which does not exist under Node.
const memoryStorage = (): Storage => {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
};

beforeEach(() => {
  vi.stubGlobal('window', { localStorage: memoryStorage() });
  clearSession();
  resetMockStore();
});

afterEach(() => {
  clearSession();
  vi.unstubAllGlobals();
});

const SUPER_ADMIN = 'amit.ranjan@sawaari.in';
const PATNA_OPS = 'kavita.sharma@sawaari.in';
const PASSWORD = 'Sawaari@123';

describe('mock sign-in', () => {
  it('returns a session and the role’s permissions', async () => {
    const session = await mockServices.auth.login(SUPER_ADMIN, PASSWORD);

    expect(session.admin.email).toBe(SUPER_ADMIN);
    expect(session.admin.role).toBe('super_admin');
    expect(session.tokenType).toBe('Bearer');
    expect(session.permissions).toContain('admins.manage');
  });

  it('refuses a wrong password with 401', async () => {
    await expect(mockServices.auth.login(SUPER_ADMIN, 'wrong')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('gives the same message for an unknown email as for a wrong password', async () => {
    const unknown = await mockServices.auth
      .login('nobody@sawaari.in', PASSWORD)
      .catch((error: ServiceError) => error.message);
    const wrong = await mockServices.auth
      .login(SUPER_ADMIN, 'wrong')
      .catch((error: ServiceError) => error.message);

    expect(unknown).toBe(wrong);
  });

  it('matches the email case-insensitively, as citext does', async () => {
    const session = await mockServices.auth.login(SUPER_ADMIN.toUpperCase(), PASSWORD);
    expect(session.admin.email).toBe(SUPER_ADMIN);
  });

  it('refuses every read until someone signs in', async () => {
    await expect(mockServices.trips.liveBoard()).rejects.toMatchObject({ status: 401 });
  });

  it('forgets the session on sign-out', async () => {
    await mockServices.auth.login(SUPER_ADMIN, PASSWORD);
    await mockServices.auth.logout();
    await expect(mockServices.auth.me()).rejects.toMatchObject({ status: 401 });
  });
});

describe('mock live board', () => {
  beforeEach(async () => {
    await mockServices.auth.login(SUPER_ADMIN, PASSWORD);
  });

  it('returns only live trips', async () => {
    const board = await mockServices.trips.liveBoard();

    expect(board.trips.length).toBeGreaterThan(0);
    for (const trip of board.trips) {
      expect(LIVE_TRIP_STATUSES).toContain(trip.status);
    }
  });

  it('counts each status and the unassigned ones', async () => {
    const board = await mockServices.trips.liveBoard();
    const { counts, trips } = board;

    expect(counts.requested + counts.accepted + counts.arrived + counts.inProgress).toBe(
      trips.length,
    );
    expect(counts.unassigned).toBe(trips.filter((trip) => trip.driverId === null).length);
  });

  it('includes the seeded unassigned trip, which is what ops acts on', async () => {
    const board = await mockServices.trips.liveBoard();
    const unassigned = board.trips.filter((trip) => trip.driverId === null);

    expect(unassigned.length).toBeGreaterThan(0);
    expect(unassigned[0]?.status).toBe('requested');
    expect(unassigned[0]?.driverLocation).toBeNull();
  });

  it('carries a driver position for assigned trips, for the map', async () => {
    const board = await mockServices.trips.liveBoard();
    const assigned = board.trips.filter((trip) => trip.driverId !== null);

    expect(assigned.length).toBeGreaterThan(0);
    for (const trip of assigned) {
      expect(trip.driverLocation).not.toBeNull();
      expect(trip.driverLocation?.latitude).toBeGreaterThan(20);
      expect(trip.driverLocation?.longitude).toBeGreaterThan(80);
    }
  });
});

describe('mock city scope', () => {
  it('limits a scoped operator to their cities', async () => {
    await mockServices.auth.login(PATNA_OPS, PASSWORD);
    const board = await mockServices.trips.liveBoard();

    expect(board.cities).toEqual(['Patna']);
    for (const trip of board.trips) expect(trip.city).toBe('Patna');
  });

  it('refuses a city outside the scope rather than returning nothing', async () => {
    await mockServices.auth.login(PATNA_OPS, PASSWORD);

    await expect(mockServices.trips.liveBoard('Gaya')).rejects.toMatchObject({ status: 403 });
  });

  it('lets an unscoped operator see every city', async () => {
    await mockServices.auth.login(SUPER_ADMIN, PASSWORD);
    const board = await mockServices.trips.liveBoard();

    expect(board.cities).toEqual(['Gaya', 'Muzaffarpur', 'Patna']);
  });
});

describe('mock trip search', () => {
  beforeEach(async () => {
    await mockServices.auth.login(SUPER_ADMIN, PASSWORD);
  });

  it('finds the canonical trip by its code and keeps its money intact', async () => {
    const page = await mockServices.trips.list({ search: 'SWR-PAT001' });

    expect(page.total).toBe(1);
    const trip = page.items[0];
    expect(trip?.totalFare).toBe(90);
    expect(trip?.commissionAmount).toBe(13.5);
    expect(trip?.driverEarning).toBe(76.5);
    expect(trip?.otp).toBe('3457');
    expect(trip?.driver?.fullName).toBe('Suresh Yadav');
    expect(trip?.driver?.vehicle?.registrationNumber).toBe('BR01PA1234');
  });

  it('searches by phone number and by number plate', async () => {
    const byPlate = await mockServices.trips.list({ search: 'BR01PA1234' });
    expect(byPlate.total).toBeGreaterThan(0);

    const byPhone = await mockServices.trips.list({ search: '9431012345' });
    expect(byPhone.total).toBeGreaterThan(0);
    for (const trip of byPhone.items) expect(trip.rider.phone).toContain('9431012345');
  });

  it('paginates and reports the totals', async () => {
    const first = await mockServices.trips.list({ pageSize: 2, page: 1 });

    expect(first.items).toHaveLength(2);
    expect(first.pageSize).toBe(2);
    expect(first.totalPages).toBe(Math.ceil(first.total / 2));

    const second = await mockServices.trips.list({ pageSize: 2, page: 2 });
    expect(second.items[0]?.id).not.toBe(first.items[0]?.id);
  });

  it('filters by status', async () => {
    const completed = await mockServices.trips.list({ status: 'completed', pageSize: 200 });

    expect(completed.total).toBeGreaterThan(0);
    for (const trip of completed.items) expect(trip.status).toBe('completed');
  });

  it('orders newest first', async () => {
    const page = await mockServices.trips.list({ pageSize: 200 });
    const times = page.items.map((trip) => Date.parse(trip.requestedAt));

    expect(times).toEqual([...times].sort((a, b) => b - a));
  });
});

describe('mock trip history', () => {
  beforeEach(async () => {
    await mockServices.auth.login(SUPER_ADMIN, PASSWORD);
  });

  it('reconstructs the status trail in order for a completed trip', async () => {
    const page = await mockServices.trips.list({ search: 'SWR-PAT001' });
    const tripId = page.items[0]?.id as string;

    const history = await mockServices.trips.history(tripId);

    expect(history.map((entry) => entry.toStatus)).toEqual([
      'requested',
      'accepted',
      'arrived',
      'in_progress',
      'completed',
    ]);
    const times = history.map((entry) => Date.parse(entry.createdAt));
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('404s on a trip that does not exist', async () => {
    await expect(
      mockServices.trips.findOne('00000000-0000-4000-8000-000000000000'),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe('mock trip detail', () => {
  beforeEach(async () => {
    await mockServices.auth.login(SUPER_ADMIN, PASSWORD);
  });

  it('returns the canonical ride’s GPS trail, oldest first and inside Patna', async () => {
    const trail = await mockServices.trips.locations(DEMO_IDS.trip.canonical);

    expect(trail.length).toBeGreaterThan(1);
    expect(trail.every((point) => point.tripId === DEMO_IDS.trip.canonical)).toBe(true);

    const times = trail.map((point) => Date.parse(point.recordedAt));
    expect(times).toEqual([...times].sort((a, b) => a - b));

    for (const point of trail) {
      expect(point.location.longitude).toBeGreaterThan(84);
      expect(point.location.longitude).toBeLessThan(86);
      expect(point.location.latitude).toBeGreaterThan(25);
      expect(point.location.latitude).toBeLessThan(26);
    }
  });

  it('returns an empty trail for a ride nobody has driven', async () => {
    expect(await mockServices.trips.locations(DEMO_IDS.trip.unassigned)).toEqual([]);
  });

  it('shows who was offered the ride nobody took, with names and plates', async () => {
    const offers = await mockServices.trips.offers(DEMO_IDS.trip.unassigned);

    expect(offers).toHaveLength(3);
    expect(offers.map((offer) => offer.status).sort()).toEqual(['declined', 'expired', 'expired']);

    const distances = offers.map((offer) => offer.distanceMetres);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));

    for (const offer of offers) {
      expect(offer.driverName).not.toBe('Unknown driver');
      expect(offer.vehicleRegistration).toMatch(/^BR\d{2}/);
    }

    expect(offers.find((offer) => offer.status === 'declined')?.secondsToAnswer).toBeGreaterThan(0);
  });

  it('has no dispatch history for a ride whose driver was assigned directly', async () => {
    expect(await mockServices.trips.offers(DEMO_IDS.trip.canonical)).toEqual([]);
  });

  it('applies the city scope to the trail and the dispatch history alike', async () => {
    const gaya = (await mockServices.trips.list({ pageSize: 100 })).items.find(
      (trip) => trip.city !== 'Patna',
    );
    expect(gaya).toBeDefined();

    await mockServices.auth.logout();
    await mockServices.auth.login(PATNA_OPS, PASSWORD);

    await expect(mockServices.trips.locations(gaya?.id as string)).rejects.toMatchObject({
      status: 403,
    });
    await expect(mockServices.trips.offers(gaya?.id as string)).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe('mock driver verification', () => {
  beforeEach(async () => {
    await mockServices.auth.login(SUPER_ADMIN, PASSWORD);
  });

  const byName = async (name: string): Promise<AdminDriver> => {
    const board = await mockServices.drivers.board({ search: name, pageSize: 200 });
    const driver = board.drivers.find((candidate) => candidate.fullName === name);
    if (!driver) throw new Error(`No seeded driver called ${name}`);
    return driver;
  };

  it('counts who is waiting on a decision', async () => {
    const board = await mockServices.drivers.board({ pageSize: 200 });

    expect(board.counts.awaitingReview).toBe(
      board.counts.pending + board.counts.documentsSubmitted,
    );
    expect(board.counts.awaitingReview).toBeGreaterThan(0);
  });

  it('puts whoever has waited longest first', async () => {
    const board = await mockServices.drivers.board({ pageSize: 200 });
    const times = board.drivers.map((driver) => Date.parse(driver.createdAt));

    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('works out expiry from today, not from when the fixture was written', async () => {
    const driver = await byName('Rekha Kumari');
    const insurance = driver.documents.find((document) => document.label.startsWith('Insurance'));

    expect(insurance?.status).toBe('expired');
    expect(insurance?.daysToExpiry).toBeLessThan(0);
    expect(driver.hasBlockingDocumentIssue).toBe(true);
  });

  it('refuses to verify a driver with an expired document, as the API does', async () => {
    const driver = await byName('Rekha Kumari');

    await expect(mockServices.drivers.verify(driver.id)).rejects.toMatchObject({ status: 403 });
  });

  it('verifies a clean application and records who decided', async () => {
    const before = await byName('Santosh Mahto');
    expect(before.verificationStatus).toBe('documents_submitted');

    const after = await mockServices.drivers.verify(before.id);

    expect(after.verificationStatus).toBe('verified');
    expect(after.verifiedAt).toEqual(expect.any(String));
    expect(after.verifiedByAdminName).toBe('Amit Ranjan');
  });

  it('will not take a one-word rejection reason', async () => {
    const driver = await byName('Santosh Mahto');

    await expect(mockServices.drivers.reject(driver.id, 'no')).rejects.toMatchObject({
      status: 400,
    });
  });

  it('rejects with a reason and takes the driver offline', async () => {
    const driver = await byName('Rekha Kumari');
    const reason = 'Insurance certificate has expired. Upload a current one and re-apply.';

    const after = await mockServices.drivers.reject(driver.id, reason);

    expect(after.verificationStatus).toBe('rejected');
    expect(after.rejectionReason).toBe(reason);
    expect(after.availability).toBe('offline');
  });

  it('shows an incomplete application as missing what it is missing', async () => {
    const driver = await byName('Imran Ansari');

    expect(driver.vehicles).toHaveLength(0);
    expect(driver.documents.find((document) => document.label.startsWith('Aadhaar'))?.status).toBe(
      'missing',
    );
  });

  it('scopes a city-limited operator to their city', async () => {
    await mockServices.auth.logout();
    await mockServices.auth.login(PATNA_OPS, PASSWORD);

    const board = await mockServices.drivers.board({ pageSize: 200 });

    expect(board.cities).toEqual(['Patna']);
    for (const driver of board.drivers) expect(driver.city).toBe('Patna');
  });

  it('refuses a driver in a city outside the scope', async () => {
    const gayaDriver = await byName('Rekha Kumari');

    await mockServices.auth.logout();
    await mockServices.auth.login(PATNA_OPS, PASSWORD);

    await expect(mockServices.drivers.findOne(gayaDriver.id)).rejects.toMatchObject({
      status: 403,
    });
  });
});
