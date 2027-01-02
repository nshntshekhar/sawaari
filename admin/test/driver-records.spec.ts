import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_SUSPENSION_REASON_LENGTH, isValidRegistrationNumber } from '@sawaari/shared';
import type { AdminDriver, CreateDriverInput } from '@sawaari/shared';
import { mockServices } from '../src/services/mock';
import { resetMockStore } from '../src/services/mock/store';
import { clearSession } from '../src/services/session-store';

/**
 * Driver and vehicle records against the mock.
 *
 * The mock is what the console runs on with no database behind it, so it has
 * to refuse exactly what the API refuses — otherwise a demo teaches an
 * operator a workflow the real system will not allow. These are deliberately
 * the same assertions as backend/test/admin-driver-records.e2e.spec.ts.
 */

const memoryStorage = (): Storage => {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  };
};

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  clearSession();
  resetMockStore();
});

afterEach(() => {
  clearSession();
  vi.unstubAllGlobals();
});

const SUPER_ADMIN = 'amit.ranjan@sawaari.in';
const PATNA_OPS = 'kavita.sharma@sawaari.in';
const SUPPORT_AGENT = 'deepak.kumar@sawaari.in';
const PASSWORD = 'Sawaari@123';

async function signIn(email: string): Promise<void> {
  await mockServices.auth.login(email, PASSWORD);
}

let counter = 2000;
async function newDriver(overrides: Partial<CreateDriverInput> = {}): Promise<CreateDriverInput> {
  counter += 1;
  const suffix = String(counter);
  const types = await mockServices.drivers.vehicleTypes();
  const auto = types.find((type) => type.code === 'auto') ?? types[0];
  return {
    fullName: 'Kamlesh Yadav',
    phone: `+9198${suffix}${suffix}`.slice(0, 13),
    city: 'Patna',
    licenseNumber: `BR012020${suffix}44`,
    licenseExpiry: '2031-08-31',
    vehicle: {
      vehicleTypeId: auto?.id ?? '',
      registrationNumber: `BR01QQ${suffix}`,
    },
    ...overrides,
  };
}

/** A verified driver who is not mid-ride. */
async function suspendable(): Promise<AdminDriver> {
  const { drivers } = await mockServices.drivers.board({ pageSize: 100 });
  const hit = drivers.find(
    (driver) => driver.verificationStatus === 'verified' && driver.availability !== 'on_trip',
  );
  if (!hit) throw new Error('the fixtures no longer carry a free verified driver');
  return hit;
}

describe('the plate rule', () => {
  it('matches the schema’s own check constraint', () => {
    expect(isValidRegistrationNumber('BR01PA1234')).toBe(true);
    expect(isValidRegistrationNumber('br 01 pa 1234')).toBe(true);
    expect(isValidRegistrationNumber('BR1A1234')).toBe(true);
    expect(isValidRegistrationNumber('NOTAPLATE')).toBe(false);
    expect(isValidRegistrationNumber('BR01PA12')).toBe(false);
  });
});

describe('putting a driver on the books', () => {
  it('creates them with their vehicle, ready to review', async () => {
    await signIn(SUPER_ADMIN);
    const created = await mockServices.drivers.create(await newDriver());

    expect(created.verificationStatus).toBe('documents_submitted');
    expect(created.availability).toBe('offline');
    expect(created.vehicles).toHaveLength(1);
    expect(created.vehicles[0]?.isActive).toBe(true);
  });

  it('puts them in the verification queue', async () => {
    await signIn(SUPER_ADMIN);
    const created = await mockServices.drivers.create(await newDriver());
    const { drivers } = await mockServices.drivers.board({
      status: ['documents_submitted'],
      pageSize: 100,
    });
    expect(drivers.some((driver) => driver.id === created.id)).toBe(true);
  });

  it('refuses a phone or licence already on the books', async () => {
    await signIn(SUPER_ADMIN);
    const first = await newDriver();
    await mockServices.drivers.create(first);

    await expect(
      mockServices.drivers.create(await newDriver({ phone: first.phone })),
    ).rejects.toMatchObject({ status: 409, code: 'SAWAARI_PHONE_IN_USE' });
    await expect(
      mockServices.drivers.create(await newDriver({ licenseNumber: first.licenseNumber })),
    ).rejects.toMatchObject({ status: 409, code: 'SAWAARI_LICENCE_IN_USE' });
  });

  it('will not onboard into a city the operator does not cover', async () => {
    await signIn(PATNA_OPS);
    await expect(
      mockServices.drivers.create(await newDriver({ city: 'Muzaffarpur' })),
    ).rejects.toMatchObject({ status: 403 });
  });
});

