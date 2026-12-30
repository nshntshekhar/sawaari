import { ValidationPipe, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CANONICAL_TRIP, DEMO_IDS } from '@sawaari/shared';
import { middayIst, useTestEnv } from './test-env';

useTestEnv();

import { AppModule } from '../src/app.module';
import { resetFixtureStore } from '../src/fixtures';

const RAHUL_PHONE = '+919431012345';
const SURESH_PHONE = '+919835501234';

/**
 * One full pass through the API over HTTP: sign in, book, accept, arrive,
 * start with the OTP, complete, rate. It exercises the guards, the global
 * ValidationPipe, the { data } envelope and the error shape at the same time.
 */
describe('Trips (e2e)', () => {
  let app: INestApplication;
  let riderToken: string;
  let driverToken: string;

  beforeAll(async () => {
    resetFixtureStore();

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    // The filter and the response envelope come from AppModule's APP_FILTER /
    // APP_INTERCEPTOR providers, so only the pipe (registered in main.ts) is
    // re-applied here.
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    riderToken = await signIn(RAHUL_PHONE);
    driverToken = await signIn(SURESH_PHONE);
  });

  afterAll(async () => {
    await app.close();
  });

  const api = () => request(app.getHttpServer());

  async function signIn(phone: string): Promise<string> {
    await api().post('/api/v1/auth/otp/request').send({ phone }).expect(200);
    const response = await api()
      .post('/api/v1/auth/otp/verify')
      .send({ phone, otp: '0000' })
      .expect(200);
    return response.body.data.accessToken as string;
  }

  it('refuses an unauthenticated request', async () => {
    const response = await api().get('/api/v1/trips/active').expect(401);
    expect(response.body).toMatchObject({
      statusCode: 401,
      error: expect.any(String),
      path: '/api/v1/trips/active',
    });
    expect(typeof response.body.timestamp).toBe('string');
  });

  it('serves ride types publicly', async () => {
    const response = await api().get('/api/v1/vehicle-types').expect(200);
    expect(response.body.data).toHaveLength(5);
    expect(response.body.data.map((type: { code: string }) => type.code)).toContain('auto');
  });

  it('rejects a malformed body with the standard error shape', async () => {
    const response = await api()
      .post('/api/v1/pricing/quote')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({ city: 'Atlantis', vehicleTypeId: 'not-a-uuid', distanceKm: -3, durationMinutes: 12 })
      .expect(400);

    expect(response.body.statusCode).toBe(400);
    expect(Array.isArray(response.body.message)).toBe(true);
    expect(response.body.path).toBe('/api/v1/pricing/quote');
  });

  it('quotes the canonical ride at ₹90', async () => {
    const response = await api()
      .post('/api/v1/pricing/estimate')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        city: 'Patna',
        pickupLocation: { longitude: 85.1445, latitude: 25.6127 },
        dropLocation: { longitude: 85.1372, latitude: 25.6015 },
        // Midday, so the seeded 17:30-20:00 evening surge does not apply.
        // Without this the test passes all day and fails every evening in
        // India, which is the worst kind of test.
        at: middayIst(),
      })
      .expect(201);

    const auto = response.body.data.quotes.find(
      (quote: { vehicleTypeCode: string }) => quote.vehicleTypeCode === 'auto',
    );
    expect(auto.fare.totalFare).toBe(CANONICAL_TRIP.totalFare);
    expect(auto.surgeMultiplier).toBe(1);
  });

  it('runs a ride from booking to rating', async () => {
    // 1. Rider books.
    const booked = await api()
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        city: 'Patna',
        vehicleTypeId: DEMO_IDS.vehicleType.auto,
        pickupAddress: 'Gandhi Maidan, Patna',
        pickupLocation: { longitude: 85.1445, latitude: 25.6127 },
        dropAddress: 'Patna Junction, Patna',
        dropLocation: { longitude: 85.1372, latitude: 25.6015 },
        paymentMethod: 'cash',
      })
      .expect(201);

    const tripId = booked.body.data.trip.id as string;
    expect(booked.body.data.trip.status).toBe('requested');
    expect(booked.body.data.rideRequest.status).toBe('searching');

    // 2. A second booking is refused while that one is live.
    const conflict = await api()
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        city: 'Patna',
        vehicleTypeId: DEMO_IDS.vehicleType.auto,
        pickupAddress: 'Gandhi Maidan, Patna',
        pickupLocation: { longitude: 85.1445, latitude: 25.6127 },
        dropAddress: 'Patna Junction, Patna',
        dropLocation: { longitude: 85.1372, latitude: 25.6015 },
        paymentMethod: 'cash',
      })
      .expect(409);
    expect(conflict.body.code).toBe('SAWAARI_RIDER_BUSY');

    // 3. The rider can read their own OTP.
    const riderView = await api()
      .get(`/api/v1/trips/${tripId}`)
      .set('Authorization', `Bearer ${riderToken}`)
      .expect(200);
    const otp = riderView.body.data.otp as string;
    expect(otp).toMatch(/^\d{4}$/);

    // 4. The driver accepts.
    await api()
      .post(`/api/v1/trips/${tripId}/accept`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ vehicleId: DEMO_IDS.vehicle.br01pa1234 })
      .expect(201);

    // 5. ...and cannot see the OTP.
    const driverView = await api()
      .get(`/api/v1/trips/${tripId}`)
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(200);
    expect(driverView.body.data.otp).toBe('');

    // 6. Arrive.
    await api()
      .post(`/api/v1/trips/${tripId}/arrive`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({})
      .expect(201);

    // 7. A wrong OTP does not start the ride.
    const wrongOtp = await api()
      .post(`/api/v1/trips/${tripId}/start`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ otp: otp === '0000' ? '1111' : '0000' })
      .expect(400);
    expect(wrongOtp.body.code).toBe('SAWAARI_OTP_MISMATCH');

    // 8. The right one does.
    const started = await api()
      .post(`/api/v1/trips/${tripId}/start`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ otp })
      .expect(201);
    expect(started.body.data.status).toBe('in_progress');

    // 9. Complete. The client sends distance and duration; the server prices it.
    const completed = await api()
      .post(`/api/v1/trips/${tripId}/complete`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ distanceKm: 3, durationMinutes: 12 })
      .expect(201);

    /*
     * A booked ride is priced at whatever time it actually completes, and
     * Patna has a seeded evening surge — so pinning ₹90 here passed by day
     * and failed every evening. What is invariant is the formula: the fare
     * components are the canonical ones, surge scales the subtotal, and the
     * commission split holds on whatever that comes to.
     */
    const trip = completed.body.data;
    const surge = trip.surgeMultiplier as number;

    expect(trip.baseFare).toBe(CANONICAL_TRIP.baseFare);
    expect(trip.distanceFare).toBe(CANONICAL_TRIP.distanceFare);
    expect(trip.timeFare).toBe(CANONICAL_TRIP.timeFare);

    const subtotal = CANONICAL_TRIP.baseFare + CANONICAL_TRIP.distanceFare + CANONICAL_TRIP.timeFare;
    expect(subtotal).toBe(CANONICAL_TRIP.totalFare);
    expect(trip.surgeAmount).toBe(Math.round(subtotal * (surge - 1) * 100) / 100);
    expect(trip.totalFare).toBe(Math.round(subtotal + trip.surgeAmount));

    expect(trip.commissionPercent).toBe(CANONICAL_TRIP.commissionPercent);
    expect(trip.commissionAmount).toBe(Math.round(trip.totalFare * 0.15 * 100) / 100);
    expect(trip.driverEarning).toBe(
      Math.round((trip.totalFare - trip.commissionAmount) * 100) / 100,
    );

    // And when nothing is surging, it is still exactly the canonical ride.
    if (surge === 1) {
      expect(trip.totalFare).toBe(CANONICAL_TRIP.totalFare);
      expect(trip.driverEarning).toBe(CANONICAL_TRIP.driverEarning);
    }
    expect(completed.body.data.paymentStatus).toBe('success');

    // 10. The rider rates and tips.
    const rating = await api()
      .post(`/api/v1/trips/${tripId}/rating`)
      .set('Authorization', `Bearer ${riderToken}`)
      .send({ score: 5, tags: ['Safe driving', 'On time'], tipAmount: 10 })
      .expect(201);
    expect(rating.body.data.role).toBe('rider_to_driver');

    // 11. ...only once.
    await api()
      .post(`/api/v1/trips/${tripId}/rating`)
      .set('Authorization', `Bearer ${riderToken}`)
      .send({ score: 4 })
      .expect(403);

    // 12. The status history reads as the trip actually happened.
    const history = await api()
      .get(`/api/v1/trips/${tripId}/history`)
      .set('Authorization', `Bearer ${riderToken}`)
      .expect(200);
    expect(history.body.data.map((entry: { toStatus: string }) => entry.toStatus)).toEqual([
      'requested',
      'accepted',
      'arrived',
      'in_progress',
      'completed',
    ]);
  });

  it('reports the driver’s earnings for today, tips kept separate from fares', async () => {
    const response = await api()
      .get('/api/v1/drivers/me/earnings?period=today')
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(200);

    const summary = response.body.data;
    expect(summary.tripsCount).toBeGreaterThan(0);
    expect(summary.grossFare - summary.commission).toBeCloseTo(summary.netTripEarning, 2);
    expect(summary.netTripEarning + summary.tips).toBeCloseTo(summary.totalTakeHome, 2);
    expect(summary.totalTakeHome - summary.cashCollected).toBeCloseTo(summary.settlementDue, 2);
  });

  it('keeps a rider out of a trip that is not theirs', async () => {
    const response = await api()
      .get(`/api/v1/trips/${DEMO_IDS.trip.inProgress}`)
      .set('Authorization', `Bearer ${riderToken}`)
      .expect(403);
    expect(response.body.code).toBe('SAWAARI_FORBIDDEN');
  });

  it('paginates trip history with a meta block', async () => {
    const response = await api()
      .get('/api/v1/trips?page=1&pageSize=5')
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(200);

    expect(response.body.data.length).toBeLessThanOrEqual(5);
    expect(response.body.meta).toMatchObject({ page: 1, pageSize: 5 });
    expect(typeof response.body.meta.total).toBe('number');
  });
});
