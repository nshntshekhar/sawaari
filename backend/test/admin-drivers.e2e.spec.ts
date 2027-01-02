import { ValidationPipe, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { AdminDriver, AdminDriverBoard } from '@sawaari/shared';
import { useTestEnv } from './test-env';

useTestEnv();

import { AppModule } from '../src/app.module';
import { resetFixtureStore } from '../src/fixtures';

const PASSWORD = 'Sawaari@123';
const SUPER_ADMIN = 'amit.ranjan@sawaari.in';
const PATNA_OPS = 'kavita.sharma@sawaari.in';
const SUPPORT_AGENT = 'deepak.kumar@sawaari.in';
const READ_ONLY = 'rakesh.prasad@sawaari.in';

/** The seeded applicants; see the "Applicants" block in demo_data.sql. */
const CLEAN_APPLICATION = 'Santosh Mahto'; // everything in date
const EXPIRED_INSURANCE = 'Rekha Kumari'; // insurance lapsed 18 days ago
const INCOMPLETE = 'Imran Ansari'; // no Aadhaar, no vehicle
const ALREADY_REJECTED = 'Dinesh Ram'; // licence expired

/**
 * Driver verification (OPS-05) over HTTP.
 *
 * The two things worth proving are that an operator cannot approve a driver
 * whose papers have lapsed, and that reading the queue and deciding on it are
 * different permissions — a support agent answering the phone should not be
 * able to put someone on the road.
 */
describe('Driver verification (e2e)', () => {
  let app: INestApplication;
  const tokens: Record<string, string> = {};

  beforeAll(async () => {
    resetFixtureStore();

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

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

  const api = () => request(app.getHttpServer());
  const asSuper = () => tokens[SUPER_ADMIN] as string;

  async function board(token: string, query = ''): Promise<AdminDriverBoard> {
    const response = await api()
      .get(`/api/v1/admin/drivers${query}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return response.body.data as AdminDriverBoard;
  }

  async function findByName(name: string): Promise<AdminDriver> {
    const { drivers } = await board(asSuper(), `?search=${encodeURIComponent(name)}&pageSize=200`);
    const driver = drivers.find((candidate) => candidate.fullName === name);
    if (!driver) throw new Error(`No seeded driver called ${name}`);
    return driver;
  }

  const documentNamed = (driver: AdminDriver, prefix: string) =>
    driver.documents.find((document) => document.label.startsWith(prefix));

  describe('the queue', () => {
    it('lists drivers with counts and the cities on offer', async () => {
      const data = await board(asSuper(), '?pageSize=200');

      expect(data.drivers.length).toBeGreaterThan(0);
      expect(data.counts.awaitingReview).toBe(
        data.counts.pending + data.counts.documentsSubmitted,
      );
      expect(data.counts.awaitingReview).toBeGreaterThan(0);
      expect(data.cities).toEqual(['Gaya', 'Muzaffarpur', 'Patna']);
    });

    it('puts whoever has waited longest first', async () => {
      const data = await board(asSuper(), '?pageSize=200');
      const times = data.drivers.map((driver) => Date.parse(driver.createdAt));
      expect(times).toEqual([...times].sort((a, b) => a - b));
    });

    it('filters to those awaiting review', async () => {
      const data = await board(asSuper(), '?status=pending,documents_submitted&pageSize=200');

      expect(data.drivers.length).toBeGreaterThan(0);
      for (const driver of data.drivers) {
        expect(['pending', 'documents_submitted']).toContain(driver.verificationStatus);
      }
    });

    it('works out every document’s expiry, and flags the lapsed one', async () => {
      const driver = await findByName(EXPIRED_INSURANCE);

      const insurance = documentNamed(driver, 'Insurance');
      expect(insurance?.status).toBe('expired');
      expect(insurance?.daysToExpiry).toBeLessThan(0);

      expect(documentNamed(driver, 'Pollution certificate')?.status).toBe('expiring');

      expect(driver.hasBlockingDocumentIssue).toBe(true);
    });

    it('marks an application with nothing missing as clean', async () => {
      const driver = await findByName(CLEAN_APPLICATION);

      expect(driver.hasBlockingDocumentIssue).toBe(false);
      expect(driver.documents.some((document) => document.status === 'expired')).toBe(false);
      expect(driver.vehicles).toHaveLength(1);
    });

    it('shows an incomplete application as missing what it is missing', async () => {
      const driver = await findByName(INCOMPLETE);

      expect(driver.vehicles).toHaveLength(0);
      expect(documentNamed(driver, 'Aadhaar')?.status).toBe('missing');
      expect(driver.hasBlockingDocumentIssue).toBe(true);
    });

    it('carries the reason a rejected driver was turned down', async () => {
      const driver = await findByName(ALREADY_REJECTED);

      expect(driver.verificationStatus).toBe('rejected');
      expect(driver.rejectionReason).toMatch(/licence expired/i);
    });

    it('searches by name, phone, licence number and number plate', async () => {
      for (const term of ['Santosh', '9304112233', 'BR01 20220004455', 'BR01PA9087']) {
        const data = await board(asSuper(), `?search=${encodeURIComponent(term)}`);
        expect(data.drivers.map((driver) => driver.fullName)).toContain(CLEAN_APPLICATION);
      }
    });
  });

  describe('who may see what', () => {
    it('scopes a city-limited operator to their city', async () => {
      const data = await board(tokens[PATNA_OPS] as string, '?pageSize=200');

      expect(data.cities).toEqual(['Patna']);
      for (const driver of data.drivers) expect(driver.city).toBe('Patna');
    });

    it('refuses a city outside the scope rather than answering with nothing', async () => {
      await api()
        .get('/api/v1/admin/drivers?cities=Gaya')
        .set('Authorization', `Bearer ${tokens[PATNA_OPS] as string}`)
        .expect(403);
    });

    it('refuses an unauthenticated read', async () => {
      await api().get('/api/v1/admin/drivers').expect(401);
    });

    it('lets every console role read the queue', async () => {
      for (const email of [SUPER_ADMIN, PATNA_OPS, SUPPORT_AGENT, READ_ONLY]) {
        await api()
          .get('/api/v1/admin/drivers')
          .set('Authorization', `Bearer ${tokens[email] as string}`)
          .expect(200);
      }
    });
  });

  describe('deciding', () => {
    it('refuses a support agent, who may read but not verify', async () => {
      const driver = await findByName(CLEAN_APPLICATION);

      const response = await api()
        .post(`/api/v1/admin/drivers/${driver.id}/verify`)
        .set('Authorization', `Bearer ${tokens[SUPPORT_AGENT] as string}`)
        .expect(403);

      expect(response.body.message).toMatch(/drivers\.verify/);
    });

    it('refuses a read-only operator', async () => {
      const driver = await findByName(CLEAN_APPLICATION);
      await api()
        .post(`/api/v1/admin/drivers/${driver.id}/verify`)
        .set('Authorization', `Bearer ${tokens[READ_ONLY] as string}`)
        .expect(403);
    });

    it('refuses to approve a driver whose insurance has lapsed', async () => {
      const driver = await findByName(EXPIRED_INSURANCE);

      const response = await api()
        .post(`/api/v1/admin/drivers/${driver.id}/verify`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(403);

      expect(response.body.message).toMatch(/expired/i);
      expect(response.body.message).toMatch(/Insurance/);
    });

    it('rejects with a reason, takes the driver offline, and records who did it', async () => {
      const before = await findByName(EXPIRED_INSURANCE);
      const reason = 'Insurance certificate has expired. Upload a current one and re-apply.';

      const response = await api()
        .post(`/api/v1/admin/drivers/${before.id}/reject`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ reason })
        .expect(200);

      expect(response.body.data.verificationStatus).toBe('rejected');
      expect(response.body.data.rejectionReason).toBe(reason);
      expect(response.body.data.availability).toBe('offline');
      expect(response.body.data.verifiedByAdminName).toBe('Amit Ranjan');
    });

    it('will not take a one-word rejection reason, since the driver is shown it', async () => {
      const driver = await findByName(CLEAN_APPLICATION);

      await api()
        .post(`/api/v1/admin/drivers/${driver.id}/reject`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ reason: 'no' })
        .expect(400);
    });

    it('approves a clean application and records the decision', async () => {
      const before = await findByName(CLEAN_APPLICATION);
      expect(before.verificationStatus).toBe('documents_submitted');

      const response = await api()
        .post(`/api/v1/admin/drivers/${before.id}/verify`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(200);

      expect(response.body.data.verificationStatus).toBe('verified');
      expect(response.body.data.verifiedAt).toEqual(expect.any(String));
      expect(response.body.data.verifiedByAdminName).toBe('Amit Ranjan');
      expect(response.body.data.rejectionReason).toBeNull();
    });

    it('is idempotent: approving an already-verified driver changes nothing', async () => {
      const driver = await findByName(CLEAN_APPLICATION);

      const response = await api()
        .post(`/api/v1/admin/drivers/${driver.id}/verify`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(200);

      expect(response.body.data.verifiedAt).toBe(driver.verifiedAt);
    });

    it('404s on a driver that does not exist', async () => {
      await api()
        .post('/api/v1/admin/drivers/00000000-0000-4000-8000-000000000000/verify')
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(404);
    });

    it('400s on an id that is not a UUID', async () => {
      await api()
        .post('/api/v1/admin/drivers/not-a-uuid/verify')
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(400);
    });
  });
});