describe('editing', () => {
  it('changes only what is sent, and clears on null', async () => {
    await signIn(SUPER_ADMIN);
    const created = await mockServices.drivers.create(await newDriver({ upiId: 'kamlesh@upi' }));

    const patched = await mockServices.drivers.update(created.id, { district: 'Patna' });
    expect(patched.district).toBe('Patna');
    expect(patched.upiId).toBe('kamlesh@upi');

    const cleared = await mockServices.drivers.update(created.id, { upiId: null });
    expect(cleared.upiId).toBeNull();
  });

  it('refuses an active vehicle belonging to somebody else', async () => {
    await signIn(SUPER_ADMIN);
    const mine = await mockServices.drivers.create(await newDriver());
    const theirs = await mockServices.drivers.create(await newDriver());

    await expect(
      mockServices.drivers.update(mine.id, { activeVehicleId: theirs.vehicles[0]?.id }),
    ).rejects.toMatchObject({ status: 400, code: 'SAWAARI_VEHICLE_NOT_OWNED' });
  });
});

describe('vehicles', () => {
  it('adds a second one and switches the driver onto it', async () => {
    await signIn(SUPER_ADMIN);
    const created = await mockServices.drivers.create(await newDriver());
    const types = await mockServices.drivers.vehicleTypes();

    const withTwo = await mockServices.drivers.addVehicle(created.id, {
      vehicleTypeId: types[0]?.id ?? '',
      registrationNumber: 'BR01WW3131',
    });
    expect(withTwo.vehicles).toHaveLength(2);

    const spare = withTwo.vehicles.find((vehicle) => !vehicle.isActive) as { id: string };
    const switched = await mockServices.drivers.update(created.id, { activeVehicleId: spare.id });
    expect(switched.vehicles.find((v) => v.id === spare.id)?.isActive).toBe(true);
  });

  it('refuses to retire the one the driver is out in', async () => {
    await signIn(SUPER_ADMIN);
    const created = await mockServices.drivers.create(await newDriver());
    const active = created.vehicles[0] as { id: string };

    await expect(
      mockServices.drivers.retireVehicle(created.id, active.id),
    ).rejects.toMatchObject({ status: 409, code: 'SAWAARI_VEHICLE_IN_USE' });
  });

  it('refuses a plate that is already on another vehicle', async () => {
    await signIn(SUPER_ADMIN);
    const first = await mockServices.drivers.create(await newDriver());
    const second = await mockServices.drivers.create(await newDriver());
    const types = await mockServices.drivers.vehicleTypes();

    await expect(
      mockServices.drivers.addVehicle(second.id, {
        vehicleTypeId: types[0]?.id ?? '',
        registrationNumber: first.vehicles[0]?.registrationNumber ?? '',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'SAWAARI_REGISTRATION_IN_USE' });
  });
});

describe('taking a driver off the road', () => {
  it('records the reason and the operator, and takes them offline', async () => {
    await signIn(SUPER_ADMIN);
    const driver = await suspendable();

    const after = await mockServices.drivers.suspend(
      driver.id,
      'Three rider complaints about refusing the metered fare in one week.',
    );
    expect(after.verificationStatus).toBe('suspended');
    expect(after.availability).toBe('offline');
    expect(after.suspendedByAdminName).toBe('Amit Ranjan');
    expect(after.suspendedAt).toBeTruthy();
  });

  it('refuses a reason shorter than the floor the trigger applies', async () => {
    await signIn(SUPER_ADMIN);
    const driver = await suspendable();

    await expect(
      mockServices.drivers.suspend(driver.id, 'x'.repeat(MIN_SUSPENSION_REASON_LENGTH - 1)),
    ).rejects.toMatchObject({ status: 400, code: 'SAWAARI_DRIVER_NO_REASON' });
    // And accepts one exactly at the limit, so the screen's counter agrees.
    await expect(
      mockServices.drivers.suspend(driver.id, 'x'.repeat(MIN_SUSPENSION_REASON_LENGTH)),
    ).resolves.toMatchObject({ verificationStatus: 'suspended' });
  });

  it('refuses a driver with a rider in the vehicle', async () => {
    await signIn(SUPER_ADMIN);
    const { drivers } = await mockServices.drivers.board({ pageSize: 100 });
    const onTrip = drivers.find((driver) => driver.availability === 'on_trip');
    expect(onTrip).toBeDefined();

    await expect(
      mockServices.drivers.suspend(
        (onTrip as AdminDriver).id,
        'A complaint arrived while they were driving.',
      ),
    ).rejects.toMatchObject({ status: 409, code: 'SAWAARI_DRIVER_ON_TRIP' });
  });

  it('refuses somebody who was never on the road', async () => {
    await signIn(SUPER_ADMIN);
    const created = await mockServices.drivers.create(await newDriver());

    await expect(
      mockServices.drivers.suspend(created.id, 'Suspending an applicant makes no sense.'),
    ).rejects.toMatchObject({ status: 409, code: 'SAWAARI_DRIVER_INVALID_TRANSITION' });
  });

  it('clears the reason on reinstating', async () => {
    await signIn(SUPER_ADMIN);
    const driver = await suspendable();
    await mockServices.drivers.suspend(driver.id, 'Held while a complaint was looked into.');

    const back = await mockServices.drivers.reinstate(driver.id);
    expect(back.verificationStatus).toBe('verified');
    expect(back.suspensionReason).toBeNull();
    expect(back.suspendedAt).toBeNull();
    expect(back.suspendedByAdminName).toBeNull();
    // Reinstating does not put them online; they do that themselves.
    expect(back.availability).toBe('offline');
  });

  it('refuses to reinstate somebody who is not suspended', async () => {
    await signIn(SUPER_ADMIN);
    const driver = await suspendable();
    await expect(mockServices.drivers.reinstate(driver.id)).rejects.toMatchObject({ status: 409 });
  });

  it('will not let the verification queue re-decide a suspended driver', async () => {
    await signIn(SUPER_ADMIN);
    const driver = await suspendable();
    await mockServices.drivers.suspend(driver.id, 'Held while a complaint was looked into.');

    await expect(mockServices.drivers.verify(driver.id)).rejects.toMatchObject({ status: 403 });
  });
});

describe('permissions', () => {
  it('lets a support agent read a record but change nothing', async () => {
    await signIn(SUPPORT_AGENT);
    const { drivers } = await mockServices.drivers.board({});
    expect(drivers.length).toBeGreaterThan(0);

    const id = (drivers[0] as AdminDriver).id;
    await expect(mockServices.drivers.create(await newDriver())).rejects.toMatchObject({
      status: 403,
    });
    await expect(mockServices.drivers.update(id, { district: 'Patna' })).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      mockServices.drivers.suspend(id, 'A support agent should not get here at all.'),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('keeps a scoped operator out of another city’s record', async () => {
    await signIn(SUPER_ADMIN);
    const { drivers } = await mockServices.drivers.board({ pageSize: 100 });
    const elsewhere = drivers.find((driver) => driver.city === 'Muzaffarpur') as AdminDriver;
    clearSession();

    await signIn(PATNA_OPS);
    await expect(
      mockServices.drivers.update(elsewhere.id, { district: 'Somewhere' }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
