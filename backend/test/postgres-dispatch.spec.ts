import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { DEMO_IDS, OFFER_TTL_SECONDS } from '@sawaari/shared';
import { refreshDriverLocations } from './refresh-locations';

/**
 * The dispatch rules as the database enforces them.
 *
 * The mock repository reproduces these in memory, and dispatch.spec.ts proves
 * the service behaves. This suite proves the database would still hold the
 * line if a second process, a psql session or a future bug tried to go around
 * the service — which is the only reason to put the rules in the schema at all.
 */
const connectionString = process.env.PARITY_DATABASE_URL ?? process.env.DATABASE_URL;
const describeIfDatabase = connectionString ? describe : describe.skip;

describeIfDatabase('Dispatch rules in Postgres', () => {
  let pool: Pool;
  /** Offers already in the database before this suite ran. */
  let offersBefore = 0;

  const TRIP = DEMO_IDS.trip.canonical;

  beforeAll(async () => {
    pool = new Pool({ connectionString });
    await refreshDriverLocations((sql) => pool.query(sql));

    const { rows } = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM trip_offers`,
    );
    offersBefore = Number(rows[0]?.count ?? 0);
  });

  afterAll(async () => {
    await pool.end();
  });

  /** A trip that is actually waiting for a driver, plus a free verified one. */
  async function waitingTrip(): Promise<{ tripId: string; driverId: string; vehicleId: string }> {
    const { rows } = await pool.query<{ id: string }>(
      `SELECT id FROM trips WHERE status = 'requested' AND driver_id IS NULL LIMIT 1`,
    );
    const tripId = rows[0]?.id as string;
    expect(tripId).toBeDefined();

    /*
     * Not just any free driver: one who has not already been offered this ride.
     * The demo data ships a dispatch history for the waiting trip, and
     * uq_trip_offers_driver_trip allows a driver one offer per trip however
     * many waves it takes — so picking a driver from that history would fail
     * on the insert rather than on the rule each case is actually testing.
     */
    const { rows: drivers } = await pool.query<{ id: string; active_vehicle_id: string }>(
      `SELECT d.id, d.active_vehicle_id
         FROM drivers d
        WHERE d.verification_status = 'verified'
          AND d.active_vehicle_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM trips t
             WHERE t.driver_id = d.id AND trip_status_is_live(t.status)
          )
          AND NOT EXISTS (
            SELECT 1 FROM trip_offers o
             WHERE o.driver_id = d.id AND o.trip_id = $1
          )
        LIMIT 1`,
      [tripId],
    );
    const driver = drivers[0];
    expect(driver).toBeDefined();

    return {
      tripId,
      driverId: driver?.id as string,
      vehicleId: driver?.active_vehicle_id as string,
    };
  }

  async function offer(
    tripId: string,
    driverId: string,
    vehicleId: string,
    seconds = OFFER_TTL_SECONDS,
  ): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO trip_offers (id, trip_id, ride_request_id, driver_id, vehicle_id, wave, distance_metres, expires_at)
       SELECT $1, t.id, t.ride_request_id, $2, $3, 1, 850, now() + ($4 || ' seconds')::interval
         FROM trips t WHERE t.id = $5
       RETURNING id`,
      [randomUUID(), driverId, vehicleId, String(seconds), tripId],
    );
    return rows[0]?.id as string;
  }

  /** Each case gets its own transaction and rolls back, so the seed survives. */
  async function inRollback<T>(work: (client: import('pg').PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      return result;
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  it('refuses an offer on a trip that already has a driver', async () => {
    const { driverId, vehicleId } = await waitingTrip();

    await expect(offer(TRIP, driverId, vehicleId)).rejects.toMatchObject({
      message: expect.stringContaining('SAWAARI_TRIP_NOT_DISPATCHABLE'),
    });
  });

  it('refuses an offer to a driver who is not verified', async () => {
    const { tripId } = await waitingTrip();
    const { rows } = await pool.query<{ id: string; vehicle_id: string }>(
      `SELECT d.id, v.id AS vehicle_id
         FROM drivers d JOIN vehicles v ON v.driver_id = d.id
        WHERE d.verification_status <> 'verified' LIMIT 1`,
    );
    const applicant = rows[0];
    expect(applicant).toBeDefined();

    await expect(
      offer(tripId, applicant?.id as string, applicant?.vehicle_id as string),
    ).rejects.toMatchObject({
      message: expect.stringContaining('SAWAARI_DRIVER_NOT_VERIFIED'),
    });
  });

  it('lets a driver hold only one open offer at a time', async () => {
    const { tripId, driverId, vehicleId } = await waitingTrip();

    await inRollback(async (client) => {
      await client.query(
        `INSERT INTO trip_offers (id, trip_id, ride_request_id, driver_id, vehicle_id, wave, distance_metres, expires_at)
         SELECT $1, t.id, t.ride_request_id, $2, $3, 1, 850, now() + interval '25 seconds'
           FROM trips t WHERE t.id = $4`,
        [randomUUID(), driverId, vehicleId, tripId],
      );

      // A second open offer to the same driver, even for the same ride.
      await expect(
        client.query(
          `INSERT INTO trip_offers (id, trip_id, ride_request_id, driver_id, vehicle_id, wave, distance_metres, expires_at)
           SELECT $1, t.id, t.ride_request_id, $2, $3, 2, 900, now() + interval '25 seconds'
             FROM trips t WHERE t.id = $4`,
          [randomUUID(), driverId, vehicleId, tripId],
        ),
      ).rejects.toMatchObject({ code: '23505' });
    });
  });

  it('lets only one driver accept a ride', async () => {
    const { tripId, driverId, vehicleId } = await waitingTrip();

    const { rows: others } = await pool.query<{ id: string; active_vehicle_id: string }>(
      `SELECT d.id, d.active_vehicle_id FROM drivers d
        WHERE d.verification_status = 'verified' AND d.id <> $1 AND d.active_vehicle_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM trip_offers o WHERE o.driver_id = d.id AND o.trip_id = $2
          )
        LIMIT 1`,
      [driverId, tripId],
    );
    const second = others[0];
    expect(second).toBeDefined();

    await inRollback(async (client) => {
      const first = await client.query<{ id: string }>(
        `INSERT INTO trip_offers (id, trip_id, ride_request_id, driver_id, vehicle_id, wave, distance_metres, expires_at)
         SELECT $1, t.id, t.ride_request_id, $2, $3, 1, 850, now() + interval '25 seconds'
           FROM trips t WHERE t.id = $4 RETURNING id`,
        [randomUUID(), driverId, vehicleId, tripId],
      );
      const other = await client.query<{ id: string }>(
        `INSERT INTO trip_offers (id, trip_id, ride_request_id, driver_id, vehicle_id, wave, distance_metres, expires_at)
         SELECT $1, t.id, t.ride_request_id, $2, $3, 1, 950, now() + interval '25 seconds'
           FROM trips t WHERE t.id = $4 RETURNING id`,
        [randomUUID(), second?.id, second?.active_vehicle_id, tripId],
      );

      await client.query(`UPDATE trip_offers SET status = 'accepted' WHERE id = $1`, [
        first.rows[0]?.id,
      ]);

      await expect(
        client.query(`UPDATE trip_offers SET status = 'accepted' WHERE id = $1`, [
          other.rows[0]?.id,
        ]),
      ).rejects.toMatchObject({ code: '23505' });
    });
  });

  it('refuses to answer an offer that has already been answered', async () => {
    const { tripId, driverId, vehicleId } = await waitingTrip();

    await inRollback(async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO trip_offers (id, trip_id, ride_request_id, driver_id, vehicle_id, wave, distance_metres, expires_at)
         SELECT $1, t.id, t.ride_request_id, $2, $3, 1, 850, now() + interval '25 seconds'
           FROM trips t WHERE t.id = $4 RETURNING id`,
        [randomUUID(), driverId, vehicleId, tripId],
      );
      const offerId = created.rows[0]?.id;

      await client.query(`UPDATE trip_offers SET status = 'declined' WHERE id = $1`, [offerId]);

      await expect(
        client.query(`UPDATE trip_offers SET status = 'accepted' WHERE id = $1`, [offerId]),
      ).rejects.toMatchObject({
        message: expect.stringContaining('SAWAARI_OFFER_ALREADY_ANSWERED'),
      });
    });
  });

  it('refuses to accept an offer that has lapsed', async () => {
    const { tripId, driverId, vehicleId } = await waitingTrip();

    await inRollback(async (client) => {
      /*
       * trip_offers_expiry_chk refuses an offer that is born expired, so the
       * lapse has to happen the way it does in life: a real offer, a real
       * second passing, and a driver who tapped too late. One second of wall
       * clock is the price of testing the rule rather than a near miss.
       */
      const created = await client.query<{ id: string }>(
        `INSERT INTO trip_offers (id, trip_id, ride_request_id, driver_id, vehicle_id, wave, distance_metres, expires_at)
         SELECT $1, t.id, t.ride_request_id, $2, $3, 1, 850, now() + interval '1 second'
           FROM trips t WHERE t.id = $4 RETURNING id`,
        [randomUUID(), driverId, vehicleId, tripId],
      );
      await new Promise((resolve) => setTimeout(resolve, 1100));

      await expect(
        client.query(`UPDATE trip_offers SET status = 'accepted' WHERE id = $1`, [
          created.rows[0]?.id,
        ]),
      ).rejects.toMatchObject({
        message: expect.stringContaining('SAWAARI_OFFER_EXPIRED'),
      });
    });
  });

  it('closes the open offers when a trip stops waiting', async () => {
    const { tripId, driverId, vehicleId } = await waitingTrip();

    await inRollback(async (client) => {
      const created = await client.query<{ id: string }>(
        `INSERT INTO trip_offers (id, trip_id, ride_request_id, driver_id, vehicle_id, wave, distance_metres, expires_at)
         SELECT $1, t.id, t.ride_request_id, $2, $3, 1, 850, now() + interval '25 seconds'
           FROM trips t WHERE t.id = $4 RETURNING id`,
        [randomUUID(), driverId, vehicleId, tripId],
      );

      await client.query(
        `UPDATE trips SET status = 'cancelled', cancelled_by_type = 'rider',
                          cancelled_by_id = rider_id, cancellation_reason = 'Changed my mind',
                          cancelled_at = now()
          WHERE id = $1`,
        [tripId],
      );

      const { rows } = await client.query<{ status: string }>(
        `SELECT status FROM trip_offers WHERE id = $1`,
        [created.rows[0]?.id],
      );
      expect(rows[0]?.status).toBe('superseded');
    });
  });

  it('writes an audit row for every offer', async () => {
    const { tripId, driverId, vehicleId } = await waitingTrip();

    await inRollback(async (client) => {
      await client.query(`SET LOCAL app.actor_type = 'driver'`);
      await client.query(`SELECT set_config('app.actor_id', $1, true)`, [driverId]);

      const created = await client.query<{ id: string }>(
        `INSERT INTO trip_offers (id, trip_id, ride_request_id, driver_id, vehicle_id, wave, distance_metres, expires_at)
         SELECT $1, t.id, t.ride_request_id, $2, $3, 1, 850, now() + interval '25 seconds'
           FROM trips t WHERE t.id = $4 RETURNING id`,
        [randomUUID(), driverId, vehicleId, tripId],
      );

      const { rows } = await client.query<{ action: string; actor_type: string }>(
        `SELECT action, actor_type FROM audit_logs
          WHERE entity_table = 'trip_offers' AND entity_id = $1`,
        [created.rows[0]?.id],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]?.action).toBe('insert');
      expect(rows[0]?.actor_type).toBe('driver');
    });
  });

  it('leaves the database as it found it', async () => {
    // Every case above runs in a transaction that rolls back, so the count
    // must be exactly what it was — whatever a demo or an earlier run left
    // behind is not this suite's business.
    const { rows } = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM trip_offers`,
    );
    expect(Number(rows[0]?.count)).toBe(offersBefore);
  });
});
