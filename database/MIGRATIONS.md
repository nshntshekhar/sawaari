# Migrations

`schema.sql` is a one-shot load: it creates everything from nothing and cannot
be applied to a database that already has data in it. That is fine for a
developer's laptop and useless for a live service, where a column has to be
added to a table holding real trips. These migrations are how a schema change
reaches a running database.

## Running them

```bash
npm run db:migrate                     # apply everything outstanding
npm run db:migrate:down                # roll back the most recent migration
npm run db:migrate:create add_something  # scaffold a new one
```

All three read `DATABASE_URL` from `backend/.env`, so they point at whatever
that file points at. Against a different database:

```bash
DATABASE_URL=postgres://…/sawaari_staging npm run db:migrate
```

## Rules

**`database/baseline/schema.baseline.sql` is frozen too** — it is what the
baseline migration runs, and it has to keep meaning "the beginning" for every
database, however old.

**`database/schema.sql` stays the readable, current definition.** It is still
hand-written, still commented, and still what the README, the seed files and the
fixture generator point at. So a schema change is two edits:

1. change `database/schema.sql`, as you always would;
2. add a migration here that makes the same change to a live database.

`backend/test/migration-parity.spec.ts` builds a database each way and compares
the catalogs — tables, columns, types, indexes, constraints, triggers and
functions. Doing only one half fails the build, which is the whole point:
nothing has to be remembered.

**Write a real `down`.** A migration you cannot reverse is a migration you
cannot deploy on a Friday. The baseline is the single exception, and it says so
loudly rather than silently dropping the schema.

**Reference data is not a migration.** `database/reference_data.sql` is the
production half of the seed — vehicle types, fare rules, commission settings.
It is loaded once when a database is created, and changed afterwards by
inserting a new effective-dated row, not by editing one. A migration that adds
a *column* to `fare_rules` belongs here; a migration that changes Patna's
per-kilometre rate does not.

**Business rules belong in triggers, not in the API alone** — the same
convention `schema.sql` already follows. A migration that adds a table usually
adds its triggers in the same file.

## The migrations so far

| File | What it does |
|---|---|
| `1735516800000_baseline.js` | Runs `database/baseline/schema.baseline.sql` — the whole schema as it stood when migrations were introduced. On a database that already has a `trips` table it records itself as applied without re-running any DDL, so an existing deployment adopts migrations without being rebuilt. Its `down` throws on purpose. |
| `1735603200000_trip_offers.js` | Adds the `offer_status` enum and the `trip_offers` table with its indexes and triggers — the dispatch rules the database enforces on its own. Reversible. |
| `1735689600000_sos_alert_rules.js` | Adds no columns: it adds `fn_sos_alerts_validate` and its trigger, plus the `updated_at` and audit triggers `sos_alerts` was missing. The rules — an alarm is born `raised`, cannot be closed before somebody picks it up, cannot be closed without an account of what happened, and cannot be taken off the operator who answered it — now hold against psql as well as against the API. Reversible. |
| `1735776000000_driver_lifecycle.js` | Adds `suspension_reason`, `suspended_at` and `suspended_by_admin_id` to `drivers`, plus `fn_drivers_validate` and `fn_vehicles_validate`. Four holes OPS-06 put in reach: a driver's active vehicle could be somebody else's (so the rider is shown a plate that will never arrive), a driver could be suspended with a rider in the car, a non-verified driver could sit at `online`, and there was nowhere to record why anyone was suspended. Reversible. |

## Adopting an existing database

The baseline detects a schema that is already there and records itself as
applied without re-running the DDL. So a database set up with
`psql -f schema.sql` before migrations existed joins the history on the first
`npm run db:migrate`, with nothing to rebuild.
