import { ValidationPipe, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { AdminDriver, AdminDriverBoard, CreateDriverInput } from '@sawaari/shared';
import { useTestEnv } from './test-env';

useTestEnv();

import { AppModule } from '../src/app.module';
import { resetFixtureStore } from '../src/fixtures';

const PASSWORD = 'Sawaari@123';
const SUPER_ADMIN = 'amit.ranjan@sawaari.in'; // all cities, drivers.write
const PATNA_OPS = 'kavita.sharma@sawaari.in'; // Patna only, drivers.write
const SUPPORT_AGENT = 'deepak.kumar@sawaari.in'; // drivers.read, no write
const READ_ONLY = 'rakesh.prasad@sawaari.in';

/**
 * Driver and vehicle records (OPS-06) over HTTP.
 *
 * Creating is the load-bearing half: nothing else in Sawaari makes a driver,
 * so if this is wrong the platform has no way to onboard anybody. The rest is
 * mostly refusals — the things that must not be possible from a console, each
 * of which has a rider or a livelihood on the other side of it.
 */
describe('Driver records (e2e)', () => {
  let app: INestApplication;
  const tokens: Record<string, string> = {};
  let autoTypeId: string;

  async function boot(): Promise<INestApplication> {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const built = moduleRef.createNestApplication({ logger: false });
    built.setGlobalPrefix('api/v1');
    built.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await built.init();
    return built;
  }

  beforeAll(async () => {
    resetFixtureStore();
    app = await boot();
    for (const email of [SUPER_ADMIN, PATNA_OPS, SUPPORT_AGENT, READ_ONLY]) {
      const response = await request(app.getHttpServer())
        .post('/api/v1/admin/auth/login')
        .send({ email, password: PASSWORD })
        .expect(200);
      tokens[email] = response.body.data.accessToken as string;
    }
    const types = await request(app.getHttpServer()).get('/api/v1/vehicle-types').expect(200);
    autoTypeId = (types.body.data as Array<{ id: string; code: string }>).find(
      (type) => type.code === 'auto',
    )?.id as string;
    expect(autoTypeId).toBeDefined();
  });

  afterAll(async () => {
    await app.close();
  });

  /* Writes mutate the store, so each test gets its own copy of the fixtures.
     Sign-in happens once above — the auth throttle allows five a minute. */
  beforeEach(async () => {
    await app.close();
    resetFixtureStore();
    app = await boot();
  });

  const api = () => request(app.getHttpServer());
  const asSuper = () => tokens[SUPER_ADMIN] as string;

  let plateCounter = 1000;
  function newDriver(overrides: Partial<CreateDriverInput> = {}): CreateDriverInput {
    plateCounter += 1;
    const suffix = String(plateCounter).padStart(4, '0');
    return {
      fullName: 'Kamlesh Yadav',
      phone: `+9198${suffix}${suffix.slice(0, 2)}44`.slice(0, 13),
      city: 'Patna',
      licenseNumber: `BR012020${suffix}443`,
      licenseExpiry: '2031-08-31',
      vehicle: {
        vehicleTypeId: autoTypeId,
        registrationNumber: `BR01QQ${suffix}`,
      },
      ...overrides,
    };
  }

  async function create(
    input: CreateDriverInput,
    token = asSuper(),
    expectStatus = 201,
  ): Promise<AdminDriver> {
    const response = await api()
      .post('/api/v1/admin/drivers')
      .set('Authorization', `Bearer ${token}`)
      .send(input)
      .expect(expectStatus);
    return response.body.data as AdminDriver;
  }

  async function board(token = asSuper(), query = ''): Promise<AdminDriverBoard> {
    const response = await api()
      .get(`/api/v1/admin/drivers${query}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return response.body.data as AdminDriverBoard;
  }

  /** A verified driver who is not mid-ride, which suspension needs. */
  async function suspendableDriver(): Promise<AdminDriver> {
    const { drivers } = await board(asSuper(), '?pageSize=100');
    const hit = drivers.find(
      (driver) => driver.verificationStatus === 'verified' && driver.availability !== 'on_trip',
    );
    if (!hit) throw new Error('the fixtures no longer carry a free verified driver');
    return hit;
  }

  describe('putting a driver on the books', () => {
    it('creates the person, the driver and the vehicle together', async () => {
      const created = await create(newDriver());

      expect(created.fullName).toBe('Kamlesh Yadav');
      expect(created.userId).toBeTruthy();
      expect(created.vehicles).toHaveLength(1);
      // The vehicle is theirs, and it is the one they would drive.
      expect(created.vehicles[0]?.isActive).toBe(true);
      expect(created.vehicles[0]?.status).toBe('active');
    });

    it('never lands them verified, whatever the operator wants', async () => {
      const created = await create(newDriver());

      // Typing the form and deciding somebody is fit to drive are two jobs.
      expect(created.verificationStatus).toBe('documents_submitted');
      expect(created.verifiedAt).toBeNull();
      expect(created.availability).toBe('offline');
      // And they turn up in the verification queue.
      const queue = await board(asSuper(), '?status=documents_submitted&pageSize=100');
      expect(queue.drivers.some((driver) => driver.id === created.id)).toBe(true);
    });

    it('normalises the plate the way the schema stores it', async () => {
      const created = await create(
        newDriver({
          vehicle: { vehicleTypeId: autoTypeId, registrationNumber: 'br 01 zz 9191' },
        }),
      );
      expect(created.vehicles[0]?.registrationNumber).toBe('BR01ZZ9191');
    });

    it('refuses a plate the database would refuse', async () => {
      await api()
        .post('/api/v1/admin/drivers')
        .set('Authorization', `Bearer ${asSuper()}`)
        .send(newDriver({ vehicle: { vehicleTypeId: autoTypeId, registrationNumber: 'NOTAPLATE' } }))
        .expect(400);
    });

    it('refuses a phone that is not an Indian mobile', async () => {
      await api()
        .post('/api/v1/admin/drivers')
        .set('Authorization', `Bearer ${asSuper()}`)
        .send(newDriver({ phone: '+12125550123' }))
        .expect(400);
    });

    it('names the field when the phone or licence is already taken', async () => {
      const first = newDriver();
      await create(first);

      const duplicatePhone = await api()
        .post('/api/v1/admin/drivers')
        .set('Authorization', `Bearer ${asSuper()}`)
        .send(newDriver({ phone: first.phone }))
        .expect(409);
      expect(duplicatePhone.body.code).toBe('SAWAARI_PHONE_IN_USE');

      const duplicateLicence = await api()
        .post('/api/v1/admin/drivers')
        .set('Authorization', `Bearer ${asSuper()}`)
        .send(newDriver({ licenseNumber: first.licenseNumber }))
        .expect(409);
      expect(duplicateLicence.body.code).toBe('SAWAARI_LICENCE_IN_USE');
    });

    it('will not onboard into a city the operator does not cover', async () => {
      await api()
        .post('/api/v1/admin/drivers')
        .set('Authorization', `Bearer ${tokens[PATNA_OPS] as string}`)
        .send(newDriver({ city: 'Muzaffarpur' }))
        .expect(403);
    });
  });

  describe('editing', () => {
    it('changes only what is sent', async () => {
      const created = await create(newDriver({ upiId: 'kamlesh@upi' }));

      const response = await api()
        .patch(`/api/v1/admin/drivers/${created.id}`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ district: 'Patna' })
        .expect(200);
      const after = response.body.data as AdminDriver;

      expect(after.district).toBe('Patna');
      // Nothing else moved, which is the whole point of a PATCH on a record
      // that holds somebody's bank details.
      expect(after.upiId).toBe('kamlesh@upi');
      expect(after.fullName).toBe(created.fullName);
      expect(after.licenseNumber).toBe(created.licenseNumber);
    });

    it('clears a field when null is sent, rather than ignoring it', async () => {
      const created = await create(newDriver({ upiId: 'kamlesh@upi' }));

      const response = await api()
        .patch(`/api/v1/admin/drivers/${created.id}`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ upiId: null })
        .expect(200);
      expect((response.body.data as AdminDriver).upiId).toBeNull();
    });

    it('refuses an active vehicle that belongs to somebody else', async () => {
      const mine = await create(newDriver());
      const theirs = await create(newDriver());

      const response = await api()
        .patch(`/api/v1/admin/drivers/${mine.id}`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ activeVehicleId: theirs.vehicles[0]?.id })
        .expect(400);
      expect(response.body.code).toBe('SAWAARI_VEHICLE_NOT_OWNED');
    });
  });

  describe('vehicles', () => {
    it('adds a second vehicle and lets the driver be switched to it', async () => {
      const created = await create(newDriver());

      const added = await api()
        .post(`/api/v1/admin/drivers/${created.id}/vehicles`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ vehicleTypeId: autoTypeId, registrationNumber: 'BR01WW5151' })
        .expect(201);
      const withTwo = added.body.data as AdminDriver;
      expect(withTwo.vehicles).toHaveLength(2);

      const second = withTwo.vehicles.find((vehicle) => !vehicle.isActive) as { id: string };
      const switched = await api()
        .patch(`/api/v1/admin/drivers/${created.id}`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ activeVehicleId: second.id })
        .expect(200);
      expect(
        (switched.body.data as AdminDriver).vehicles.find((v) => v.id === second.id)?.isActive,
      ).toBe(true);
    });

    it('refuses to retire the vehicle the driver is out in', async () => {
      const created = await create(newDriver());
      const active = created.vehicles[0] as { id: string };

      const response = await api()
        .post(`/api/v1/admin/drivers/${created.id}/vehicles/${active.id}/retire`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(409);
      expect(response.body.code).toBe('SAWAARI_VEHICLE_IN_USE');
    });

    it('retires a spare, leaving it readable on old trips', async () => {
      const created = await create(newDriver());
      const added = await api()
        .post(`/api/v1/admin/drivers/${created.id}/vehicles`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ vehicleTypeId: autoTypeId, registrationNumber: 'BR01WW6161' })
        .expect(201);
      const spare = (added.body.data as AdminDriver).vehicles.find((v) => !v.isActive) as {
        id: string;
      };

      const response = await api()
        .post(`/api/v1/admin/drivers/${created.id}/vehicles/${spare.id}/retire`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(200);
      const after = response.body.data as AdminDriver;
      // Inactive, not gone: a trip from last month still names this plate.
      expect(after.vehicles.find((v) => v.id === spare.id)?.status).toBe('inactive');
      expect(after.vehicles).toHaveLength(2);
    });

    it('refuses a plate that is already on another vehicle', async () => {
      const first = await create(newDriver());
      const plate = first.vehicles[0]?.registrationNumber as string;
      const second = await create(newDriver());

      const response = await api()
        .post(`/api/v1/admin/drivers/${second.id}/vehicles`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ vehicleTypeId: autoTypeId, registrationNumber: plate })
        .expect(409);
      expect(response.body.code).toBe('SAWAARI_REGISTRATION_IN_USE');
    });
  });

  describe('taking a driver off the road', () => {
    it('records the reason and the operator, and takes them offline', async () => {
      const driver = await suspendableDriver();

      const response = await api()
        .post(`/api/v1/admin/drivers/${driver.id}/suspend`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ reason: 'Three rider complaints about refusing the metered fare in one week.' })
        .expect(200);
      const after = response.body.data as AdminDriver;

      expect(after.verificationStatus).toBe('suspended');
      expect(after.availability).toBe('offline');
      expect(after.suspensionReason).toContain('metered fare');
      expect(after.suspendedAt).toBeTruthy();
      expect(after.suspendedByAdminName).toBe('Amit Ranjan');
    });

    it('refuses a reason too short to mean anything', async () => {
      const driver = await suspendableDriver();
      await api()
        .post(`/api/v1/admin/drivers/${driver.id}/suspend`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ reason: 'bad' })
        .expect(400);
      await api()
        .post(`/api/v1/admin/drivers/${driver.id}/suspend`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({})
        .expect(400);
    });

    it('refuses to suspend a driver with a rider in the vehicle', async () => {
      const { drivers } = await board(asSuper(), '?pageSize=100');
      const onTrip = drivers.find((driver) => driver.availability === 'on_trip');
      expect(onTrip).toBeDefined();

      const response = await api()
        .post(`/api/v1/admin/drivers/${(onTrip as AdminDriver).id}/suspend`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ reason: 'A complaint came in while they were driving.' })
        .expect(409);
      expect(response.body.code).toBe('SAWAARI_DRIVER_ON_TRIP');
    });

    it('refuses to suspend somebody who was never on the road', async () => {
      const created = await create(newDriver());
      const response = await api()
        .post(`/api/v1/admin/drivers/${created.id}/suspend`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ reason: 'Suspending an applicant makes no sense.' })
        .expect(409);
      expect(response.body.code).toBe('SAWAARI_DRIVER_INVALID_TRANSITION');
    });

    it('clears the reason on reinstating, so nobody carries a stale accusation', async () => {
      const driver = await suspendableDriver();
      await api()
        .post(`/api/v1/admin/drivers/${driver.id}/suspend`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ reason: 'Held while a complaint was looked into.' })
        .expect(200);

      const response = await api()
        .post(`/api/v1/admin/drivers/${driver.id}/reinstate`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(200);
      const after = response.body.data as AdminDriver;

      expect(after.verificationStatus).toBe('verified');
      expect(after.suspensionReason).toBeNull();
      expect(after.suspendedAt).toBeNull();
      expect(after.suspendedByAdminName).toBeNull();
      // Reinstating does not put them online; they do that themselves.
      expect(after.availability).toBe('offline');
    });

    it('refuses to reinstate somebody who is not suspended', async () => {
      const driver = await suspendableDriver();
      await api()
        .post(`/api/v1/admin/drivers/${driver.id}/reinstate`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(409);
    });

    it('will not let the verification queue re-decide a suspended driver', async () => {
      const driver = await suspendableDriver();
      await api()
        .post(`/api/v1/admin/drivers/${driver.id}/suspend`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .send({ reason: 'Held while a complaint was looked into.' })
        .expect(200);

      // OPS-05 defers suspension to this screen, and says so.
      await api()
        .post(`/api/v1/admin/drivers/${driver.id}/verify`)
        .set('Authorization', `Bearer ${asSuper()}`)
        .expect(403);
    });
  });

  describe('permissions', () => {
    it('lets a support agent read a record but change nothing', async () => {
      const token = tokens[SUPPORT_AGENT] as string;
      const { drivers } = await board(token);
      expect(drivers.length).toBeGreaterThan(0);

      const id = (drivers[0] as AdminDriver).id;
      await api()
        .post('/api/v1/admin/drivers')
        .set('Authorization', `Bearer ${token}`)
        .send(newDriver())
        .expect(403);
      await api()
        .patch(`/api/v1/admin/drivers/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ district: 'Patna' })
        .expect(403);
      await api()
        .post(`/api/v1/admin/drivers/${id}/suspend`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'A support agent should not get here at all.' })
        .expect(403);
    });

    it('turns away a read-only operator the same way', async () => {
      const token = tokens[READ_ONLY] as string;
      const { drivers } = await board(token);
      await api()
        .post(`/api/v1/admin/drivers/${(drivers[0] as AdminDriver).id}/suspend`)
        .set('Authorization', `Bearer ${token}`)
        .send({ reason: 'A read-only operator should not get here either.' })
        .expect(403);
    });

    it('keeps a scoped operator out of another city’s record', async () => {
      const all = await board(asSuper(), '?pageSize=100');
      const elsewhere = all.drivers.find((driver) => driver.city === 'Muzaffarpur');
      expect(elsewhere).toBeDefined();

      await api()
        .patch(`/api/v1/admin/drivers/${(elsewhere as AdminDriver).id}`)
        .set('Authorization', `Bearer ${tokens[PATNA_OPS] as string}`)
        .send({ district: 'Somewhere' })
        .expect(403);
    });
  });
});
