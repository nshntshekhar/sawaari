import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';

/**
 * The driver lifecycle as the database enforces it.
 *
 * admin-driver-records.e2e.spec.ts proves the API refuses the wrong things.
 * This proves the database refuses them too — that the rules hold against
 * psql, a second process, or a future bug in the service. Two of them have a
 * rider on the other side: an active vehicle that belongs to somebody else
 * puts the wrong number plate on a rider's phone, and suspending a driver
 * mid-ride cuts off the person currently carrying one.
 */
const connectionString = process.env.PARITY_DATABASE_URL ?? process.env.DATABASE_URL;
const describeIfDatabase = connectionString ? describe : describe.skip;

describeIfDatabase('Driver lifecycle rules in Postgres', () => {
  let pool: Pool;
  let operatorA: string;
  let operatorB: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString });
    const { rows } = await pool.query<{ id: string }>(
      `SELECT id FROM admin_users WHERE is_active ORDER BY created_at LIMIT 2`,
    );
    operatorA = rows[0]?.id as string;
    operatorB = rows[1]?.id as string;
    expect(operatorA).toBeDefined();
    expect(operatorB).toBeDefined();
  });

  afterAll(async () => {
    await pool.end();
  });

  /** Every case in a transaction that rolls back, so the seed is untouched. */
  async function inRollback<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL app.actor_type = 'admin'`);
      await client.query(`SET LOCAL app.actor_id = '${operatorA}'`);
      return await work(client);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  async function refusal(client: PoolClient, sql: string, params: unknown[]): Promise<string> {
    await client.query('SAVEPOINT attempt');
    try {
      await client.query(sql, params);
      await client.query('RELEASE SAVEPOINT attempt');
      throw new Error('the database accepted a statement it should have refused');
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT attempt');
      const message = (error as Error).message;
      expect(message).not.toContain('should have refused');
      return message;
    }
  }

  /** A driver of our own, with one active vehicle, so the seed stays clean. */
  async function freshDriver(
    client: PoolClient,
    status: 'documents_submitted' | 'verified' = 'verified',
  ): Promise<{ driverId: string; vehicleId: string }> {
    const suffix = String(Math.floor(Math.random() * 9000) + 1000);
    const user = await client.query<{ id: string }>(
      `INSERT INTO users (full_name, phone, city) VALUES ('Test Driver', $1, 'Patna') RETURNING id`,
      [`+9199${suffix}${suffix}0`.slice(0, 13)],
    );
    const driver = await client.query<{ id: string }>(
      `INSERT INTO drivers (user_id, license_number, license_expiry, city, verification_status,
                            verified_at, verified_by_admin_id)
       VALUES ($1, $2, CURRENT_DATE + 900, 'Patna', $3::driver_verification_status,
               CASE WHEN $3::text = 'verified' THEN now() END,
               CASE WHEN $3::text = 'verified' THEN $4::uuid END)
       RETURNING id`,
      [user.rows[0]?.id, `BRTEST${suffix}${randomUUID().slice(0, 6)}`, status, operatorA],
    );
    const driverId = driver.rows[0]?.id as string;

    const vehicle = await client.query<{ id: string }>(
      `INSERT INTO vehicles (driver_id, vehicle_type_id, registration_number, status)
       SELECT $1, id, $2, 'active' FROM vehicle_types WHERE code = 'auto'
       RETURNING id`,
      [driverId, `BR99ZZ${suffix}`],
    );
    const vehicleId = vehicle.rows[0]?.id as string;

    await client.query(`UPDATE drivers SET active_vehicle_id = $2 WHERE id = $1`, [
      driverId,
      vehicleId,
    ]);
    return { driverId, vehicleId };
  }

  describe('the active vehicle', () => {
    it('cannot be a vehicle belonging to another driver', async () => {
      await inRollback(async (client) => {
        const mine = await freshDriver(client);
        const theirs = await freshDriver(client);

        const message = await refusal(
          client,
          `UPDATE drivers SET active_vehicle_id = $2 WHERE id = $1`,
          [mine.driverId, theirs.vehicleId],
        );
        // Otherwise fn_nearby_drivers dispatches the wrong vehicle and the
        // rider is shown a number plate that will never arrive.
        expect(message).toContain('SAWAARI_VEHICLE_NOT_OWNED');
      });
    });

    it('cannot be a vehicle that is not active', async () => {
      await inRollback(async (client) => {
        const { driverId, vehicleId } = await freshDriver(client);
        await client.query(`UPDATE drivers SET active_vehicle_id = NULL WHERE id = $1`, [driverId]);
        await client.query(`UPDATE vehicles SET status = 'inactive' WHERE id = $1`, [vehicleId]);

        const message = await refusal(
          client,
          `UPDATE drivers SET active_vehicle_id = $2 WHERE id = $1`,
          [driverId, vehicleId],
        );
        expect(message).toContain('SAWAARI_VEHICLE_NOT_ACTIVE');
      });
    });

    it('cannot be retired out from under the driver', async () => {
      await inRollback(async (client) => {
        const { vehicleId } = await freshDriver(client);
        const message = await refusal(
          client,
          `UPDATE vehicles SET status = 'inactive' WHERE id = $1`,
          [vehicleId],
        );
        expect(message).toContain('SAWAARI_VEHICLE_IN_USE');
      });
    });
  });

  describe('going online', () => {
    it('is refused for a driver who is not verified', async () => {
      await inRollback(async (client) => {
        const { driverId } = await freshDriver(client, 'documents_submitted');
        const message = await refusal(
          client,
          `UPDATE drivers SET availability = 'online' WHERE id = $1`,
          [driverId],
        );
        expect(message).toContain('SAWAARI_DRIVER_NOT_VERIFIED');
      });
    });

    it('is refused for a verified driver with nothing to drive', async () => {
      await inRollback(async (client) => {
        const { driverId } = await freshDriver(client);
        await client.query(`UPDATE drivers SET active_vehicle_id = NULL WHERE id = $1`, [driverId]);

        const message = await refusal(
          client,
          `UPDATE drivers SET availability = 'online' WHERE id = $1`,
          [driverId],
        );
        expect(message).toContain('SAWAARI_DRIVER_NO_VEHICLE');
      });
    });
  });

  describe('suspension', () => {
    it('needs a reason and an operator', async () => {
      await inRollback(async (client) => {
        const { driverId } = await freshDriver(client);

        const noReason = await refusal(
          client,
          `UPDATE drivers SET verification_status = 'suspended', suspended_by_admin_id = $2
            WHERE id = $1`,
          [driverId, operatorA],
        );
        expect(noReason).toContain('SAWAARI_DRIVER_NO_REASON');

        const shortReason = await refusal(
          client,
          `UPDATE drivers SET verification_status = 'suspended', suspension_reason = 'too short',
                  suspended_by_admin_id = $2 WHERE id = $1`,
          [driverId, operatorA],
        );
        expect(shortReason).toContain('SAWAARI_DRIVER_NO_REASON');

        const noOperator = await refusal(
          client,
          `UPDATE drivers SET verification_status = 'suspended',
                  suspension_reason = 'Repeated complaints about fare disputes.' WHERE id = $1`,
          [driverId],
        );
        expect(noOperator).toContain('SAWAARI_DRIVER_NO_OPERATOR');
      });
    });

    it('is refused while the driver has a rider in the vehicle', async () => {
      await inRollback(async (client) => {
        // Taken from the trips table, not from drivers.availability: the
        // column is a cache the trip trigger maintains, and this is the
        // question that actually matters.
        const { rows } = await client.query<{ driver_id: string }>(
          `SELECT driver_id FROM trips
            WHERE status IN ('accepted', 'arrived', 'in_progress') AND driver_id IS NOT NULL
            LIMIT 1`,
        );
        const driverId = rows[0]?.driver_id;
        expect(driverId).toBeDefined();

        const message = await refusal(
          client,
          `UPDATE drivers SET verification_status = 'suspended',
                  suspension_reason = 'A complaint arrived mid-ride.',
                  suspended_by_admin_id = $2 WHERE id = $1`,
          [driverId, operatorA],
        );
        expect(message).toContain('SAWAARI_DRIVER_ON_TRIP');
      });
    });

    it('forces them offline and stamps the time itself', async () => {
      await inRollback(async (client) => {
        const { driverId } = await freshDriver(client);
        await client.query(`UPDATE drivers SET availability = 'online' WHERE id = $1`, [driverId]);

        await client.query(
          `UPDATE drivers SET verification_status = 'suspended',
                  suspension_reason = 'Repeated complaints about fare disputes.',
                  suspended_by_admin_id = $2 WHERE id = $1`,
          [driverId, operatorA],
        );

        const { rows } = await client.query<{
          availability: string;
          suspended_at: Date | null;
        }>(
          `SELECT availability::text AS availability, suspended_at FROM drivers WHERE id = $1`,
          [driverId],
        );
        // Otherwise the console shows a suspended driver as available while
        // fn_nearby_drivers quietly skips them — which reads as a bug.
        expect(rows[0]?.availability).toBe('offline');
        expect(rows[0]?.suspended_at).toBeInstanceOf(Date);
      });
    });

    it('clears the reason the moment they stop being suspended', async () => {
      await inRollback(async (client) => {
        const { driverId } = await freshDriver(client);
        await client.query(
          `UPDATE drivers SET verification_status = 'suspended',
                  suspension_reason = 'Held while a complaint was looked into.',
                  suspended_by_admin_id = $2 WHERE id = $1`,
          [driverId, operatorA],
        );
        await client.query(
          `UPDATE drivers SET verification_status = 'verified' WHERE id = $1`,
          [driverId],
        );

        const { rows } = await client.query<{
          suspension_reason: string | null;
          suspended_at: Date | null;
          suspended_by_admin_id: string | null;
        }>(
          `SELECT suspension_reason, suspended_at, suspended_by_admin_id FROM drivers WHERE id = $1`,
          [driverId],
        );
        // Nobody carries a stale accusation on their record.
        expect(rows[0]?.suspension_reason).toBeNull();
        expect(rows[0]?.suspended_at).toBeNull();
        expect(rows[0]?.suspended_by_admin_id).toBeNull();
      });
    });

    it('is refused for somebody who was never on the road', async () => {
      await inRollback(async (client) => {
        const { driverId } = await freshDriver(client, 'documents_submitted');
        const message = await refusal(
          client,
          `UPDATE drivers SET verification_status = 'suspended',
                  suspension_reason = 'Suspending an applicant makes no sense.',
                  suspended_by_admin_id = $2 WHERE id = $1`,
          [driverId, operatorA],
        );
        expect(message).toContain('SAWAARI_DRIVER_INVALID_TRANSITION');
      });
    });
  });

  describe('verification transitions', () => {
    it('refuses a verified driver jumping straight to rejected', async () => {
      await inRollback(async (client) => {
        const { driverId } = await freshDriver(client);
        const message = await refusal(
          client,
          `UPDATE drivers SET verification_status = 'rejected' WHERE id = $1`,
          [driverId],
        );
        expect(message).toContain('SAWAARI_DRIVER_INVALID_TRANSITION');
      });
    });

    it('refuses a driver created already suspended', async () => {
      await inRollback(async (client) => {
        const message = await refusal(
          client,
          `INSERT INTO drivers (user_id, license_number, license_expiry, city, verification_status)
           SELECT id, 'BRBORNSUSPENDED', CURRENT_DATE + 400, 'Patna', 'suspended'
             FROM users LIMIT 1`,
          [],
        );
        expect(message).toContain('SAWAARI_DRIVER_INVALID_TRANSITION');
      });
    });

    it('allows the paths an application actually takes', async () => {
      await inRollback(async (client) => {
        const { driverId } = await freshDriver(client, 'documents_submitted');

        // Rejected, papers fixed, re-submitted, approved, suspended, back.
        await client.query(
          `UPDATE drivers SET verification_status = 'rejected',
                  rejection_reason = 'Insurance had lapsed.' WHERE id = $1`,
          [driverId],
        );
        await client.query(
          `UPDATE drivers SET verification_status = 'documents_submitted' WHERE id = $1`,
          [driverId],
        );
        await client.query(
          `UPDATE drivers SET verification_status = 'verified', verified_at = now(),
                  verified_by_admin_id = $2 WHERE id = $1`,
          [driverId, operatorB],
        );
        await client.query(
          `UPDATE drivers SET verification_status = 'suspended',
                  suspension_reason = 'Held while a complaint was looked into.',
                  suspended_by_admin_id = $2 WHERE id = $1`,
          [driverId, operatorA],
        );
        await client.query(
          `UPDATE drivers SET verification_status = 'verified' WHERE id = $1`,
          [driverId],
        );

        const { rows } = await client.query<{ status: string }>(
          `SELECT verification_status::text AS status FROM drivers WHERE id = $1`,
          [driverId],
        );
        expect(rows[0]?.status).toBe('verified');
      });
    });
  });

  it('audits every change with the operator against it', async () => {
    await inRollback(async (client) => {
      const { driverId } = await freshDriver(client);
      await client.query(
        `UPDATE drivers SET verification_status = 'suspended',
                suspension_reason = 'Repeated complaints about fare disputes.',
                suspended_by_admin_id = $2 WHERE id = $1`,
        [driverId, operatorA],
      );

      const { rows } = await client.query<{
        action: string;
        actor_type: string;
        actor_id: string | null;
        changed_columns: string[] | null;
      }>(
        `SELECT action, actor_type, actor_id, changed_columns FROM audit_logs
          WHERE entity_table = 'drivers' AND entity_id = $1
          ORDER BY created_at, id`,
        [driverId],
      );

      expect(rows.map((row) => row.action)).toEqual(['insert', 'update', 'update']);
      for (const row of rows) {
        expect(row.actor_type).toBe('admin');
        expect(row.actor_id).toBe(operatorA);
      }
      expect(rows[2]?.changed_columns).toEqual(
        expect.arrayContaining(['verification_status', 'suspension_reason', 'suspended_at']),
      );
    });
  });
});
