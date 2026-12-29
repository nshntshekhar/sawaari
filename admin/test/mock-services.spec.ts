import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIVE_TRIP_STATUSES } from '@sawaari/shared';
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
