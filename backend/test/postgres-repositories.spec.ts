import { CANONICAL_TRIP, DEMO_IDS } from '@sawaari/shared';
import { useTestEnv } from './test-env';
import { refreshDriverLocations } from './refresh-locations';

useTestEnv({ USE_MOCK_DATA: 'false' });

import { AppConfig } from '../src/config/configuration';
import { DatabaseService } from '../src/database/database.service';
import { PostgresDriverRepository } from '../src/modules/drivers/repositories/postgres-driver.repository';
import { PostgresPricingRepository } from '../src/modules/pricing/repositories/postgres-pricing.repository';
import { PostgresTripRepository } from '../src/modules/trips/repositories/postgres-trip.repository';
import { PostgresWalletRepository } from '../src/modules/wallet/repositories/postgres-wallet.repository';

/**
 * The Postgres implementations, against a real database.
 *
 * Point PARITY_DATABASE_URL at a database freshly loaded with schema.sql and
 * the seed files. The suite writes trips, so give it a scratch database rather
 * than anything you care about.
 */
const DATABASE_URL = process.env.PARITY_DATABASE_URL ?? '';
const describeIfDb = DATABASE_URL ? describe : describe.skip;

const GAYA_JUNCTION = { longitude: 85.0002, latitude: 24.7955 };
const BODH_GAYA = { longitude: 84.9869, latitude: 24.6961 };

