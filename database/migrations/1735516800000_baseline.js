/* eslint-disable */
/**
 * The baseline — everything that existed before migrations did.
 *
 * It runs `database/baseline/schema.baseline.sql`, a frozen copy of
 * `schema.sql` as it stood when PLT-01 landed. Frozen on purpose: if this
 * migration read the live `schema.sql`, a database built today would get
 * today's schema as its starting point and then try to apply migrations that
 * have already been included in it, while a database built last month would
 * not. The beginning has to mean the same thing forever.
 *
 * On a database that already has the schema loaded — any developer who set
 * theirs up with `psql -f schema.sql` before migrations existed — the guard
 * below makes this a no-op. The migration is recorded as applied without
 * re-running the DDL, so an existing database adopts the history instead of
 * needing a rebuild.
 *
 * To change the schema from here: edit `database/schema.sql` AND add a
 * migration that makes the same change. `backend/test/migration-parity.spec.ts`
 * builds a database both ways and compares them, so doing only one half fails
 * the build.
 */
const fs = require('node:fs');
const path = require('node:path');

exports.shorthands = undefined;

/** The baseline has already been applied if the trips table is there. */
const ALREADY_APPLIED = `SELECT to_regclass('public.trips') IS NOT NULL AS present`;

exports.up = async (pgm) => {
  const { rows } = await pgm.db.query(ALREADY_APPLIED);
  if (rows[0] && rows[0].present) {
    console.log('  baseline: schema already present — recorded as applied, DDL not re-run');
    return;
  }

  const sql = fs.readFileSync(
    path.join(__dirname, '..', 'baseline', 'schema.baseline.sql'),
    'utf8',
  );

  // The baseline is written as five BEGIN/COMMIT sections. node-pg-migrate
  // already runs each migration in one transaction, and a nested COMMIT ends
  // it early — the rest of the schema would then be created outside any
  // transaction, so a failure halfway would leave a half-built database with
  // no migration recorded. Every one of them has to go, hence the /g.
  pgm.sql(sql.replace(/^[ \t]*(?:BEGIN|COMMIT);[ \t]*$/gm, ''));
};

exports.down = async () => {
  // Deliberately irreversible. Rolling this back means dropping every table in
  // the database, which is not something a migration tool should do by
  // accident at 2am. Drop and recreate the database instead.
  throw new Error(
    'The baseline migration cannot be rolled back — it would drop the entire schema. ' +
      'Drop and recreate the database instead.',
  );
};
