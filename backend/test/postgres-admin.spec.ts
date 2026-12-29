import { CANONICAL_TRIP, DEMO_IDS, LIVE_TRIP_STATUSES } from '@sawaari/shared';
import { useTestEnv } from './test-env';

useTestEnv({ USE_MOCK_DATA: 'false' });

import { AppConfig } from '../src/config/configuration';
import { DatabaseService } from '../src/database/database.service';
import { PostgresAdminRepository } from '../src/modules/admin/repositories/postgres-admin.repository';
import { PostgresTripRepository } from '../src/modules/trips/repositories/postgres-trip.repository';
import { MockAdminRepository } from '../src/modules/admin/repositories/mock-admin.repository';
import { MockTripRepository } from '../src/modules/trips/repositories/mock-trip.repository';

/**
 * The console's two new repositories against a real database, and against
 * their mocks.
 *
 * The last block is the one that matters: the same query put to the Postgres
 * implementation and the mock has to come back the same, because the console
 * is written once and runs against both. Point PARITY_DATABASE_URL at a
 * database freshly loaded with schema.sql and seed_data.sql.
 */
const DATABASE_URL = process.env.PARITY_DATABASE_URL ?? '';
const describeIfDb = DATABASE_URL ? describe : describe.skip;

/**
 * postgres-repositories.spec.ts cancels the live trips of these three riders
 * so it can create its own, and trips are never deleted. Any comparison
 * against the untouched fixtures therefore has to leave them out, or it
 * passes or fails depending on which suite ran first.
 */
const RIDERS_OTHER_SUITES_MUTATE: readonly string[] = [
  DEMO_IDS.user.rahulKumar,
  DEMO_IDS.user.priyaSingh,
  DEMO_IDS.user.anjaliVerma,
];

const stable = <T extends { riderId: string; tripCode: string }>(trips: readonly T[]): string[] =>
  trips
    .filter((trip) => !RIDERS_OTHER_SUITES_MUTATE.includes(trip.riderId))
    .map((trip) => trip.tripCode)
    .sort();

const SUPER_ADMIN = 'amit.ranjan@sawaari.in';
const PATNA_OPS = 'kavita.sharma@sawaari.in';
const PASSWORD = 'Sawaari@123';

