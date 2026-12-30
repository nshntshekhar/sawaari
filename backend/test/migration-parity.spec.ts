import { Client } from 'pg';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { useTestEnv } from './test-env';

useTestEnv({ USE_MOCK_DATA: 'false' });

/**
 * schema.sql and the migrations must produce the same database.
 *
 * `database/schema.sql` stays hand-written, commented, and the thing everyone
 * reads. `database/migrations/` is how a change reaches a database that
 * already holds trips. Both have to be edited for a schema change, and the
 * only way that stays true is if forgetting one half fails the build — which
 * is what this does.
 *
 * It builds a second, throwaway database on the same server as
 * PARITY_DATABASE_URL, runs the migrations into it, and compares the
 * catalogs: tables, columns and their types and defaults, enum values,
 * indexes, constraints, triggers and functions.
 */
const DATABASE_URL = process.env.PARITY_DATABASE_URL ?? '';
const describeIfDb = DATABASE_URL ? describe : describe.skip;

const SCRATCH_DB = 'sawaari_migration_parity';
const REPO_ROOT = path.join(__dirname, '..', '..');
const MIGRATIONS_DIR = path.join(REPO_ROOT, 'database', 'migrations');

/** node-pg-migrate's own bookkeeping, which schema.sql knows nothing about. */
const IGNORED_TABLES = ["'pgmigrations'", "'spatial_ref_sys'"].join(', ');

/** Everything PostGIS, pgcrypto and citext bring with them. */
const EXTENSION_OWNED = `
  NOT EXISTS (
    SELECT 1 FROM pg_depend d
     WHERE d.objid = p.oid AND d.deptype = 'e'
  )`;

const QUERIES: Record<string, string> = {
  tables: `
    SELECT table_name
      FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       AND table_name NOT IN (${IGNORED_TABLES})
     ORDER BY table_name`,

  columns: `
    SELECT table_name || '.' || column_name || ' ' || data_type
             || ' null=' || is_nullable
             || ' default=' || coalesce(column_default, '-')
             || ' len=' || coalesce(character_maximum_length::text, '-')
             || ' prec=' || coalesce(numeric_precision::text, '-')
             || ',' || coalesce(numeric_scale::text, '-') AS sig
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name NOT IN (${IGNORED_TABLES})
     ORDER BY sig`,

  enums: `
    SELECT t.typname || ': ' || string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) AS sig
      FROM pg_type t
      JOIN pg_enum e ON e.enumtypid = t.oid
      JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public'
     GROUP BY t.typname
     ORDER BY sig`,

  indexes: `
    SELECT indexdef
      FROM pg_indexes
     WHERE schemaname = 'public'
       AND tablename NOT IN (${IGNORED_TABLES})
     ORDER BY indexdef`,

  constraints: `
    SELECT c.conrelid::regclass::text || ' ' || c.conname || ' '
             || pg_get_constraintdef(c.oid) AS sig
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
     WHERE n.nspname = 'public'
       AND c.conrelid::regclass::text NOT IN (${IGNORED_TABLES})
     ORDER BY sig`,

  triggers: `
    SELECT t.tgrelid::regclass::text || ' ' || t.tgname || ' '
             || pg_get_triggerdef(t.oid) AS sig
      FROM pg_trigger t
     WHERE NOT t.tgisinternal
     ORDER BY sig`,

  functions: `
    SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') -> '
             || pg_get_function_result(p.oid) AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND ${EXTENSION_OWNED}
     ORDER BY sig`,

  views: `
    SELECT table_name || ': ' || view_definition AS sig
      FROM information_schema.views
     WHERE table_schema = 'public'
     ORDER BY sig`,
};

/**
 * The same URL, pointed at a different database on the same server.
 *
 * Done by hand rather than with `new URL`, which rejects the host-less form a
 * unix-socket connection string takes —
 * `postgres://postgres@/sawaari?host=/var/run/postgresql`. That is how a local
 * Postgres is often reached, so the test has to cope with it.
 */
export function withDatabase(url: string, database: string): string {
  const [base, query] = url.split('?', 2);
  const withoutPath = (base as string).replace(/\/[^/]*$/, '');
  return `${withoutPath}/${database}${query ? `?${query}` : ''}`;
}

async function readCatalog(url: string): Promise<Record<string, string[]>> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const out: Record<string, string[]> = {};
    for (const [name, sql] of Object.entries(QUERIES)) {
      const { rows } = await client.query<{ [key: string]: string }>(sql);
      out[name] = rows.map((row) => String(Object.values(row)[0]));
    }
    return out;
  } finally {
    await client.end();
  }
}

describeIfDb('schema.sql and the migrations agree', () => {
  let fromSchema: Record<string, string[]>;
  let fromMigrations: Record<string, string[]>;

  beforeAll(async () => {
    const admin = new Client({ connectionString: withDatabase(DATABASE_URL, 'postgres') });
    await admin.connect();
    try {
      await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
      await admin.query(`CREATE DATABASE ${SCRATCH_DB}`);
    } finally {
      await admin.end();
    }

    const scratchUrl = withDatabase(DATABASE_URL, SCRATCH_DB);

    // The CLI rather than the programmatic API, for two reasons: it is the
    // command a developer and CI actually run, so this tests the real path;
    // and node-pg-migrate only ships an export map, which this package's
    // moduleResolution ('node') cannot read.
    execFileSync(
      process.platform === 'win32' ? 'node-pg-migrate.cmd' : 'node-pg-migrate',
      ['up', '--migrations-dir', MIGRATIONS_DIR],
      {
        cwd: REPO_ROOT,
        env: { ...process.env, DATABASE_URL: scratchUrl },
        stdio: 'pipe',
        shell: process.platform === 'win32',
      },
    );

    [fromSchema, fromMigrations] = await Promise.all([
      readCatalog(DATABASE_URL),
      readCatalog(scratchUrl),
    ]);
  }, 120_000);

  afterAll(async () => {
    const admin = new Client({ connectionString: withDatabase(DATABASE_URL, 'postgres') });
    await admin.connect();
    try {
      await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH_DB}`);
    } finally {
      await admin.end();
    }
  }, 30_000);

  for (const aspect of Object.keys(QUERIES)) {
    it(`agree on ${aspect}`, () => {
      expect(fromMigrations[aspect]).toEqual(fromSchema[aspect]);
    });
  }

  it('actually built something, so an empty comparison cannot pass', () => {
    expect(fromSchema.tables?.length).toBeGreaterThan(20);
    expect(fromSchema.triggers?.length).toBeGreaterThan(30);
  });
});
