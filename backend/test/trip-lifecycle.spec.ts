import { Test } from '@nestjs/testing';
import { CANONICAL_TRIP, DEMO_IDS } from '@sawaari/shared';
import { useTestEnv } from './test-env';

useTestEnv();

import { PRICING_REPOSITORY, VEHICLE_REPOSITORY } from '../src/common/constants/tokens';
import { AppConfig } from '../src/config/configuration';
import { fixtureStore, resetFixtureStore } from '../src/fixtures';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { MockPricingRepository } from '../src/modules/pricing/repositories/mock-pricing.repository';
import { MockRouteEstimator } from '../src/modules/pricing/route/mock-route.estimator';
import { ROUTE_ESTIMATOR } from '../src/modules/pricing/route/route-estimator.interface';
import { MockTripRepository } from '../src/modules/trips/repositories/mock-trip.repository';
import { MockVehicleRepository } from '../src/modules/vehicles/repositories/mock-vehicle.repository';

const GANDHI_MAIDAN = { longitude: 85.1445, latitude: 25.6127 };
const PATNA_JUNCTION = { longitude: 85.1372, latitude: 25.6015 };

/**
 * These are the rules the database enforces with triggers. The mock repository
 * has to enforce them too, or a bug that Postgres would refuse sails through
 * every test run on fixtures.
 *
 * Each expectation here has a counterpart in database/schema.sql, named in the
 * comment above it.
 */