describeIfDb('Postgres admin repositories', () => {
  let db: DatabaseService;
  let admins: PostgresAdminRepository;
  let trips: PostgresTripRepository;

  beforeAll(() => {
    const config = {
      useMockData: false,
      databaseUrl: DATABASE_URL,
      databasePoolMax: 5,
      databaseSsl: false,
    } as unknown as AppConfig;

    db = new DatabaseService(config);
    db.onModuleInit();
    admins = new PostgresAdminRepository(db);
    trips = new PostgresTripRepository(db);
  });

  afterAll(async () => {
    await db.dispose();
  });

  describe('credentials', () => {
    it('accepts the seeded password, which pgcrypto hashed', async () => {
      const admin = await admins.verifyCredentials(SUPER_ADMIN, PASSWORD);

      expect(admin).not.toBeNull();
      expect(admin?.role).toBe('super_admin');
      expect(admin?.cityScope).toBeNull();
    });

    it('rejects a wrong password', async () => {
      expect(await admins.verifyCredentials(SUPER_ADMIN, 'not-the-password')).toBeNull();
    });

    it('matches the email case-insensitively, because the column is citext', async () => {
      const admin = await admins.verifyCredentials(SUPER_ADMIN.toUpperCase(), PASSWORD);
      expect(admin?.email).toBe(SUPER_ADMIN);
    });

    it('reads city scope as an array', async () => {
      const admin = await admins.findByEmail(PATNA_OPS);
      expect(admin?.cityScope).toEqual(['Patna']);
      expect(admin?.role).toBe('ops_manager');
    });

    it('never returns the hash on any shape of read', async () => {
      const byEmail = await admins.findByEmail(SUPER_ADMIN);
      const all = await admins.findAll();

      expect(JSON.stringify([byEmail, all])).not.toMatch(/\$2[aby]\$/);
    });

    it('records the login timestamp', async () => {
      const before = await admins.findByEmail(PATNA_OPS);
      await admins.recordLogin(before?.id as string);
      const after = await admins.findByEmail(PATNA_OPS);

      expect(after?.lastLoginAt).not.toBeNull();
      expect(Date.parse(after?.lastLoginAt as string)).toBeGreaterThan(
        before?.lastLoginAt ? Date.parse(before.lastLoginAt) : 0,
      );
    });
  });

  describe('findManyForAdmin', () => {
    it('hydrates rider, driver, vehicle type and the driver’s position', async () => {
      const page = await trips.findManyForAdmin({ search: CANONICAL_TRIP.tripCode });

      expect(page.total).toBe(1);
      const trip = page.items[0];
      expect(trip?.rider.fullName).toBe('Rahul Kumar');
      expect(trip?.driver?.fullName).toBe('Suresh Yadav');
      expect(trip?.driver?.vehicle?.registrationNumber).toBe('BR01PA1234');
      expect(trip?.vehicleType.code).toBe('auto');
      expect(trip?.totalFare).toBe(CANONICAL_TRIP.totalFare);
      expect(trip?.driverEarning).toBe(CANONICAL_TRIP.driverEarning);
      expect(trip?.driverLocation?.latitude).toBeGreaterThan(20);
    });

    it('filters to the live statuses', async () => {
      const page = await trips.findManyForAdmin({
        status: [...LIVE_TRIP_STATUSES],
        pageSize: 200,
      });

      expect(page.items.length).toBeGreaterThan(0);
      for (const trip of page.items) expect(LIVE_TRIP_STATUSES).toContain(trip.status);
    });

    it('filters by city, as a scoped operator is restricted to', async () => {
      const page = await trips.findManyForAdmin({ cities: ['Gaya'], pageSize: 200 });

      expect(page.items.length).toBeGreaterThan(0);
      for (const trip of page.items) expect(trip.city).toBe('Gaya');
    });

    it('searches by phone number and number plate', async () => {
      const byPlate = await trips.findManyForAdmin({ search: 'BR01PA1234' });
      expect(byPlate.total).toBeGreaterThan(0);

      const byPhone = await trips.findManyForAdmin({ search: '9431012345' });
      expect(byPhone.total).toBeGreaterThan(0);
    });

    it('leaves driverLocation null on an unassigned trip', async () => {
      const page = await trips.findManyForAdmin({ status: 'requested', pageSize: 200 });
      const unassigned = page.items.filter((trip) => trip.driverId === null);

      expect(unassigned.length).toBeGreaterThan(0);
      for (const trip of unassigned) {
        expect(trip.driver).toBeNull();
        expect(trip.driverLocation).toBeNull();
      }
    });

    it('counts the whole result, not the page', async () => {
      const page = await trips.findManyForAdmin({ pageSize: 2, page: 1 });

      expect(page.items).toHaveLength(2);
      expect(page.total).toBeGreaterThan(2);
      expect(page.totalPages).toBe(Math.ceil(page.total / 2));
    });

    it('returns the same shape from findDetailsForAdmin', async () => {
      const page = await trips.findManyForAdmin({ search: CANONICAL_TRIP.tripCode });
      const id = page.items[0]?.id as string;

      expect(await trips.findDetailsForAdmin(id)).toEqual(page.items[0]);
    });
  });

  /**
   * The point of the whole exercise: the console cannot tell which
   * implementation answered it.
   */
  describe('mock and Postgres agree', () => {
    const mockAdmins = new MockAdminRepository();
    // The mock trip repository emulates trg_trips_30_price through
    // PricingService; these reads never price anything, so it is not needed.
    const mockTrips = new MockTripRepository(
      undefined as unknown as ConstructorParameters<typeof MockTripRepository>[0],
    );

    it('on who may sign in, and with what scope', async () => {
      for (const email of [SUPER_ADMIN, PATNA_OPS]) {
        const live = await admins.verifyCredentials(email, PASSWORD);
        const mock = await mockAdmins.verifyCredentials(email, PASSWORD);

        expect(mock?.email).toBe(live?.email);
        expect(mock?.role).toBe(live?.role);
        expect(mock?.cityScope).toEqual(live?.cityScope);
      }
    });

    it('on which cities exist', async () => {
      expect(await mockAdmins.listCities()).toEqual(await admins.listCities());
    });

    it('on the canonical trip, field for field', async () => {
      const [live] = (await trips.findManyForAdmin({ search: CANONICAL_TRIP.tripCode })).items;
      const [mock] = (await mockTrips.findManyForAdmin({ search: CANONICAL_TRIP.tripCode })).items;

      expect(mock?.tripCode).toBe(live?.tripCode);
      expect(mock?.status).toBe(live?.status);
      expect(mock?.totalFare).toBe(live?.totalFare);
      expect(mock?.commissionAmount).toBe(live?.commissionAmount);
      expect(mock?.driverEarning).toBe(live?.driverEarning);
      expect(mock?.otp).toBe(live?.otp);
      expect(mock?.rider.fullName).toBe(live?.rider.fullName);
      expect(mock?.driver?.fullName).toBe(live?.driver?.fullName);
      expect(mock?.driver?.vehicle?.registrationNumber).toBe(
        live?.driver?.vehicle?.registrationNumber,
      );
      expect(mock?.driverLocation).toEqual(live?.driverLocation);
    });

    it('on which trips are live, and in which cities', async () => {
      const query = { status: [...LIVE_TRIP_STATUSES], pageSize: 200 };
      const live = await trips.findManyForAdmin(query);
      const mock = await mockTrips.findManyForAdmin(query);

      expect(stable(mock.items)).toEqual(stable(live.items));
      expect(stable(mock.items).length).toBeGreaterThan(0);
    });

    it('on which trips a city filter returns', async () => {
      for (const city of ['Patna', 'Gaya', 'Muzaffarpur']) {
        const live = await trips.findManyForAdmin({ cities: [city], pageSize: 200 });
        const mock = await mockTrips.findManyForAdmin({ cities: [city], pageSize: 200 });

        expect(stable(mock.items)).toEqual(stable(live.items));
      }
    });
  });
});
