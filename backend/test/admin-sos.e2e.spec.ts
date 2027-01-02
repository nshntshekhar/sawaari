import { ValidationPipe, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { AdminSosAlert, AdminSosBoard } from '@sawaari/shared';
import { useTestEnv } from './test-env';

useTestEnv();

import { AppModule } from '../src/app.module';
import { resetFixtureStore } from '../src/fixtures';

const PASSWORD = 'Sawaari@123';
const SUPER_ADMIN = 'amit.ranjan@sawaari.in'; // all cities, sos.write
const PATNA_OPS = 'kavita.sharma@sawaari.in'; // Patna only, sos.write
const SUPPORT_AGENT = 'deepak.kumar@sawaari.in'; // 3 cities, sos.write
const READ_ONLY = 'rakesh.prasad@sawaari.in'; // Patna, sos.read only

/**
 * The SOS inbox (OPS-07) over HTTP.
 *
 * A panic button is the one screen where being wrong is expensive, so what is
 * proved here is mostly what the API refuses: closing an alarm nobody picked
 * up, closing one with no account of what happened, two operators answering
 * the same alarm, and an operator reading an alarm from a city they do not
 * cover. The happy path is one test; the refusals are the rest.
 */
describe('SOS inbox (e2e)', () => {
  let app: INestApplication;
  const tokens: Record<string, string> = {};

  async function build(): Promise<void> {
    resetFixtureStore();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
  }

  beforeAll(async () => {
    await build();
    for (const email of [SUPER_ADMIN, PATNA_OPS, SUPPORT_AGENT, READ_ONLY]) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/admin/auth/login')
        .send({ email, password: PASSWORD })
        .expect(200);
      tokens[email] = response.body.data.accessToken as string;
    }
  });

  afterAll(async () => {
    await app.close();
  });

  /*
   * Acknowledging and resolving write through the store, so every test that
   * changes an alert needs its own copy of the fixtures. Sign-in happens once
   * in beforeAll because the auth throttle allows five attempts a minute.
   */
  beforeEach(async () => {
    await app.close();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    resetFixtureStore();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
  });

  const api = () => request(app.getHttpServer());
  const asSuper = () => tokens[SUPER_ADMIN] as string;

  async function board(token: string, query = ''): Promise<AdminSosBoard> {
    const response = await api()
      .get(`/api/v1/admin/sos${query}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return response.body.data as AdminSosBoard;
  }

  function find(alerts: readonly AdminSosAlert[], status: string): AdminSosAlert {
    const hit = alerts.find((alert) => alert.status === status);
    if (!hit) throw new Error(`the fixtures no longer carry a ${status} alert`);
    return hit;
  }

  describe('reading the board', () => {
    it('puts the alert nobody has touched above the one somebody already has', async () => {
      const { alerts } = await board(asSuper());
      const open = alerts.filter((a) => a.status === 'raised' || a.status === 'acknowledged');

      expect(open.length).toBeGreaterThanOrEqual(2);
      expect(open[0]?.status).toBe('raised');
      // Even though the acknowledged one came in first. Age only decides
      // between alerts at the same stage.
      const raised = open[0] as AdminSosAlert;
      const acknowledged = open[1] as AdminSosAlert;
      expect(acknowledged.status).toBe('acknowledged');
      expect(acknowledged.createdAt < raised.createdAt).toBe(true);
    });

    it('carries both parties so the operator can telephone somebody', async () => {
      const { alerts } = await board(asSuper());
      const alert = find(alerts, 'raised');

      expect(alert.raisedByName).toBeTruthy();
      expect(alert.raisedByPhone).toMatch(/^\+91\d{10}$/);
      expect(alert.counterpartName).toBeTruthy();
      expect(alert.counterpartPhone).toMatch(/^\+91\d{10}$/);
      expect(alert.tripCode).toBeTruthy();
    });

    it('counts the open ones as waiting plus picked up', async () => {
      const { counts } = await board(asSuper());
      expect(counts.open).toBe(counts.raised + counts.acknowledged);
    });

    it('keeps an operator out of a city they do not cover', async () => {
      const all = await board(asSuper());
      const patna = await board(tokens[PATNA_OPS] as string);

      const muzaffarpur = all.alerts.filter((a) => a.city === 'Muzaffarpur');
      expect(muzaffarpur.length).toBeGreaterThan(0);
      expect(patna.alerts.some((a) => a.city === 'Muzaffarpur')).toBe(false);

      // Matching admin-trips: the console tells an operator their account
      // does not cover that city rather than pretending the record is not
      // there — they are staff, and a confusing 404 wastes time in an
      // emergency.
      const hidden = muzaffarpur[0] as AdminSosAlert;
      const denied = await api()
        .get(`/api/v1/admin/sos/${hidden.id}`)
        .set('Authorization', `Bearer ${tokens[PATNA_OPS] as string}`)
        .expect(403);
      expect(denied.body.message).toContain('Muzaffarpur');
    });

    it('shows an alarm raised outside a ride to every city', async () => {
      // No trip means no city to scope it by. Leaving it to nobody is worse
      // than showing it to everybody.
      const patna = await board(tokens[PATNA_OPS] as string, '?includeClosed=true');
      expect(patna.alerts.some((a) => a.city === null)).toBe(true);
    });

    it('hides closed alerts unless they are asked for', async () => {
      const lean = await board(asSuper());
      const full = await board(asSuper(), '?includeClosed=true');

      expect(lean.alerts.every((a) => a.status === 'raised' || a.status === 'acknowledged')).toBe(
        true,
      );
      expect(full.alerts.length).toBeGreaterThan(lean.alerts.length);
      // The counts describe the whole board either way, so the header does
      // not change when the operator ticks the box.
      expect(full.counts).toEqual(lean.counts);
    });
  });

  describe('answering an alarm', () => {
    it('records who picked it up, then who closed it and why', async () => {
      const { alerts } = await board(asSuper());
      const alert = find(alerts, 'raised');

      const picked = await api()
        .post(`/api/v1/admin/sos/${alert.id}/acknowledge`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(200);
      const acknowledged = picked.body.data as AdminSosAlert;
      expect(acknowledged.status).toBe('acknowledged');
      expect(acknowledged.acknowledgedByName).toBe('Amit Ranjan');
      expect(acknowledged.acknowledgedAt).toBeTruthy();

      const closed = await api()
        .post(`/api/v1/admin/sos/${alert.id}/resolve`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ resolutionNote: 'Called the rider, she is safe; driver had taken a detour.' })
        .expect(200);
      const resolved = closed.body.data as AdminSosAlert;
      expect(resolved.status).toBe('resolved');
      expect(resolved.resolvedAt).toBeTruthy();
      expect(resolved.resolutionNote).toContain('she is safe');
      // The name of whoever picked it up survives the close.
      expect(resolved.acknowledgedByName).toBe('Amit Ranjan');
    });

    it('closes as a false alarm when that is what it was', async () => {
      const { alerts } = await board(asSuper());
      const alert = find(alerts, 'raised');

      await api()
        .post(`/api/v1/admin/sos/${alert.id}/acknowledge`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(200);
      const response = await api()
        .post(`/api/v1/admin/sos/${alert.id}/resolve`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ resolutionNote: 'Button pressed in a pocket; rider confirmed.', falseAlarm: true })
        .expect(200);

      expect((response.body.data as AdminSosAlert).status).toBe('false_alarm');
    });

    it('refuses to close an alarm nobody has picked up', async () => {
      const { alerts } = await board(asSuper());
      const alert = find(alerts, 'raised');

      const response = await api()
        .post(`/api/v1/admin/sos/${alert.id}/resolve`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ resolutionNote: 'Nothing came of it in the end.' })
        .expect(409);

      expect(response.body.message).toMatch(/picked up|acknowledg/i);
    });

    it('refuses to close one without saying what happened', async () => {
      const { alerts } = await board(asSuper());
      const alert = find(alerts, 'acknowledged');

      await api()
        .post(`/api/v1/admin/sos/${alert.id}/resolve`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ resolutionNote: 'ok' })
        .expect(400);

      await api()
        .post(`/api/v1/admin/sos/${alert.id}/resolve`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({})
        .expect(400);
    });

    it('refuses a second operator on an alarm somebody already holds', async () => {
      // Two people answering the same alarm is how both assume the other is
      // handling it. Whoever pressed the button first keeps it.
      const { alerts } = await board(asSuper());
      const alert = find(alerts, 'acknowledged');

      const response = await api()
        .post(`/api/v1/admin/sos/${alert.id}/acknowledge`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(409);

      expect(response.body.message).toMatch(/already/i);

      // And the first operator's name is untouched.
      const after = await board(asSuper());
      expect(find(after.alerts, 'acknowledged').acknowledgedByName).toBe(
        alert.acknowledgedByName,
      );
    });

    it('will not reopen an alarm that is already closed', async () => {
      const { alerts } = await board(asSuper(), '?includeClosed=true');
      const closed = alerts.find((a) => a.status === 'false_alarm') as AdminSosAlert;

      await api()
        .post(`/api/v1/admin/sos/${closed.id}/acknowledge`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(409);
      await api()
        .post(`/api/v1/admin/sos/${closed.id}/resolve`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ resolutionNote: 'Trying to close it a second time.' })
        .expect(409);
    });
  });

  describe('permissions', () => {
    it('lets a read-only operator see the board but not answer it', async () => {
      const { alerts } = await board(tokens[READ_ONLY] as string);
      expect(alerts.length).toBeGreaterThan(0);

      const alert = alerts[0] as AdminSosAlert;
      await api()
        .post(`/api/v1/admin/sos/${alert.id}/acknowledge`)
        .set('Authorization', `Bearer ${tokens[READ_ONLY] as string}`)
        .expect(403);
      await api()
        .post(`/api/v1/admin/sos/${alert.id}/resolve`)
        .set('Authorization', `Bearer ${tokens[READ_ONLY] as string}`)
        .send({ resolutionNote: 'A read-only operator should not get here.' })
        .expect(403);
    });

    it('lets a support agent answer one, since that is the job', async () => {
      const { alerts } = await board(tokens[SUPPORT_AGENT] as string);
      const alert = find(alerts, 'raised');

      const response = await api()
        .post(`/api/v1/admin/sos/${alert.id}/acknowledge`)
        .set('Authorization', `Bearer ${tokens[SUPPORT_AGENT] as string}`)
        .expect(200);
      expect((response.body.data as AdminSosAlert).acknowledgedByName).toBe('Deepak Kumar');
    });

    it('turns away a request with no token at all', async () => {
      await api().get('/api/v1/admin/sos').expect(401);
    });

    it('404s an id that is not an alert', async () => {
      await api()
        .get('/api/v1/admin/sos/16000001-0000-0000-0000-00000000ffff')
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(404);
    });
  });
});
