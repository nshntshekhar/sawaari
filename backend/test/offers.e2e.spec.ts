import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DEMO_IDS, OFFER_TTL_SECONDS } from '@sawaari/shared';
import { useTestEnv } from './test-env';

useTestEnv();

import { AppModule } from '../src/app.module';
import { resetFixtureStore } from '../src/fixtures';
import { OFFER_REPOSITORY } from '../src/common/constants/tokens';
import { IOfferRepository } from '../src/common/interfaces';

/**
 * The driver's three offer endpoints over HTTP.
 *
 * dispatch.spec.ts proves the service decides correctly; this proves the
 * driver app can actually reach those decisions — the guards, the roles, the
 * response envelope and the error shape a phone has to render.
 */
describe('Driver offers (e2e)', () => {
  let app: INestApplication;
  let driverToken: string;
  let riderToken: string;

  async function build(): Promise<INestApplication> {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const built = moduleRef.createNestApplication({ logger: false });
    built.setGlobalPrefix('api/v1');
    // Matching trips.e2e.spec.ts: the filter and envelope come from
    // AppModule's providers, so only the pipe from main.ts is re-applied.
    built.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await built.init();
    return built;
  }

  async function signIn(server: unknown, phone: string): Promise<string> {
    await request(server as never)
      .post('/api/v1/auth/otp/request')
      .send({ phone })
      .expect(200);
    const { body } = await request(server as never)
      .post('/api/v1/auth/otp/verify')
      .send({ phone, otp: '0000' })
      .expect(200);
    return body.data.accessToken;
  }

  /*
   * Each case wants its own fixtures, so the app is rebuilt per test — but
   * signing in each time would hit the auth throttle, which is deliberately
   * five requests a minute. The tokens are plain JWTs over ids the fixtures
   * always have, so they are taken once and reused.
   */
  beforeAll(async () => {
    resetFixtureStore();
    const first = await build();
    riderToken = await signIn(first.getHttpServer(), '+918294567123');
    driverToken = await signIn(first.getHttpServer(), '+919835501234');
    await first.close();
  });

  beforeEach(async () => {
    resetFixtureStore();
    app = await build();
  });

  afterEach(async () => {
    await app.close();
  });

  /** Book a ride, which dispatches it, and return the trip. */
  async function bookRide(): Promise<{ id: string; tripCode: string }> {
    const { body } = await request(app.getHttpServer())
      .post('/api/v1/trips')
      .set('Authorization', `Bearer ${riderToken}`)
      .send({
        vehicleTypeId: DEMO_IDS.vehicleType.auto,
        city: 'Patna',
        pickupAddress: 'Gandhi Maidan, Patna',
        pickupLocation: { longitude: 85.1445, latitude: 25.6127 },
        dropAddress: 'Patna Junction, Patna',
        dropLocation: { longitude: 85.137, latitude: 25.602 },
        paymentMethod: 'cash',
      })
      .expect(201);
    return body.data.trip;
  }

  it('turns a rider away from the driver endpoints', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/driver/offers/current')
      .set('Authorization', `Bearer ${riderToken}`)
      .expect(403);
  });

  it('refuses an unauthenticated request', async () => {
    await request(app.getHttpServer()).get('/api/v1/driver/offers/current').expect(401);
  });

  it('reports no offer when the driver has none', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/api/v1/driver/offers/current')
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(200);

    expect(body.data).toBeNull();
  });

  it('hands the driver an offer with everything the card needs', async () => {
    const trip = await bookRide();

    const { body } = await request(app.getHttpServer())
      .get('/api/v1/driver/offers/current')
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(200);

    const offer = body.data;
    expect(offer).not.toBeNull();
    expect(offer.trip.tripCode).toBe(trip.tripCode);
    expect(offer.trip.pickupAddress).toContain('Gandhi Maidan');
    expect(offer.trip.dropAddress).toContain('Patna Junction');
    expect(offer.distanceMetres).toBeGreaterThan(0);
    expect(offer.secondsRemaining).toBeGreaterThan(0);
    expect(offer.secondsRemaining).toBeLessThanOrEqual(OFFER_TTL_SECONDS);
    expect(offer.status).toBe('offered');
  });

  it('accepts an offer and returns the assigned trip', async () => {
    const trip = await bookRide();
    const current = await request(app.getHttpServer())
      .get('/api/v1/driver/offers/current')
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(200);

    const { body } = await request(app.getHttpServer())
      .post(`/api/v1/driver/offers/${current.body.data.id}/accept`)
      .set('Authorization', `Bearer ${driverToken}`)
      // 200, not 201: answering an offer changes a trip, it does not create one.
      .expect(200);

    expect(body.data.tripCode).toBe(trip.tripCode);
    expect(body.data.status).toBe('accepted');
    expect(body.data.driverId).toBe(DEMO_IDS.driver.sureshYadav);

    // And the card is gone from their screen.
    const after = await request(app.getHttpServer())
      .get('/api/v1/driver/offers/current')
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(200);
    expect(after.body.data).toBeNull();
  });

  it('declines an offer and clears the card', async () => {
    await bookRide();
    const current = await request(app.getHttpServer())
      .get('/api/v1/driver/offers/current')
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/driver/offers/${current.body.data.id}/decline`)
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(200);

    const after = await request(app.getHttpServer())
      .get('/api/v1/driver/offers/current')
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(200);
    expect(after.body.data).toBeNull();
  });

  it('answers a lost race with the standard error shape, not a crash', async () => {
    const trip = await bookRide();
    const offers = app.get<IOfferRepository>(OFFER_REPOSITORY);
    const [mine] = (await offers.findForTrip(trip.id)).filter(
      (offer) => offer.driverId === DEMO_IDS.driver.sureshYadav,
    );

    // Somebody else got there first.
    const rival = (await offers.findForTrip(trip.id)).find(
      (offer) => offer.driverId !== DEMO_IDS.driver.sureshYadav,
    );
    expect(rival).toBeDefined();
    await offers.accept(rival?.id as string, rival?.driverId as string);

    const { body } = await request(app.getHttpServer())
      .post(`/api/v1/driver/offers/${mine?.id}/accept`)
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(409);

    expect(body).toMatchObject({
      statusCode: 409,
      code: 'SAWAARI_OFFER_GONE',
      path: `/api/v1/driver/offers/${mine?.id}/accept`,
    });
    expect(typeof body.message).toBe('string');
    expect(body.timestamp).toEqual(expect.any(String));
  });

  it('refuses to answer an offer belonging to someone else', async () => {
    const trip = await bookRide();
    const offers = app.get<IOfferRepository>(OFFER_REPOSITORY);
    const theirs = (await offers.findForTrip(trip.id)).find(
      (offer) => offer.driverId !== DEMO_IDS.driver.sureshYadav,
    );
    expect(theirs).toBeDefined();

    await request(app.getHttpServer())
      .post(`/api/v1/driver/offers/${theirs?.id}/accept`)
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(403);
  });

  it('rejects a malformed offer id rather than looking it up', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/driver/offers/not-a-uuid/accept')
      .set('Authorization', `Bearer ${driverToken}`)
      .expect(400);
  });
});
