import { CANONICAL_TRIP, DEMO_IDS } from '@sawaari/shared';
import { mockServices } from '../src/services/mock';
import { resetMockStore } from '../src/services/mock/store';
import { setSession } from '../src/services/session';

/** Midday today in IST, as an instant, for fares that must not surge. */
const middayIst = (): string => {
  const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const day = istNow.toISOString().slice(0, 10);
  return new Date(`${day}T12:00:00+05:30`).toISOString();
};

/**
 * The app's mock services, exercised the way the screens exercise them.
 *
 * The point is not to test the fixtures — it is to prove the mock enforces the
 * same rules the API does, so a screen that works on fixtures is not relying on
 * behaviour the real backend will refuse.
 */
describe('mock services', () => {
  beforeEach(() => {
    resetMockStore();
    setSession(null);
  });

  const signInAsRider = async (): Promise<void> => {
    await mockServices.auth.requestOtp({ phone: '+919431012345' });
    await mockServices.auth.verifyOtp({ phone: '+919431012345', otp: '0000' });
  };

  const signInAsDriver = async (): Promise<void> => {
    await mockServices.auth.requestOtp({ phone: '+919835501234' });
    await mockServices.auth.verifyOtp({ phone: '+919835501234', otp: '0000' });
  };

  it('signs a rider in and a driver in, with the roles the app branches on', async () => {
    await signInAsRider();
    const rider = await mockServices.auth.me();
    expect(rider.role).toBe('rider');
    expect(rider.user.fullName).toBe('Rahul Kumar');

    await signInAsDriver();
    const driver = await mockServices.auth.me();
    expect(driver.role).toBe('driver');
    expect(driver.driver?.id).toBe(DEMO_IDS.driver.sureshYadav);
  });

  it('rejects the wrong code', async () => {
    await expect(
      mockServices.auth.verifyOtp({ phone: '+919431012345', otp: '9999' }),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it('quotes the canonical ride at ₹90, Auto second in the list', async () => {
    await signInAsRider();
    const estimate = await mockServices.pricing.estimateRide({
      city: 'Patna',
      pickupLocation: { longitude: 85.1445, latitude: 25.6127 },
      dropLocation: { longitude: 85.1372, latitude: 25.6015 },
      // Midday: Patna's seeded evening surge runs 17:30-20:00, and without a
      // fixed instant this test passes all day and fails every evening.
      at: middayIst(),
    });

    expect(estimate.distanceKm).toBe(CANONICAL_TRIP.distanceKm);
    expect(estimate.durationMinutes).toBe(CANONICAL_TRIP.durationMinutes);
    const auto = estimate.quotes.find((quote) => quote.vehicleTypeCode === 'auto');
    expect(auto?.fare.totalFare).toBe(CANONICAL_TRIP.totalFare);
    expect(auto?.fare.baseFare).toBe(CANONICAL_TRIP.baseFare);
  });

  it('refuses a second live booking, the way the API does', async () => {
    await signInAsRider();
    const booking = {
      city: 'Patna',
      vehicleTypeId: DEMO_IDS.vehicleType.auto,
      pickupAddress: 'Gandhi Maidan, Patna',
      pickupLocation: { longitude: 85.1445, latitude: 25.6127 },
      dropAddress: 'Patna Junction, Patna',
      dropLocation: { longitude: 85.1372, latitude: 25.6015 },
      paymentMethod: 'cash' as const,
    };

    const first = await mockServices.trips.bookRide(booking);
    expect(first.trip.status).toBe('requested');

    await expect(mockServices.trips.bookRide(booking)).rejects.toMatchObject({
      code: 'SAWAARI_RIDER_BUSY',
      statusCode: 409,
    });
  });

  it('runs a ride to completion and prices it server-side', async () => {
    await signInAsRider();
    const { trip } = await mockServices.trips.bookRide({
      city: 'Patna',
      vehicleTypeId: DEMO_IDS.vehicleType.auto,
      pickupAddress: 'Gandhi Maidan, Patna',
      pickupLocation: { longitude: 85.1445, latitude: 25.6127 },
      dropAddress: 'Patna Junction, Patna',
      dropLocation: { longitude: 85.1372, latitude: 25.6015 },
      paymentMethod: 'cash',
    });

    await signInAsDriver();
    await mockServices.trips.acceptTrip(trip.id, DEMO_IDS.vehicle.br01pa1234);
    await mockServices.trips.markArrived(trip.id);

    await expect(mockServices.trips.startTrip(trip.id, '1111')).rejects.toMatchObject({
      code: 'SAWAARI_OTP_MISMATCH',
    });

    const started = await mockServices.trips.startTrip(trip.id, trip.otp);
    expect(started.status).toBe('in_progress');

    const completed = await mockServices.trips.completeTrip(trip.id, {
      distanceKm: CANONICAL_TRIP.distanceKm,
      durationMinutes: CANONICAL_TRIP.durationMinutes,
    });

    /*
     * A ride is priced when it completes, and surge is a function of the
     * clock. What holds at any hour is the formula: the canonical components,
     * surge on the subtotal, and the commission split on the result.
     */
    const subtotal =
      CANONICAL_TRIP.baseFare + CANONICAL_TRIP.distanceFare + CANONICAL_TRIP.timeFare;
    expect(completed.baseFare).toBe(CANONICAL_TRIP.baseFare);
    expect(completed.distanceFare).toBe(CANONICAL_TRIP.distanceFare);
    expect(completed.timeFare).toBe(CANONICAL_TRIP.timeFare);
    expect(completed.surgeAmount).toBe(
      Math.round(subtotal * (completed.surgeMultiplier - 1) * 100) / 100,
    );
    expect(completed.totalFare).toBe(Math.round(subtotal + completed.surgeAmount));
    expect(completed.commissionAmount).toBe(
      Math.round(completed.totalFare * 0.15 * 100) / 100,
    );
    expect(completed.driverEarning).toBe(
      Math.round((completed.totalFare - completed.commissionAmount) * 100) / 100,
    );

    if (completed.surgeMultiplier === 1) {
      expect(completed.totalFare).toBe(CANONICAL_TRIP.totalFare);
      expect(completed.driverEarning).toBe(CANONICAL_TRIP.driverEarning);
    }
  });

  it('reports earnings with tips outside the commission base', async () => {
    await signInAsDriver();
    const summary = await mockServices.drivers.getEarnings('today');

    expect(summary.tripsCount).toBeGreaterThan(0);
    expect(summary.grossFare - summary.commission).toBeCloseTo(summary.netTripEarning, 2);
    expect(summary.netTripEarning + summary.tips).toBeCloseTo(summary.totalTakeHome, 2);
  });
});
