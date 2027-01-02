import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';

/**
 * The SOS rules as the database enforces them.
 *
 * admin-sos.e2e.spec.ts proves the API refuses the wrong things. This proves
 * the database would refuse them too — that an alarm cannot be closed without
 * an account of what happened, cannot be taken off a colleague who already
 * answered it, and cannot be quietly born closed — even if something went
 * round the API with psql. For a panic button that is worth owning twice.
 */
const connectionString = process.env.PARITY_DATABASE_URL ?? process.env.DATABASE_URL;
const describeIfDatabase = connectionString ? describe : describe.skip;

describeIfDatabase('SOS rules in Postgres', () => {
  let pool: Pool;
  /* Two real operators, looked up rather than hard-coded: the point of the
     attribution rule is that these are two different people. */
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
    expect(operatorA).not.toBe(operatorB);
  });

  afterAll(async () => {
    await pool.end();
  });

  /**
   * Every case runs in a transaction that is rolled back, so the suite can be
   * run against a seeded database over and over without leaving anything
   * behind — and so one failing case cannot poison the next.
   */
  async function inRollback<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // The audit trigger reads these, exactly as the repository sets them.
      await client.query(`SET LOCAL app.actor_type = 'admin'`);
      await client.query(`SET LOCAL app.actor_id = '${operatorA}'`);
      return await work(client);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  /** A fresh alarm of our own, so the seeded ones are never disturbed. */
  async function raise(client: PoolClient): Promise<string> {
    const id = randomUUID();
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO sos_alerts (id, raised_by_type, raised_by_id, trip_id, status, note)
       SELECT $1, 'rider', t.rider_id, t.id, 'raised', 'Test alarm.'
         FROM trips t WHERE t.trip_code = $2
       RETURNING id`,
      [id, 'SWR-PAT001'],
    );
    expect(rows[0]?.id).toBe(id);
    return id;
  }

  async function statusOf(client: PoolClient, id: string): Promise<string> {
    const { rows } = await client.query<{ status: string }>(
      `SELECT status FROM sos_alerts WHERE id = $1`,
      [id],
    );
    return rows[0]?.status as string;
  }

  /** Run a statement and return the error message, failing if it succeeds. */
  async function refusal(client: PoolClient, sql: string, params: unknown[]): Promise<string> {
    // Each attempt gets a savepoint: a failed statement aborts the
    // transaction, and the next case still needs to run inside it.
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

  it('will not let an alarm be born already closed', async () => {
    await inRollback(async (client) => {
      const message = await refusal(
        client,
        `INSERT INTO sos_alerts (raised_by_type, raised_by_id, status, note)
         SELECT 'rider', id, 'resolved', 'Filed after the fact.' FROM users LIMIT 1`,
        [],
      );
      expect(message).toContain('SAWAARI_SOS_INVALID_TRANSITION');
    });
  });

  it('will not let one be closed before anybody picked it up', async () => {
    await inRollback(async (client) => {
      const id = await raise(client);
      const message = await refusal(
        client,
        `UPDATE sos_alerts SET status = 'resolved', resolution_note = 'Called, all fine.'
          WHERE id = $1`,
        [id],
      );
      expect(message).toContain('SAWAARI_SOS_INVALID_TRANSITION');
      expect(await statusOf(client, id)).toBe('raised');
    });
  });

  it('will not let one be picked up with nobody named', async () => {
    await inRollback(async (client) => {
      const id = await raise(client);
      const message = await refusal(
        client,
        `UPDATE sos_alerts SET status = 'acknowledged' WHERE id = $1`,
        [id],
      );
      expect(message).toContain('SAWAARI_SOS_NO_OPERATOR');
    });
  });

  it('will not let one be closed without an account of what happened', async () => {
    await inRollback(async (client) => {
      const id = await raise(client);
      await client.query(
        `UPDATE sos_alerts SET status = 'acknowledged', acknowledged_by_admin_id = $2 WHERE id = $1`,
        [id, operatorA],
      );

      for (const note of [null, '', 'ok']) {
        const message = await refusal(
          client,
          `UPDATE sos_alerts SET status = 'resolved', resolution_note = $2 WHERE id = $1`,
          [id, note],
        );
        expect(message).toContain('SAWAARI_SOS_NO_REASON');
      }
      expect(await statusOf(client, id)).toBe('acknowledged');
    });
  });

  it('will not let a second operator take it off the first', async () => {
    await inRollback(async (client) => {
      const id = await raise(client);
      await client.query(
        `UPDATE sos_alerts SET status = 'acknowledged', acknowledged_by_admin_id = $2 WHERE id = $1`,
        [id, operatorA],
      );

      const message = await refusal(
        client,
        `UPDATE sos_alerts SET acknowledged_by_admin_id = $2 WHERE id = $1`,
        [id, operatorB],
      );
      expect(message).toContain('SAWAARI_SOS_INVALID_TRANSITION');

      const { rows } = await client.query<{ who: string }>(
        `SELECT acknowledged_by_admin_id AS who FROM sos_alerts WHERE id = $1`,
        [id],
      );
      expect(rows[0]?.who).toBe(operatorA);
    });
  });

  it('will not let a closed alarm be reopened', async () => {
    await inRollback(async (client) => {
      const id = await raise(client);
      await client.query(
        `UPDATE sos_alerts SET status = 'acknowledged', acknowledged_by_admin_id = $2 WHERE id = $1`,
        [id, operatorA],
      );
      await client.query(
        `UPDATE sos_alerts SET status = 'false_alarm', resolution_note = 'Pocket press, rider confirmed.'
          WHERE id = $1`,
        [id],
      );

      for (const next of ['raised', 'acknowledged', 'resolved']) {
        const message = await refusal(
          client,
          `UPDATE sos_alerts SET status = $2, resolution_note = 'Changing my mind about this.'
            WHERE id = $1`,
          [id, next],
        );
        expect(message).toContain('SAWAARI_SOS_INVALID_TRANSITION');
      }
    });
  });

  it('stamps the times itself, so they cannot be forgotten', async () => {
    await inRollback(async (client) => {
      const id = await raise(client);
      await client.query(
        `UPDATE sos_alerts SET status = 'acknowledged', acknowledged_by_admin_id = $2 WHERE id = $1`,
        [id, operatorA],
      );
      await client.query(
        `UPDATE sos_alerts SET status = 'resolved', resolution_note = 'Spoke to both, no further action.'
          WHERE id = $1`,
        [id],
      );

      const { rows } = await client.query<{
        acknowledged_at: Date | null;
        resolved_at: Date | null;
      }>(`SELECT acknowledged_at, resolved_at FROM sos_alerts WHERE id = $1`, [id]);

      expect(rows[0]?.acknowledged_at).toBeInstanceOf(Date);
      expect(rows[0]?.resolved_at).toBeInstanceOf(Date);
      // Nobody passed either one; the trigger put them there.
      expect((rows[0]?.resolved_at as Date) >= (rows[0]?.acknowledged_at as Date)).toBe(true);
    });
  });

  it('writes every change to the audit log with the operator against it', async () => {
    await inRollback(async (client) => {
      const id = await raise(client);
      await client.query(
        `UPDATE sos_alerts SET status = 'acknowledged', acknowledged_by_admin_id = $2 WHERE id = $1`,
        [id, operatorA],
      );
      await client.query(
        `UPDATE sos_alerts SET status = 'resolved', resolution_note = 'Rider safe, ride completed.'
          WHERE id = $1`,
        [id],
      );

      const { rows } = await client.query<{
        action: string;
        actor_type: string;
        actor_id: string | null;
        changed_columns: string[] | null;
      }>(
        `SELECT action, actor_type, actor_id, changed_columns FROM audit_logs
          WHERE entity_table = 'sos_alerts' AND entity_id = $1
          ORDER BY created_at, id`,
        [id],
      );

      expect(rows.map((r) => r.action)).toEqual(['insert', 'update', 'update']);
      // An alarm that was answered by "somebody" is not much of a record.
      for (const row of rows) {
        expect(row.actor_type).toBe('admin');
        expect(row.actor_id).toBe(operatorA);
      }
      // And the log says what actually moved, not just that something did.
      expect(rows[2]?.changed_columns).toEqual(
        expect.arrayContaining(['status', 'resolution_note', 'resolved_at']),
      );
    });
  });
});
