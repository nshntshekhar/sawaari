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
