import { ValidationPipe, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { useTestEnv } from './test-env';

useTestEnv();

import { AppModule } from '../src/app.module';
import { resetFixtureStore } from '../src/fixtures';

const PASSWORD = 'Sawaari@123';
const SUPER_ADMIN = 'amit.ranjan@sawaari.in';

/**
 * Everything about the console login that costs an attempt.
 *
 * Separate from admin.e2e.spec.ts because /admin/auth/login allows five
 * attempts a minute — the production value — and a single spec file that both
 * signs in as several operators and deliberately fails a few would exhaust
 * it. Jest runs each file in its own process, so each gets its own bucket.
 */
describe('Admin sign-in (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    resetFixtureStore();

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const api = () => request(app.getHttpServer());
  const login = (body: Record<string, unknown>) =>
    api().post('/api/v1/admin/auth/login').send(body);

  it('rejects a malformed email before it reaches the service', async () => {
    const response = await login({ email: 'not-an-email', password: PASSWORD }).expect(400);
    expect(JSON.stringify(response.body.message)).toMatch(/email/i);
  });

  it('rejects an unknown field, so a typo is never silently ignored', async () => {
    await login({ email: SUPER_ADMIN, password: PASSWORD, role: 'super_admin' }).expect(400);
  });

  it('rejects a password shorter than the minimum', async () => {
    await login({ email: SUPER_ADMIN, password: 'short' }).expect(400);
  });

  /**
   * The auth bucket must apply here and nowhere else.
   *
   * A named throttler registered in ThrottlerModule applies to every route
   * unless it is skipped, so configuring a five-a-minute auth bucket once
   * capped the entire API at five requests a minute — the console's live
   * board, which polls every ten seconds, began returning 429 inside a
   * minute. @AuthRateLimited() now opts routes in. This pair of tests is what
   * keeps that true.
   */
  it('does not apply the auth limit to ordinary endpoints', async () => {
    const login = await api()
      .post('/api/v1/admin/auth/login')
      .send({ email: SUPER_ADMIN, password: PASSWORD })
      .expect(200);
    const token = login.body.data.accessToken as string;

    // Comfortably past the five-a-minute auth limit, on one route.
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await api()
        .get('/api/v1/admin/trips/live')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    }
  });

  // Last: this fills the bucket for the rest of the minute.
  it('throttles repeated sign-in attempts at five a minute', async () => {
    let throttled = false;
    let attempts = 0;

    // Three attempts are already spent above; a handful more must trip it.
    while (!throttled && attempts < 10) {
      attempts += 1;
      const response = await login({ email: SUPER_ADMIN, password: 'deliberately-wrong' });
      if (response.status === 429) throttled = true;
    }

    expect(throttled).toBe(true);
    expect(attempts).toBeLessThanOrEqual(5);
  });
});