describe('MockTripRepository — the rules the database also enforces', () => {
  let trips: MockTripRepository;

  const bookTrip = (riderId: string) =>
    trips.create({
      riderId,
      vehicleTypeId: DEMO_IDS.vehicleType.auto,
      city: 'Patna',
      pickupAddress: 'Gandhi Maidan, Patna',
      pickupLocation: GANDHI_MAIDAN,
      dropAddress: 'Patna Junction, Patna',
      dropLocation: PATNA_JUNCTION,
      paymentMethod: 'cash',
      estimatedDistanceKm: 3,
      estimatedDurationMinutes: 12,
      surgeMultiplier: 1,
    });

  beforeEach(async () => {
    resetFixtureStore();

    const moduleRef = await Test.createTestingModule({
      providers: [
        MockTripRepository,
        PricingService,
        MockPricingRepository,
        MockVehicleRepository,
        MockRouteEstimator,
        { provide: PRICING_REPOSITORY, useExisting: MockPricingRepository },
        { provide: VEHICLE_REPOSITORY, useExisting: MockVehicleRepository },
        { provide: ROUTE_ESTIMATOR, useExisting: MockRouteEstimator },
        { provide: AppConfig, useValue: { useMockData: true } },
      ],
    }).compile();

    trips = moduleRef.get(MockTripRepository);
  });

  /** uq_trips_one_live_per_rider + trg_trips_20_prevent_double_booking */
  it('refuses a second live trip for the same rider', async () => {
    await bookTrip(DEMO_IDS.user.priyaSingh);
    await expect(bookTrip(DEMO_IDS.user.priyaSingh)).rejects.toMatchObject({
      code: 'SAWAARI_RIDER_BUSY',
      status: 409,
    });
  });

  /** uq_trips_one_live_per_driver + trg_trips_20_prevent_double_booking */
  it('refuses a second live trip for the same driver', async () => {
    const first = await bookTrip(DEMO_IDS.user.priyaSingh);
    await trips.accept(first.id, {
      driverId: DEMO_IDS.driver.sureshYadav,
      vehicleId: DEMO_IDS.vehicle.br01pa1234,
    });

    const second = await bookTrip(DEMO_IDS.user.rahulKumar);
    await expect(
      trips.accept(second.id, {
        driverId: DEMO_IDS.driver.sureshYadav,
        vehicleId: DEMO_IDS.vehicle.br01pa1234,
      }),
    ).rejects.toMatchObject({ code: 'SAWAARI_DRIVER_BUSY', status: 409 });
  });

  it('lets the rider book again once the previous trip is cancelled', async () => {
    const first = await bookTrip(DEMO_IDS.user.priyaSingh);
    await trips.cancel(first.id, {
      cancelledByType: 'rider',
      cancelledById: DEMO_IDS.user.priyaSingh,
      reason: 'Changed my mind',
    });
    await expect(bookTrip(DEMO_IDS.user.priyaSingh)).resolves.toMatchObject({ status: 'requested' });
  });

  /** trg_trips_10_validate_transition */
  it('refuses an illegal status transition', async () => {
    const trip = await bookTrip(DEMO_IDS.user.priyaSingh);
    await expect(trips.updateStatus(trip.id, 'completed')).rejects.toMatchObject({
      code: 'SAWAARI_INVALID_TRIP_TRANSITION',
    });
  });

  it('treats completed as terminal', async () => {
    const trip = await completeCanonicalRide();
    await expect(trips.updateStatus(trip.id, 'in_progress')).rejects.toMatchObject({
      code: 'SAWAARI_INVALID_TRIP_TRANSITION',
    });
  });

  /** trg_trips_10_validate_transition — the OTP gate */
  it('will not start a ride before the OTP is verified', async () => {
    const trip = await bookTrip(DEMO_IDS.user.priyaSingh);
    await trips.accept(trip.id, {
      driverId: DEMO_IDS.driver.sureshYadav,
      vehicleId: DEMO_IDS.vehicle.br01pa1234,
    });
    await trips.markArrived(trip.id);

    await expect(trips.updateStatus(trip.id, 'in_progress')).rejects.toMatchObject({
      code: 'SAWAARI_OTP_NOT_VERIFIED',
    });
  });

  it('rejects the wrong OTP and accepts the right one', async () => {
    const trip = await bookTrip(DEMO_IDS.user.priyaSingh);
    await trips.accept(trip.id, {
      driverId: DEMO_IDS.driver.sureshYadav,
      vehicleId: DEMO_IDS.vehicle.br01pa1234,
    });
    await trips.markArrived(trip.id);

    const wrong = trip.otp === '0000' ? '1111' : '0000';
    await expect(trips.verifyOtpAndStart(trip.id, wrong)).rejects.toMatchObject({
      code: 'SAWAARI_OTP_MISMATCH',
    });

    const started = await trips.verifyOtpAndStart(trip.id, trip.otp);
    expect(started.status).toBe('in_progress');
    expect(started.otpVerifiedAt).not.toBeNull();
  });

  /** trg_trips_30_price */
  it('prices the ride on completion rather than trusting the client', async () => {
    const trip = await completeCanonicalRide();

    expect(trip.baseFare).toBe(CANONICAL_TRIP.baseFare);
    expect(trip.distanceFare).toBe(CANONICAL_TRIP.distanceFare);
    expect(trip.timeFare).toBe(CANONICAL_TRIP.timeFare);
    expect(trip.totalFare).toBe(CANONICAL_TRIP.totalFare);
    expect(trip.commissionAmount).toBe(CANONICAL_TRIP.commissionAmount);
    expect(trip.driverEarning).toBe(CANONICAL_TRIP.driverEarning);
  });

  /** trg_trips_50_after_change */
  it('records every status change in order', async () => {
    const trip = await completeCanonicalRide();
    const history = await trips.findStatusHistory(trip.id);

    expect(history.map((entry) => entry.toStatus)).toEqual([
      'requested',
      'accepted',
      'arrived',
      'in_progress',
      'completed',
    ]);
    expect(history[0]?.fromStatus).toBeNull();
    expect(history[1]?.fromStatus).toBe('requested');
  });

  /** trg_trips_50_after_change — availability and counters */
  it('holds the driver on the trip and releases them on completion', async () => {
    const driverBefore = fixtureStore().drivers.find((d) => d.id === DEMO_IDS.driver.sureshYadav);
    const tripsBefore = driverBefore?.totalTrips ?? 0;
    const earningsBefore = driverBefore?.totalEarnings ?? 0;

    const trip = await bookTrip(DEMO_IDS.user.priyaSingh);
    await trips.accept(trip.id, {
      driverId: DEMO_IDS.driver.sureshYadav,
      vehicleId: DEMO_IDS.vehicle.br01pa1234,
    });
    expect(driverBefore?.availability).toBe('on_trip');

    await trips.markArrived(trip.id);
    await trips.verifyOtpAndStart(trip.id, trip.otp);
    await trips.complete(trip.id, { distanceKm: 3, durationMinutes: 12 });

    expect(driverBefore?.availability).toBe('online');
    expect(driverBefore?.totalTrips).toBe(tripsBefore + 1);
    expect(driverBefore?.totalEarnings).toBe(
      Math.round((earningsBefore + CANONICAL_TRIP.driverEarning) * 100) / 100,
    );
  });

  it('marks the ride request matched when a driver accepts', async () => {
    const request = fixtureStore().rideRequests[0];
    expect(request?.status).toBe('searching');

    const trip = await trips.create({
      riderId: DEMO_IDS.user.priyaSingh,
      rideRequestId: request?.id,
      vehicleTypeId: DEMO_IDS.vehicleType.auto,
      city: 'Patna',
      pickupAddress: 'Gandhi Maidan, Patna',
      pickupLocation: GANDHI_MAIDAN,
      dropAddress: 'Patna Junction, Patna',
      dropLocation: PATNA_JUNCTION,
      paymentMethod: 'cash',
      estimatedDistanceKm: 3,
      estimatedDurationMinutes: 12,
      surgeMultiplier: 1,
    });

    await trips.accept(trip.id, {
      driverId: DEMO_IDS.driver.sureshYadav,
      vehicleId: DEMO_IDS.vehicle.br01pa1234,
    });

    expect(request?.status).toBe('matched');
    expect(request?.matchedTripId).toBe(trip.id);
  });

  async function completeCanonicalRide() {
    const trip = await bookTrip(DEMO_IDS.user.priyaSingh);
    await trips.accept(trip.id, {
      driverId: DEMO_IDS.driver.sureshYadav,
      vehicleId: DEMO_IDS.vehicle.br01pa1234,
    });
    await trips.markArrived(trip.id);
    await trips.verifyOtpAndStart(trip.id, trip.otp);
    return trips.complete(trip.id, {
      distanceKm: CANONICAL_TRIP.distanceKm,
      durationMinutes: CANONICAL_TRIP.durationMinutes,
    });
  }
});
