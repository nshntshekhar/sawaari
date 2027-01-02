import { CANONICAL_TRIP, DEMO_IDS, LIVE_TRIP_STATUSES } from '@sawaari/shared';
import { useTestEnv } from './test-env';

useTestEnv({ USE_MOCK_DATA: 'false' });

import { AppConfig } from '../src/config/configuration';
import { DatabaseService } from '../src/database/database.service';
import { PostgresAdminRepository } from '../src/modules/admin/repositories/postgres-admin.repository';
import { PostgresTripRepository } from '../src/modules/trips/repositories/postgres-trip.repository';
import { PostgresDriverRepository } from '../src/modules/drivers/repositories/postgres-driver.repository';
import { MockAdminRepository } from '../src/modules/admin/repositories/mock-admin.repository';
import { MockTripRepository } from '../src/modules/trips/repositories/mock-trip.repository';

/**
 * The console's two new repositories against a real database, and against
 * their mocks.
 *
 * The last block is the one that matters: the same query put to the Postgres
 * implementation and the mock has to come back the same, because the console
 * is written once and runs against both. Point PARITY_DATABASE_URL at a
 * database freshly loaded with schema.sql, reference_data.sql and demo_data.sql.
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
  let drivers: PostgresDriverRepository;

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
    drivers = new PostgresDriverRepository(db);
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

  /**
   * Driver verification against real SQL. The last test is the one that
   * matters most: a decision has to land in audit_logs attributed to the
   * operator who made it, not to the system, or there is no answer to "who
   * put this driver on the road".
   */
  describe('driver verification', () => {
    const AMIT = '20000001-0000-4000-8000-000000000001';
    const SANTOSH = 'c0000001-0000-4000-8000-000000000006';
    const REKHA = 'c0000001-0000-4000-8000-000000000007';

    /**
     * These tests decide on drivers, and a decision sticks. Put the two
     * applicants back to how the seed left them so the suite can be run
     * twice — the same reason postgres-repositories.spec.ts closes out its
     * leftover trips.
     *
     * It walks back along legal transitions rather than writing
     * 'documents_submitted' straight over 'verified'. That used to work and
     * no longer does: fn_drivers_validate (OPS-06) refuses a verified driver
     * going back to the queue, which is right — undoing a verification is an
     * act somebody performs, not a state you assign. Disabling the trigger
     * would need table-owner rights the application role does not have, and
     * ought not to.
     */
    async function resetApplicant(id: string): Promise<void> {
      await db.query(
        `UPDATE drivers SET verification_status = 'suspended',
                suspension_reason = 'Reset by the test suite.',
                suspended_by_admin_id = $2
          WHERE id = $1 AND verification_status = 'verified'`,
        [id, AMIT],
      );
      await db.query(
        `UPDATE drivers SET verification_status = 'rejected'
          WHERE id = $1 AND verification_status = 'suspended'`,
        [id],
      );
      await db.query(
        `UPDATE drivers
            SET verification_status = 'documents_submitted',
                verified_at = NULL, verified_by_admin_id = NULL,
                rejection_reason = NULL, availability = 'offline'
          WHERE id = $1 AND verification_status IN ('rejected', 'pending')`,
        [id],
      );
    }

    beforeAll(async () => {
      for (const id of [SANTOSH, REKHA]) await resetApplicant(id);
    });

    it('hydrates the queue with vehicles and worked-out expiry dates', async () => {
      const page = await drivers.findManyForAdmin({ search: 'Rekha', pageSize: 10 });

      expect(page.total).toBe(1);
      const driver = page.items[0];
      expect(driver?.fullName).toBe('Rekha Kumari');
      expect(driver?.verificationStatus).toBe('documents_submitted');
      expect(driver?.vehicles).toHaveLength(1);
      expect(driver?.vehicles[0]?.registrationNumber).toBe('BR02BK5512');

      const insurance = driver?.documents.find((document) =>
        document.label.startsWith('Insurance'),
      );
      expect(insurance?.status).toBe('expired');
      expect(driver?.hasBlockingDocumentIssue).toBe(true);
    });

    it('counts by verification status, and by city', async () => {
      const all = await drivers.countByVerificationStatus();
      expect(all.awaitingReview).toBe(all.pending + all.documentsSubmitted);
      expect(all.awaitingReview).toBeGreaterThan(0);

      const patna = await drivers.countByVerificationStatus(['Patna']);
      expect(patna.verified).toBeLessThanOrEqual(all.verified);
    });

    it('records the decision, and who made it, in audit_logs', async () => {
      const [applicant] = (await drivers.findManyForAdmin({ search: 'Santosh' })).items;
      const id = applicant?.id as string;
      expect(applicant?.verificationStatus).toBe('documents_submitted');

      const verified = await drivers.approve(id, { adminId: AMIT });

      expect(verified.verificationStatus).toBe('verified');
      expect(verified.verifiedAt).not.toBeNull();
      expect(verified.verifiedByAdminId).toBe(AMIT);
      expect(verified.verifiedByAdminName).toBe('Amit Ranjan');

      // The schema's own audit trigger, not anything the API wrote by hand.
      const audit = await db.query<{ actor_type: string; actor_id: string }>(
        `SELECT actor_type::text AS actor_type, actor_id::text AS actor_id
           FROM audit_logs
          WHERE entity_table = 'drivers' AND entity_id = $1
          ORDER BY created_at DESC
          LIMIT 1`,
        [id],
      );
      expect(audit[0]?.actor_type).toBe('admin');
      expect(audit[0]?.actor_id).toBe(AMIT);
    });

    it('rejects with a reason and takes the driver offline', async () => {
      const [applicant] = (await drivers.findManyForAdmin({ search: 'Rekha' })).items;
      const id = applicant?.id as string;

      const rejected = await drivers.reject(id, 'Insurance has expired.', { adminId: AMIT });

      expect(rejected.verificationStatus).toBe('rejected');
      expect(rejected.rejectionReason).toBe('Insurance has expired.');
      expect(rejected.availability).toBe('offline');
      expect(rejected.verifiedAt).toBeNull();
    });

    it('refuses to re-decide a driver who is mid-trip', async () => {
      // Set up the condition rather than relying on the seed's live trip,
      // which postgres-repositories.spec.ts cancels when it runs first.
      await db.query(`UPDATE drivers SET availability = 'on_trip' WHERE id = $1`, [SANTOSH]);
      try {
        await expect(drivers.approve(SANTOSH, { adminId: AMIT })).rejects.toMatchObject({
          code: 'SAWAARI_FORBIDDEN',
        });
      } finally {
        await db.query(`UPDATE drivers SET availability = 'offline' WHERE id = $1`, [SANTOSH]);
      }
    });

    it('404s on a driver that does not exist', async () => {
      await expect(
        drivers.approve('00000000-0000-4000-8000-000000000000', { adminId: AMIT }),
      ).rejects.toMatchObject({ code: 'SAWAARI_NOT_FOUND' });
    });
  });
});
