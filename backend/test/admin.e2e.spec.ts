import { ValidationPipe, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { LIVE_TRIP_STATUSES } from '@sawaari/shared';
import { useTestEnv } from './test-env';

useTestEnv();

import { AppModule } from '../src/app.module';
import { resetFixtureStore } from '../src/fixtures';

const PASSWORD = 'Sawaari@123';
const SUPER_ADMIN = 'amit.ranjan@sawaari.in';
const PATNA_OPS = 'kavita.sharma@sawaari.in';
const SUPPORT_AGENT = 'deepak.kumar@sawaari.in';
const RAHUL_PHONE = '+919431012345';

/**
 * The console's endpoints over HTTP: sign in with a password, read the live
 * board, and prove the two boundaries that matter — a rider's token cannot
 * reach /admin, and a city-scoped operator cannot read another city.
 *
 * Sign-in validation and rate limiting live in admin-auth.e2e.spec.ts. The
 * login endpoint allows five attempts a minute and Jest gives each spec file
 * its own process, so splitting them keeps both suites inside the real limit
 * rather than relaxing it for the tests.
 */
describe('Admin console (e2e)', () => {
  let app: INestApplication;
  const tokens: Record<string, string> = {};
  let riderToken: string;

  beforeAll(async () => {
    resetFixtureStore();

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    // Signed in once each: a token is a token, and re-authenticating in every
    // test only exercises the rate limiter.
    for (const email of [SUPER_ADMIN, PATNA_OPS, SUPPORT_AGENT]) {
      tokens[email] = await signIn(email);
    }

    await api().post('/api/v1/auth/otp/request').send({ phone: RAHUL_PHONE }).expect(200);
    const rider = await api()
      .post('/api/v1/auth/otp/verify')
      .send({ phone: RAHUL_PHONE, otp: '0000' })
      .expect(200);
    riderToken = rider.body.data.accessToken as string;
  });

  afterAll(async () => {
    await app.close();
  });

  const api = () => request(app.getHttpServer());

  async function signIn(email: string): Promise<string> {
    const response = await api()
      .post('/api/v1/admin/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return response.body.data.accessToken as string;
  }

  describe('sign-in', () => {
    it('returns a session with the role’s permissions', async () => {
      const response = await api()
        .post('/api/v1/admin/auth/login')
        .send({ email: SUPER_ADMIN, password: PASSWORD })
        .expect(200);

      expect(response.body.data.admin.email).toBe(SUPER_ADMIN);
      expect(response.body.data.admin.role).toBe('super_admin');
      expect(response.body.data.permissions).toContain('admins.manage');
      expect(response.body.data.tokenType).toBe('Bearer');
      // The hash must never travel.
      expect(JSON.stringify(response.body)).not.toContain('passwordHash');
      expect(JSON.stringify(response.body)).not.toContain('password_hash');
    });

    it('refuses a wrong password with the standard error shape', async () => {
      const response = await api()
        .post('/api/v1/admin/auth/login')
        .send({ email: SUPER_ADMIN, password: 'not-the-password' })
        .expect(401);

      expect(response.body).toMatchObject({
        statusCode: 401,
        path: '/api/v1/admin/auth/login',
      });
      expect(response.body.timestamp).toEqual(expect.any(String));
    });

    it('answers /admin/auth/me for a signed-in operator', async () => {
      const token = tokens[SUPPORT_AGENT] as string;
      const response = await api()
        .get('/api/v1/admin/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body.data.admin.role).toBe('support_agent');
      expect(response.body.data.permissions).toContain('sos.write');
      expect(response.body.data.permissions).not.toContain('pricing.write');
    });
  });

  describe('the boundary between the apps and the console', () => {
    it('refuses an unauthenticated read of the live board', async () => {
      await api().get('/api/v1/admin/trips/live').expect(401);
    });

    it('refuses a rider’s token', async () => {
      await api()
        .get('/api/v1/admin/trips/live')
        .set('Authorization', `Bearer ${riderToken}`)
        .expect(403);
    });

    it('refuses a console token at the rider profile endpoint', async () => {
      const token = tokens[SUPER_ADMIN] as string;
      await api()
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(401);
    });
  });

  describe('live board', () => {
    it('returns only live trips, with counts and the cities on offer', async () => {
      const token = tokens[SUPER_ADMIN] as string;
      const response = await api()
        .get('/api/v1/admin/trips/live')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      const board = response.body.data;
      expect(board.trips.length).toBeGreaterThan(0);
      for (const trip of board.trips) {
        expect(LIVE_TRIP_STATUSES).toContain(trip.status);
        expect(trip.rider.fullName).toEqual(expect.any(String));
      }
      expect(
        board.counts.requested + board.counts.accepted + board.counts.arrived + board.counts.inProgress,
      ).toBe(board.trips.length);
      expect(board.cities).toEqual(['Gaya', 'Muzaffarpur', 'Patna']);
    });

    it('scopes a city-limited operator to their city', async () => {
      const token = tokens[PATNA_OPS] as string;
      const response = await api()
        .get('/api/v1/admin/trips/live')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body.data.cities).toEqual(['Patna']);
      for (const trip of response.body.data.trips) expect(trip.city).toBe('Patna');
    });

    it('refuses a city outside the scope rather than answering with nothing', async () => {
      const token = tokens[PATNA_OPS] as string;
      const response = await api()
        .get('/api/v1/admin/trips/live?city=Gaya')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      expect(response.body.code).toBe('SAWAARI_FORBIDDEN');
    });
  });

  describe('trip search', () => {
    it('finds the canonical trip and reports its money unchanged', async () => {
      const token = tokens[SUPER_ADMIN] as string;
      const response = await api()
        .get('/api/v1/admin/trips?search=SWR-PAT001')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(response.body.data.total).toBe(1);
      const trip = response.body.data.items[0];
      expect(trip.totalFare).toBe(90);
      expect(trip.commissionAmount).toBe(13.5);
      expect(trip.driverEarning).toBe(76.5);
      expect(trip.driver.vehicle.registrationNumber).toBe('BR01PA1234');
    });

    it('accepts a comma-separated status list', async () => {
      const token = tokens[SUPER_ADMIN] as string;
      const response = await api()
        .get('/api/v1/admin/trips?status=completed,cancelled&pageSize=200')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      for (const trip of response.body.data.items) {
        expect(['completed', 'cancelled']).toContain(trip.status);
      }
    });

    it('rejects a status that is not in the enum', async () => {
      const token = tokens[SUPER_ADMIN] as string;
      await api()
        .get('/api/v1/admin/trips?status=nonsense')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
    });

    it('caps pageSize so one request cannot ask for the whole table', async () => {
      const token = tokens[SUPER_ADMIN] as string;
      await api()
        .get('/api/v1/admin/trips?pageSize=5000')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
    });

    it('404s on a trip id that does not exist', async () => {
      const token = tokens[SUPER_ADMIN] as string;
      await api()
        .get('/api/v1/admin/trips/00000000-0000-4000-8000-000000000000')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
    });

    it('400s on an id that is not a UUID', async () => {
      const token = tokens[SUPER_ADMIN] as string;
      await api()
        .get('/api/v1/admin/trips/not-a-uuid')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
    });
  });
});