describeIfDb('Postgres repositories', () => {
  let db: DatabaseService;
  let trips: PostgresTripRepository;
  let drivers: PostgresDriverRepository;
  let pricing: PostgresPricingRepository;
  let wallets: PostgresWalletRepository;

  beforeAll(async () => {
    const config = {
      useMockData: false,
      databaseUrl: DATABASE_URL,
      databasePoolMax: 5,
      databaseSsl: false,
    } as unknown as AppConfig;

    db = new DatabaseService(config);
    db.onModuleInit();

    trips = new PostgresTripRepository(db);
    drivers = new PostgresDriverRepository(db);
    pricing = new PostgresPricingRepository(db);
    wallets = new PostgresWalletRepository(db);

    await refreshDriverLocations((sql) => db.query(sql));

    // Trips are never deleted (audit), so leftovers from an earlier run would
    // trip the one-live-trip rule. Close them out rather than requiring a
    // freshly seeded database for every run.
    await db.query(
      `UPDATE trips
          SET status = 'cancelled', cancelled_at = now(),
              cancelled_by_type = 'system', cancellation_reason = 'test fixture cleanup'
        WHERE trip_status_is_live(status)
          AND rider_id = ANY($1::uuid[])`,
      [[DEMO_IDS.user.rahulKumar, DEMO_IDS.user.priyaSingh, DEMO_IDS.user.anjaliVerma]],
    );
  });

  afterAll(async () => {
    await db.dispose();
  });

  it('reads the seeded canonical trip with its money intact', async () => {
    const trip = await trips.findByTripCode(CANONICAL_TRIP.tripCode);

    expect(trip).not.toBeNull();
    expect(trip?.totalFare).toBe(CANONICAL_TRIP.totalFare);
    expect(trip?.driverEarning).toBe(CANONICAL_TRIP.driverEarning);
    expect(trip?.otp).toBe(CANONICAL_TRIP.otp);
    // numeric columns must arrive as numbers, not the driver's strings
    expect(typeof trip?.totalFare).toBe('number');
    expect(trip?.pickupLocation.longitude).toBeCloseTo(85.1445, 4);
  });

  it('joins a trip to its rider, driver and vehicle', async () => {
    const details = await trips.findDetails(DEMO_IDS.trip.canonical);

    expect(details?.rider.fullName).toBe('Rahul Kumar');
    expect(details?.driver?.fullName).toBe('Suresh Yadav');
    expect(details?.driver?.vehicle?.registrationNumber).toBe('BR01PA1234');
    expect(details?.vehicleType.code).toBe('auto');
  });

  it('reads the Patna auto fare rule the seed asserts', async () => {
    const rule = await pricing.findFareRule('Patna', DEMO_IDS.vehicleType.auto);

    expect(rule?.baseFare).toBe(40);
    expect(rule?.perKmRate).toBe(16);
    expect(rule?.perMinuteRate).toBe(1.5);
    expect(rule?.nightStartTime).toBe('23:00');
  });

  it('runs a trip through the lifecycle and lets the database price it', async () => {
    const trip = await trips.create({
      riderId: DEMO_IDS.user.rahulKumar,
      vehicleTypeId: DEMO_IDS.vehicleType.auto,
      city: 'Patna',
      pickupAddress: 'Gandhi Maidan, Patna',
      pickupLocation: { longitude: 85.1445, latitude: 25.6127 },
      dropAddress: 'Patna Junction, Patna',
      dropLocation: { longitude: 85.1372, latitude: 25.6015 },
      paymentMethod: 'cash',
      estimatedDistanceKm: 3,
      estimatedDurationMinutes: 12,
      surgeMultiplier: 1,
    });

    expect(trip.status).toBe('requested');
    expect(trip.totalFare).toBe(0);

    await trips.accept(trip.id, {
      driverId: DEMO_IDS.driver.sureshYadav,
      vehicleId: DEMO_IDS.vehicle.br01pa1234,
    });
    await trips.markArrived(trip.id);

    // The database refuses to start a ride on the wrong OTP...
    await expect(trips.verifyOtpAndStart(trip.id, '0000' === trip.otp ? '1111' : '0000')).rejects.toMatchObject({
      code: 'SAWAARI_OTP_MISMATCH',
    });

    const started = await trips.verifyOtpAndStart(trip.id, trip.otp);
    expect(started.status).toBe('in_progress');

    const completed = await trips.complete(trip.id, { distanceKm: 3, durationMinutes: 12 });

    // No money was sent in the request. trg_trips_30_price computed all of it.
    expect(completed.totalFare).toBe(CANONICAL_TRIP.totalFare);
    expect(completed.commissionAmount).toBe(CANONICAL_TRIP.commissionAmount);
    expect(completed.driverEarning).toBe(CANONICAL_TRIP.driverEarning);

    const history = await trips.findStatusHistory(trip.id);
    expect(history.map((entry) => entry.toStatus)).toEqual([
      'requested',
      'accepted',
      'arrived',
      'in_progress',
      'completed',
    ]);
    // The transaction stamped who did it, via SET LOCAL app.actor_type.
    expect(history.find((entry) => entry.toStatus === 'accepted')?.changedByType).toBe('driver');
  });

  it('refuses a second live trip for the same driver, from the database', async () => {
    const first = await trips.create({
      riderId: DEMO_IDS.user.priyaSingh,
      vehicleTypeId: DEMO_IDS.vehicleType.auto,
      city: 'Gaya',
      pickupAddress: 'Gaya Junction',
      pickupLocation: GAYA_JUNCTION,
      dropAddress: 'Bodh Gaya',
      dropLocation: BODH_GAYA,
      paymentMethod: 'cash',
      estimatedDistanceKm: 12,
      estimatedDurationMinutes: 30,
      surgeMultiplier: 1,
    });
    await trips.accept(first.id, {
      driverId: DEMO_IDS.driver.sureshYadav,
      vehicleId: DEMO_IDS.vehicle.br01pa1234,
    });

    const second = await trips.create({
      riderId: DEMO_IDS.user.anjaliVerma,
      vehicleTypeId: DEMO_IDS.vehicleType.auto,
      city: 'Gaya',
      pickupAddress: 'Gaya Junction',
      pickupLocation: GAYA_JUNCTION,
      dropAddress: 'Bodh Gaya',
      dropLocation: BODH_GAYA,
      paymentMethod: 'cash',
      estimatedDistanceKm: 12,
      estimatedDurationMinutes: 30,
      surgeMultiplier: 1,
    });

    await expect(
      trips.accept(second.id, {
        driverId: DEMO_IDS.driver.sureshYadav,
        vehicleId: DEMO_IDS.vehicle.br01pa1234,
      }),
    ).rejects.toMatchObject({ code: 'SAWAARI_DRIVER_BUSY', status: 409 });

    await trips.cancel(first.id, {
      cancelledByType: 'driver',
      cancelledById: DEMO_IDS.driver.sureshYadav,
      reason: 'test cleanup',
    });
    await trips.cancel(second.id, {
      cancelledByType: 'rider',
      cancelledById: DEMO_IDS.user.anjaliVerma,
      reason: 'test cleanup',
    });
  });

  it('finds nearby drivers through fn_nearby_drivers', async () => {
    await drivers.updateLocation({
      driverId: DEMO_IDS.driver.sureshYadav,
      location: { longitude: 85.141, latitude: 25.615 },
      bearing: 145,
    });
    await drivers.setAvailability(DEMO_IDS.driver.sureshYadav, 'online');

    const nearby = await drivers.findNearby(
      { longitude: 85.1445, latitude: 25.6127 },
      DEMO_IDS.vehicleType.auto,
      6000,
      5,
    );

    // Patna has several autos online, so naming the winner would break every
    // time the seed gains a driver. What the function promises is an ordering.
    expect(nearby.length).toBeGreaterThan(1);
    expect(nearby.map((candidate) => candidate.driverId)).toContain(DEMO_IDS.driver.sureshYadav);
    expect(nearby[0]?.distanceMetres).toBeLessThan(1000);

    const distances = nearby.map((candidate) => candidate.distanceMetres);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });

  it('refuses an overdraft on the driver wallet', async () => {
    const wallet = await wallets.ensureForOwner('driver', DEMO_IDS.driver.sureshYadav);

    await expect(
      wallets.postTransaction({
        walletId: wallet.id,
        type: 'debit',
        category: 'payout',
        amount: wallet.balance + 10000,
      }),
    ).rejects.toMatchObject({ code: 'SAWAARI_INSUFFICIENT_BALANCE' });
  });

  it('is idempotent on a wallet transaction reference', async () => {
    const wallet = await wallets.ensureForOwner('rider', DEMO_IDS.user.rahulKumar);
    const reference = `TEST-IDEMPOTENT-${Date.now()}`;

    const first = await wallets.postTransaction({
      walletId: wallet.id,
      type: 'credit',
      category: 'topup',
      amount: 100,
      reference,
    });
    const second = await wallets.postTransaction({
      walletId: wallet.id,
      type: 'credit',
      category: 'topup',
      amount: 100,
      reference,
    });

    expect(second.id).toBe(first.id);
    const after = await wallets.findById(wallet.id);
    expect(after?.balance).toBe(first.balanceAfter);
  });
});
