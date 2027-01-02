import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_SOS_RESOLUTION_LENGTH } from '@sawaari/shared';
import type { AdminSosAlert } from '@sawaari/shared';
import { mockServices } from '../src/services/mock';
import { resetMockStore } from '../src/services/mock/store';
import { clearSession } from '../src/services/session-store';

/**
 * The SOS inbox against the mock.
 *
 * The mock is what the console runs on with no database behind it, so it has
 * to refuse exactly what the API refuses — otherwise a demo teaches an
 * operator a workflow the real system will not allow. These assertions are
 * deliberately the same ones as backend/test/admin-sos.e2e.spec.ts.
 */

// The mock session lives in localStorage, which does not exist under Node.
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
const READ_ONLY = 'rakesh.prasad@sawaari.in';
const PASSWORD = 'Sawaari@123';

async function signIn(email: string): Promise<void> {
  await mockServices.auth.login(email, PASSWORD);
}

function find(alerts: readonly AdminSosAlert[], status: string): AdminSosAlert {
  const hit = alerts.find((alert) => alert.status === status);
  if (!hit) throw new Error(`the fixtures no longer carry a ${status} alert`);
  return hit;
}

describe('the board', () => {
  it('puts the alarm nobody has touched first, then the oldest one in hand', async () => {
    await signIn(SUPER_ADMIN);
    const { alerts } = await mockServices.sos.board({});
    const open = alerts.filter((a) => a.status === 'raised' || a.status === 'acknowledged');

    expect(open[0]?.status).toBe('raised');
    expect(open[1]?.status).toBe('acknowledged');
  });

  it('counts open as waiting plus picked up, whatever is on screen', async () => {
    await signIn(SUPER_ADMIN);
    const lean = await mockServices.sos.board({});
    const full = await mockServices.sos.board({ includeClosed: true });

    expect(lean.counts.open).toBe(lean.counts.raised + lean.counts.acknowledged);
    expect(full.counts).toEqual(lean.counts);
    expect(full.alerts.length).toBeGreaterThan(lean.alerts.length);
  });

  it('carries a number for each party, because the first move is a phone call', async () => {
    await signIn(SUPER_ADMIN);
    const { alerts } = await mockServices.sos.board({});
    const alert = find(alerts, 'raised');

    expect(alert.raisedByPhone).toMatch(/^\+91\d{10}$/);
    expect(alert.counterpartPhone).toMatch(/^\+91\d{10}$/);
  });

  it('keeps a scoped operator out of another city', async () => {
    await signIn(PATNA_OPS);
    const { alerts } = await mockServices.sos.board({ includeClosed: true });

    expect(alerts.every((a) => a.city === 'Patna' || a.city === null)).toBe(true);
    // An alarm raised outside a ride has no city, so it goes to everybody
    // rather than to nobody.
    expect(alerts.some((a) => a.city === null)).toBe(true);
  });
});

describe('answering an alarm', () => {
  it('names the operator who picked it up and the one who closed it', async () => {
    await signIn(SUPER_ADMIN);
    const { alerts } = await mockServices.sos.board({});
    const alert = find(alerts, 'raised');

    const picked = await mockServices.sos.acknowledge(alert.id);
    expect(picked.status).toBe('acknowledged');
    expect(picked.acknowledgedByName).toBe('Amit Ranjan');

    const closed = await mockServices.sos.resolve(alert.id, {
      resolutionNote: 'Spoke to the rider; she is safe and the ride went on.',
    });
    expect(closed.status).toBe('resolved');
    expect(closed.acknowledgedByName).toBe('Amit Ranjan');
    expect(closed.resolvedAt).toBeTruthy();
  });

  it('closes as a false alarm when asked to', async () => {
    await signIn(SUPER_ADMIN);
    const alert = find((await mockServices.sos.board({})).alerts, 'raised');

    await mockServices.sos.acknowledge(alert.id);
    const closed = await mockServices.sos.resolve(alert.id, {
      resolutionNote: 'Pocket press; rider confirmed on the phone.',
      falseAlarm: true,
    });

    expect(closed.status).toBe('false_alarm');
  });

  it('refuses to close one nobody picked up', async () => {
    await signIn(SUPER_ADMIN);
    const alert = find((await mockServices.sos.board({})).alerts, 'raised');

    await expect(
      mockServices.sos.resolve(alert.id, { resolutionNote: 'Closing it without looking.' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('refuses a note too short to mean anything', async () => {
    await signIn(SUPER_ADMIN);
    const alert = find((await mockServices.sos.board({})).alerts, 'acknowledged');

    await expect(
      mockServices.sos.resolve(alert.id, { resolutionNote: 'x'.repeat(MIN_SOS_RESOLUTION_LENGTH - 1) }),
    ).rejects.toMatchObject({ status: 400 });
    // And accepts one exactly at the limit, so the screen's counter agrees
    // with the service.
    await expect(
      mockServices.sos.resolve(alert.id, { resolutionNote: 'x'.repeat(MIN_SOS_RESOLUTION_LENGTH) }),
    ).resolves.toMatchObject({ status: 'resolved' });
  });

  it('refuses a second operator on an alarm somebody already holds', async () => {
    await signIn(SUPER_ADMIN);
    const alert = find((await mockServices.sos.board({})).alerts, 'acknowledged');

    await expect(mockServices.sos.acknowledge(alert.id)).rejects.toMatchObject({ status: 409 });

    const after = find((await mockServices.sos.board({})).alerts, 'acknowledged');
    expect(after.acknowledgedByName).toBe(alert.acknowledgedByName);
  });

  it('will not reopen a closed alarm', async () => {
    await signIn(SUPER_ADMIN);
    const closed = (await mockServices.sos.board({ includeClosed: true })).alerts.find(
      (a) => a.status === 'false_alarm',
    ) as AdminSosAlert;

    await expect(mockServices.sos.acknowledge(closed.id)).rejects.toMatchObject({ status: 409 });
  });

  it('refuses a read-only operator, who may look but not answer', async () => {
    await signIn(READ_ONLY);
    const { alerts } = await mockServices.sos.board({});
    expect(alerts.length).toBeGreaterThan(0); // they can see the board

    // 403 whatever state the alert is in: the permission is checked before
    // anything is read, so a read-only operator is never told why an alert
    // could not have been answered anyway.
    const alert = alerts[0] as AdminSosAlert;
    await expect(mockServices.sos.acknowledge(alert.id)).rejects.toMatchObject({ status: 403 });
    await expect(
      mockServices.sos.resolve(alert.id, { resolutionNote: 'Should never get written.' }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('refuses to touch an alarm in a city the operator does not cover', async () => {
    await signIn(SUPER_ADMIN);
    const muzaffarpur = (await mockServices.sos.board({})).alerts.find(
      (a) => a.city === 'Muzaffarpur',
    ) as AdminSosAlert;
    clearSession();

    await signIn(PATNA_OPS);
    await expect(mockServices.sos.acknowledge(muzaffarpur.id)).rejects.toMatchObject({
      status: 403,
    });
  });
});
