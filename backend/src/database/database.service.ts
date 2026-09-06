import {
  Injectable,
  Logger,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { Pool, PoolClient, QueryResultRow } from 'pg';
import { ActorType } from '@sawaari/shared';
import { AppConfig } from '../config/configuration';
import { mapPostgresError } from '../common/errors/pg-error.mapper';

export interface QueryContext {
  /** Stamped onto trip_status_history and audit_logs by the schema's triggers. */
  actorType?: ActorType;
  actorId?: string | null;
}

/**
 * The only thing in the codebase that talks to Postgres.
 *
 * No pool is opened while USE_MOCK_DATA is true, so a developer running on
 * fixtures needs no database at all — the Postgres repositories are still
 * constructed, they just never get asked anything.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private pool: Pool | null = null;

  constructor(private readonly config: AppConfig) {}

  onModuleInit(): void {
    if (this.config.useMockData) {
      this.logger.log('USE_MOCK_DATA=true — no database pool opened; repositories resolve to fixtures');
      return;
    }
    this.pool = new Pool({
      connectionString: this.config.databaseUrl,
      max: this.config.databasePoolMax,
      ssl: this.config.databaseSsl ? { rejectUnauthorized: false } : undefined,
      application_name: 'sawaari-api',
    });
    this.pool.on('error', (error) => this.logger.error({ err: error }, 'Idle client error'));
    this.logger.log(`Postgres pool opened (max ${this.config.databasePoolMax})`);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.dispose();
  }

  async dispose(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
      this.logger.log('Postgres pool closed');
    }
  }

  private requirePool(): Pool {
    if (!this.pool) {
      throw new Error(
        'DatabaseService was used while USE_MOCK_DATA is true. A Postgres repository was injected ' +
          'directly instead of through its interface token — see common/providers/repository.provider.ts.',
      );
    }
    return this.pool;
  }

  async query<TRow extends QueryResultRow>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<TRow[]> {
    try {
      const result = await this.requirePool().query<TRow>(text, params as unknown[]);
      return result.rows;
    } catch (error) {
      throw mapPostgresError(error);
    }
  }

  async queryOne<TRow extends QueryResultRow>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<TRow | null> {
    const rows = await this.query<TRow>(text, params);
    return rows[0] ?? null;
  }

  /**
   * Runs `work` inside a transaction, stamping the acting user onto the
   * session so the schema's history and audit triggers record who did it.
   */
  async transaction<T>(
    work: (client: PoolClient) => Promise<T>,
    context: QueryContext = {},
  ): Promise<T> {
    const client = await this.requirePool().connect();
    try {
      await client.query('BEGIN');
      if (context.actorType) {
        await client.query('SELECT set_config($1, $2, true)', ['app.actor_type', context.actorType]);
      }
      if (context.actorId) {
        await client.query('SELECT set_config($1, $2, true)', ['app.actor_id', context.actorId]);
      }
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw mapPostgresError(error);
    } finally {
      client.release();
    }
  }

  async healthCheck(): Promise<{ ok: boolean; detail: string }> {
    if (this.config.useMockData) return { ok: true, detail: 'mock data source' };
    try {
      await this.query('SELECT 1');
      return { ok: true, detail: 'postgres reachable' };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : 'unknown error' };
    }
  }
}
