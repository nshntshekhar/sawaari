# Sawaari

Ride-hailing for Bihar — Patna, Gaya, Muzaffarpur and the towns in between.

```
sawaari/
  database/         PostgreSQL 14+ / PostGIS — 21 tables, 19 functions, 34 triggers
                    plus migrations/ — how a schema change reaches a live database
  mockup/           The nine-screen HTML/CSS/jQuery spec the app is built against
  shared/           TypeScript types + the fare formula, used by both sides
  backend/          NestJS API — 50 endpoints, Swagger at /api/v1/docs
  mobile/           React Native (Expo) rider and driver app
  admin/            React + Vite operations console
```

## Quick start

```bash
npm install
npm run build --workspace @sawaari/shared   # both packages import from dist

# API on fixtures — no database needed
npm run start:backend                        # http://localhost:3000/api/v1/docs

# App on fixtures
npm run start:mobile

# Operations console on fixtures — http://localhost:5173
npm run start:admin
```

Each package reads a local env file that is not committed. Copy the examples
first — `cp` on macOS and Linux, `copy` in Windows `cmd`, `Copy-Item` in
PowerShell:

| Package | Copy | To |
|---|---|---|
| backend | `backend/.env.example` | `backend/.env` |
| mobile | `mobile/.env.example` | `mobile/.env` |
| admin | `admin/.env.example` | `admin/.env.local` |

```bash
# macOS / Linux
cp backend/.env.example backend/.env && cp mobile/.env.example mobile/.env && cp admin/.env.example admin/.env.local
```

```bat
:: Windows cmd
copy backend\.env.example backend\.env
copy mobile\.env.example mobile\.env
copy admin\.env.example admin\.env.local
```

`npm run verify` runs typecheck, lint and tests across all four packages.

Open `mockup/index.html` in any browser to see the visual spec — no server, no
network, no map key.

## The one switch

Every data access point on both sides sits behind an interface with two
implementations. Which one runs is decided once, from one environment variable,
and **nothing else in either codebase differs between the two modes**.

| | Backend | Mobile |
|---|---|---|
| Variable | `USE_MOCK_DATA` | `EXPO_PUBLIC_USE_MOCK_DATA` |
| `true` | `Mock*Repository` over JSON fixtures | `mockServices` over JSON fixtures |
| `false` | `Postgres*Repository` over real SQL | `apiServices` over HTTP |
| Decided in | `common/providers/repository.provider.ts` | `src/services/index.ts` |

Services and controllers inject a token (`ITripRepository`) and never import a
concrete class. Screens call hooks (`useActiveTrip`) and never import a service
module. Both Postgres repositories and the HTTP client are written and working —
flipping the flag is a configuration change, not a refactor.

```bash
# API against a real database
USE_MOCK_DATA=false DATABASE_URL=postgres://…/sawaari npm run start:backend

# App against that API
EXPO_PUBLIC_USE_MOCK_DATA=false EXPO_PUBLIC_API_BASE_URL=http://localhost:3000/api/v1 npm run start:mobile
```

`GET /api/v1/health` reports which data source is live.

## The demo ride

Every screen, every fixture and every test is built around one ride, so the
mockup, the seeded database and the app all agree:

| | |
|---|---|
| Rider | Rahul Kumar (+91 94310 12345) |
| Driver | Suresh Yadav, rating 5.0 |
| Vehicle | Auto — Bajaj RE Compact, **BR 01 PA 1234** |
| Route | Gandhi Maidan → Patna Junction, 3.0 km, 12 min |
| Fare | ₹40 base (first 1 km) + ₹32 distance (2.0 km × ₹16) + ₹18 time (12 min × ₹1.50) = **₹90** |
| Commission | 15% = ₹13.50 |
| Driver earning | **₹76.50** |
| Start OTP | **3457** |
| Trip code | `SWR-PAT001` |

In mock mode any seeded account signs in with the code **0000**; the sign-in
screen lists them.

## Database

Requires PostgreSQL 14+ with PostGIS 3.x.

```bash
createdb sawaari
psql -d sawaari -v ON_ERROR_STOP=1 -f database/schema.sql
psql -d sawaari -v ON_ERROR_STOP=1 -f database/reference_data.sql
psql -d sawaari -v ON_ERROR_STOP=1 -f database/demo_data.sql
```

### Reference data and demo data are two different things

The seed is split in two, because a production database needs one half and must
never receive the other.

| File | Holds | In production |
|---|---|---|
| `reference_data.sql` | `vehicle_types`, `fare_rules`, `commission_settings` | **Required.** Without it nobody can be quoted a fare. |
| `demo_data.sql` | People, drivers, vehicles, trips, wallets, promo codes, surge windows, support rows, and five console accounts sharing the password `Sawaari@123` | **Never.** |

The test for which half a row belongs in: it is reference data if a city
Sawaari has never operated in would still need it on day one, *and* it refers
to no person. That is why surge windows and promo codes are demo data despite
looking like configuration — each row records the admin who created it, and
both are things ops decides after launch through the console, not facts about
the world.

```bash
npm run db:reference    # safe on a live database
npm run db:demo         # scratch and development databases only
npm run db:seed         # both, for local work
npm run db:reset        # schema + both, from nothing
```

`demo_data.sql` refuses to load onto a database that already holds trips, or
one with an operator account the demo did not create — so it cannot be
double-loaded, and it cannot be dropped onto a real deployment by a mistyped
`DATABASE_URL`.

### The first operator

`reference_data.sql` deliberately creates no admin accounts: a real deployment
must not inherit a shared demo password. Make the first operator instead with

```bash
npm run db:admin -- -v name="Amit Ranjan" -v email=amit@yourdomain.in \
                    -v phone=+919431000001 -v role=super_admin
```

It asks for the password at a prompt rather than taking it on the command line,
requires at least twelve characters, refuses `Sawaari@123`, and hashes it with
pgcrypto's `crypt()` inside the database. Two caveats worth knowing: psql has no
hidden-input prompt, so the password shows on screen as you type, and it reaches
the server inside an ordinary statement, so check `log_statement` on a managed
database first.

`demo_data.sql` ends with an assertion block. A clean load prints:

```
NOTICE:  Seed verified: SWR-PAT001 = ₹90.00 total, ₹13.50 commission, ₹76.50 to the driver, OTP 3457.
```

If those numbers ever change, the load **fails** rather than quietly leaving the
app agreeing with figures the database no longer produces. `reference_data.sql`
carries the same idea without any people in it: it prices a 3 km, 12 minute
Patna auto ride through `fn_calculate_fare` and fails the load if it is not ₹90.

Before a demo, refresh the drivers' GPS fixes:

```bash
npm run db:refresh
```

`fn_nearby_drivers` ignores a driver whose last fix is over two minutes old,
which is correct — a phone that stopped reporting is not a car you can send to
anyone. But a seeded database is a snapshot, so two minutes after `db:seed`
every driver in it is stale, the map empties and dispatch correctly finds
nobody. That reads as a broken app rather than a working one.
`database/refresh_locations.sql` moves the online drivers' fixes up to now,
keeping their order, and touches nothing else. The Postgres test suites run it
themselves, so they no longer depend on how recently you seeded.

### Changing the schema

`schema.sql` builds a database from nothing. It cannot be applied to one that
already holds trips, which is every database that matters after launch. So a
schema change is two edits:

```bash
npm run db:migrate:create add_something   # scaffold a migration
npm run db:migrate                        # apply it (reads backend/.env)
npm run db:migrate:down                   # and back out again
```

1. change `database/schema.sql`, which stays the hand-written, commented,
   current definition everything else points at;
2. add a migration in `database/migrations/` making the same change.

`backend/test/migration-parity.spec.ts` builds a database each way and
compares the catalogs — tables, columns, types, indexes, constraints, triggers,
functions and views. Doing only one half fails the build, so nothing has to be
remembered. `database/MIGRATIONS.md` has the detail.

A database set up before migrations existed adopts the history on its first
`npm run db:migrate`: the baseline notices the schema is already there and
records itself as applied without re-running any DDL.

### What the database owns

These rules are enforced in SQL, not only in the API. Both the API and the app's
mock services mirror them so they can fail fast with better messages — none of
them may contradict the database.

| Rule | Where |
|---|---|
| Fare calculation (base, distance, time, waiting, night, surge, promo, minimum) | `fn_calculate_fare` |
| Commission and driver earning, by city/vehicle-type scope | `fn_trip_commission` |
| A trip is priced by the database when it reaches `completed` | `trg_trips_30_price` |
| A driver may hold at most one live trip; likewise a rider | `uq_trips_one_live_per_driver` / `_rider` + `trg_trips_20_prevent_double_booking` |
| Only legal status transitions; `in_progress` requires a verified OTP | `trg_trips_10_validate_transition` |
| Every status change is recorded | `trg_trips_50_after_change` → `trip_status_history` |
| Wallet balances move only through the ledger; no overdrafts; idempotent on `reference` | `trg_wallet_txn_apply` |
| `wallet_transactions`, `trip_status_history`, `audit_logs` are append-only | `fn_reject_mutation` |
| Driver and rider rating averages | `trg_ratings_update_aggregates` |
| Change history on money and config tables | `fn_audit_row` → `audit_logs` |

Two session settings the API uses so the history and audit triggers record who
acted:

```sql
SET LOCAL app.actor_type = 'driver';   -- rider | driver | admin | system
SET LOCAL app.actor_id   = '<uuid>';
SET LOCAL app.skip_fare_recalc = 'on'; -- support adjustments only
```

### Fixtures are generated, not written

`backend/tools/generate-fixtures.js` reads a seeded database and writes the same
JSON into `backend/src/fixtures/` and `mobile/src/services/mock/fixtures/`, and
`admin/tools/generate-fixtures.mjs` hydrates the console's view of it. The money
in the fixtures is whatever the schema's own triggers computed, so no mock data
source can drift away from what the real one returns.

```bash
DATABASE_URL=postgres://…/sawaari node backend/tools/generate-fixtures.js
node admin/tools/generate-fixtures.mjs
```

Fixture timestamps are rebased onto the current day at load time, so the driver
Earnings screen always has a populated "today". Driver GPS fixes get a shift of
their own — onto *now* rather than onto today — because a fix is only useful
while it is seconds old: pinned to the hour the fixtures were written, every
driver would read as stale and the mock map would be empty at any other time of
day. Relative recency is preserved, so the driver who was twenty seconds behind
the freshest still is.

## Backend

NestJS, TypeScript strict, 39 endpoints documented at **`/api/v1/docs`** — the
contract the app's HTTP services are written against.

- **Modules** — `auth`, `users`, `drivers`, `vehicles`, `pricing`, `trips`,
  `dispatch`, `ratings`, `wallet`, `admin`, `health`. Each owns its repository
  interface, a mock implementation and a Postgres implementation.
- **Validation** — every input is a `class-validator` DTO behind a global
  `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`); values are never
  echoed back, because bodies carry OTPs and phone numbers.
- **Errors** — one exception filter, one shape:
  `{ statusCode, message, error, timestamp, path, code? }`. `code` is a stable
  string (`SAWAARI_DRIVER_BUSY`) the app branches on. Postgres trigger errors
  are mapped to the same codes the mock throws, so the API answers identically
  whichever implementation is live.
- **Responses** — one interceptor, one envelope: `{ data, meta? }`.
- **Config** — `config/env.validation.ts` validates the whole environment at
  startup and refuses to boot on a missing variable, a short `JWT_SECRET` or
  `CORS_ORIGINS=*`. Nothing else reads `process.env`.
- **Auth** — phone + OTP, JWT access and refresh tokens, a global `JwtAuthGuard`
  (routes opt out with `@Public()`) and a `RolesGuard`.
- **Security** — `helmet`, explicit CORS origins, `@nestjs/throttler` with a
  tighter bucket on the auth endpoints.
- **Logging** — `nestjs-pino`, with `authorization`, `phone` and `otp` redacted.
  No `console.log` in application code.

### Dispatch

Nothing used to connect a booked ride to a driver: a rider booked, and the trip
sat at `requested` until somebody called `accept` with its id. `DSP-01` closes
that.

A booking dispatches immediately. Dispatch asks `fn_nearby_drivers` for the
nearest free, verified, online drivers of the right vehicle type inside the
current radius, and offers the ride to up to three of them at once. Each offer
lives 25 seconds. Whoever accepts first gets the ride and the rest are
superseded; if everyone declines, or nobody answers before the offers lapse,
the radius widens and the next wave goes out to drivers who have not been asked
yet. After four attempts the ride is cancelled as `No driver accepted the ride`
and the rider is freed to book again, rather than watching a spinner forever.

The policy lives in `shared/src/types/dispatch.ts` — wave size, TTL, the
starting radius, the growth factor, the ceiling and the attempt limit — so the
app, the API and the console all quote the same numbers.

```
3 km → 5.25 km → 9.19 km → 12 km (capped), 3 drivers a wave, 25s each
```

None of this is invented: `ride_requests` already carried
`search_radius_metres`, `drivers_notified` and `dispatch_attempts`, which
describes wave-based dispatch with an expanding radius. The one new table is
`trip_offers`.

The rules that must hold whatever calls the database are in the schema, not
only in the service: one open offer per driver, one accepted offer per trip,
an answered offer cannot be answered again, a lapsed offer cannot be accepted,
an offer cannot be made on a trip that already has a driver or to a driver who
is not verified, and open offers are closed automatically when a trip stops
waiting. Expiry is compared against `clock_timestamp()` rather than `now()`,
because `now()` is frozen at the start of a transaction and a long one could
otherwise accept an offer that lapsed while it was open.

A sweeper runs every five seconds (`DispatchScheduler`, a plain `setInterval`
— no new dependency), expires what has lapsed, and moves those trips on. It
also sweeps every trip still waiting for a driver, not only the ones with
offers to expire: a wave that found nobody leaves no offer behind, so a ride in
a thin area would otherwise drop out of the sweep and never be dispatched
again. The sweeper is a single-process timer; running two API instances would
run two sweepers, which is noted under Open questions.

Attempts are counted from `ride_requests.dispatch_attempts`, not from the
offers, for the same reason: a wave that found nobody creates no offer, so
counting offer waves would let a ride retry the same radius for ever and never
reach the attempt limit.

| Endpoint | Who |
|---|---|
| `GET /driver/offers/current` | the one offer a driver is holding, with the ride and a countdown |
| `POST /driver/offers/:id/accept` | takes the ride; a lost race answers `409 SAWAARI_OFFER_GONE` |
| `POST /driver/offers/:id/decline` | passes; if that was the last one out, the next wave goes immediately |

`TripsService.accept` still works for a trip that was never dispatched, so the
existing driver flow is unbroken, but a trip that *has* offers can only be
accepted through one. That is transitional: once the driver app is on the offer
endpoints, the old path should go.

### The start OTP

It belongs to the rider. `GET /trips/:id` returns it to the rider and returns it
blank to the driver — a driver who could read it from the API would not need to
ask for it, which is the whole point of having one.

## Mobile

React Native (Expo), TypeScript strict, React Navigation, React Query.

- `src/theme/tokens.ts` is `mockup/styles.css` `:root`, ported 1:1. Nothing in
  the app writes a raw colour, radius or type size.
- `src/services/` holds the interfaces, the HTTP implementations, the mock
  implementations and the factory that picks between them.
- `src/hooks/` is the only thing screens import for data. Query keys live in one
  file so an invalidation after a mutation cannot miss a screen.
- The nine screens are `src/screens/rider/` (Home, Searching, DriverAssigned,
  OnTrip, Rating) and `src/screens/driver/` (Dashboard, RideRequest, ActiveTrip,
  Earnings), plus a sign-in screen.
- Retries are narrow on purpose: a 4xx is not retried, because repeating a
  request that was wrong wastes a rider's data on a patchy connection.

Two demo affordances exist only while `EXPO_PUBLIC_USE_MOCK_DATA` is true, and
both are guarded by that flag:

- With one device in the room there is no rider booking while the driver
  watches, so the Dashboard offers **Simulate a ride request** — the same
  affordance the HTML mockup has.
- A rider's booking would otherwise sit in `requested` forever, so the mock
  plays the driver's part: it assigns Suresh Yadav after six seconds and has him
  arrive shortly after.

## Tests

```bash
npm test                    # backend + mobile
npm run verify              # typecheck + lint + test, all packages
```

| Suite | What it holds down |
|---|---|
| `backend/test/pricing.service.spec.ts` | The canonical ₹90 / ₹76.50 split, base distance, waiting, night windows that wrap midnight, surge, minimum-fare top-up, promo caps |
| `backend/test/trip-lifecycle.spec.ts` | Every rule the database enforces, asserted against the mock repository — double booking both ways, legal transitions, the OTP gate, pricing on completion, status history, driver availability and counters |
| `backend/test/trips.e2e.spec.ts` | One full pass over HTTP: sign in, book, accept, arrive, start with the OTP, complete, rate — plus the guards, the validation pipe, the `{ data }` envelope and the error shape |
| `backend/test/admin.e2e.spec.ts` | The console's endpoints over HTTP: password sign-in, the live board, and the two boundaries that matter — a rider's token cannot reach `/admin`, and a city-scoped operator cannot read another city |
| `backend/test/admin-auth.e2e.spec.ts` | Sign-in validation and the five-attempts-a-minute limit on the login endpoint |
| `backend/test/admin-permissions.spec.ts` | `AdminPermissionsGuard` against every role and every permission |
| `backend/test/admin-drivers.e2e.spec.ts` | Driver verification: an expired document blocks approval, a rejection needs a usable reason, and reading the queue and deciding on it are different permissions |
| `backend/test/dispatch.spec.ts` | Dispatch end to end against the mocks: wave sizing and nearest-first order, a driver never holding two offers, one winner out of two simultaneous accepts, a declined wave moving to the next, an unanswered wave expiring and the radius widening, nobody asked twice, and the rider told when nobody came |
| `backend/test/offers.e2e.spec.ts` | The driver's three offer endpoints over HTTP: the card's contents and countdown, accept, decline, a rider turned away, someone else's offer refused, and a lost race answered with `SAWAARI_OFFER_GONE` in the standard error shape |
| `mobile/test/mock-services.spec.ts` | The app's mock services enforce the same rules the API does |
| `admin/test/permissions.spec.ts` | The role-to-permission table and the sidebar built from it (vitest) |
| `admin/test/mock-services.spec.ts` | The console's mock services enforce the same rules the API does (vitest) |

Five suites need a database and skip themselves without one:

```bash
PARITY_DATABASE_URL=postgres://…/sawaari npm test --workspace @sawaari/backend
```

| Suite | What it holds down |
|---|---|
| `pricing.parity.spec.ts` | `calculateFareFromRule` and `fn_calculate_fare` agree across eleven cases, and the two commission functions agree — so a quote shown before a ride equals the fare charged after it |
| `postgres-repositories.spec.ts` | The Postgres repositories against real SQL: the seeded trip reads back with its money intact, a full lifecycle is priced by the trigger, `SAWAARI_DRIVER_BUSY` comes from the database, `fn_nearby_drivers` works, overdrafts are refused and the ledger is idempotent |
| `postgres-admin.spec.ts` | Console sign-in against pgcrypto's `crypt`, the hydrated admin and driver queries, verification decisions landing in `audit_logs` attributed to the operator — and the same query put to the mock and to Postgres, field for field |
| `postgres-dispatch.spec.ts` | The dispatch rules as the database enforces them, each case in a transaction that rolls back: an offer on a trip that already has a driver, an offer to an unverified driver, one open offer per driver, one accepted offer per trip, an answered offer being answered again, a lapsed offer accepted, offers closed when a trip stops waiting, and the audit row |
| `migration-parity.spec.ts` | `schema.sql` and the migrations build the same database |

That last suite already earned its keep: it caught a real bug. Writing a
duplicate wallet reference with `ON CONFLICT DO NOTHING` discarded the row but
**not** the balance change, because the `BEFORE INSERT` trigger had already run.
The trigger now rejects a duplicate reference before touching the balance.

## Open questions

Flagged rather than silently decided:

- **Routing.** Distance and duration come from `IRouteEstimator`. The mock reads
  the seeded routes (so the demo ride is exactly 3.0 km / 12 min); the non-mock
  implementation is a haversine approximation with a 1.4 road factor. A real
  routing provider — OSRM self-hosted, or Google/Mapbox Directions — is a
  service, key and billing decision, so it is a one-class swap left open rather
  than a dependency added quietly. Until it lands, live estimates are
  approximate: the same Gandhi Maidan → Patna Junction request returns 3.0 km in
  mock mode and 2.0 km against Postgres.
- **One sweeper per process.** `DispatchScheduler` is an in-process timer. One
  API instance is correct; two would each sweep, and both would try to dispatch
  the same waiting trip. The database keeps that safe rather than correct —
  the partial unique index means only one of the two waves can reach a given
  driver, and the loser's insert fails — so a second instance needs either a
  Postgres advisory lock around the sweep or a proper job runner. Flagged
  rather than pre-built, because which one depends on how you deploy.
- **Notifying the driver.** An offer is only visible when the driver app asks
  for it (`GET /driver/offers/current`). With a 25-second TTL that means
  polling every few seconds, which is fine for a pilot and wrong at scale: a
  push notification or a socket should wake the phone instead. The endpoint
  does not change either way.
- **Who the system is.** A ride nobody accepted is cancelled by
  `cancelled_by_type = 'system'` with the nil UUID as `cancelled_by_id`, because
  the column is a `uuid` and no person did it. If you would rather have a real
  "Sawaari system" admin row to attribute these to, that is a seed change and a
  one-line change in `DispatchService`.
- **Maps.** `MapCanvas` draws a stylised map with plain Views. `react-native-maps`
  or Mapbox needs an API key and native config; dropping a `MapView` into that
  one component is the whole change.
- **Session storage.** The app keeps tokens in memory. Persisting a refresh
  token wants `expo-secure-store`; `src/services/session.ts` is the one file
  that changes.
- **SMS.** OTP delivery is not wired to a provider. The token issuing, refresh
  and guard are production-real; only delivery is missing, and the gap is marked
  in `auth.service.ts` rather than stubbed silently.
- **Tips.** `ratings.tip_amount` sits outside `trips.total_fare` and outside the
  commission base, so the Earnings screen reports "net trip earnings" and "tips"
  separately. Confirm tips should stay commission-free.
- **Cash settlement.** On a cash ride the driver holds the full fare and owes
  the commission, modelled as a debit from the driver wallet. The seed does this
  for `SWR-PAT001` only; whether every cash trip should auto-post that debit —
  and what happens when the float runs out — is a policy decision, not a schema
  one.
- **Bike commission.** Seeded at 10% rather than 15% so short hops stay worth a
  driver's time. Confirm or drop the vehicle-type-specific row.
- **Place search.** The rider Home screen uses the fixed demo route. A real
  pickup/drop picker needs a geocoder, which is the same class of decision as
  routing.
- **No quoted fare on a live trip.** `ride_requests` carries `estimated_fare`;
  `trips` does not, and the money columns are written by `trg_trips_30_price`
  at completion. So the console's live board shows a distance and time estimate
  rather than rupees. If ops needs to see what the rider was quoted, that is a
  column on `trips` and a migration, not a console change.
- **No token revocation.** Signing out of the console clears the browser's
  copy; the token stays valid until it expires. A deny list belongs with
  SEC-01, and `ApiAuthService.logout` is where it would be called.
- **Console tile provider.** The map points at OpenStreetMap's own tiles, which
  their usage policy does not intend for production traffic. MAP-01 / DEC-04.

## Operations console

React + Vite, in `admin/`. Same arrangement as the app: screens call React
Query hooks, the hooks call interfaces, and `admin/src/services/index.ts` picks
the mock or the HTTP implementation from `VITE_USE_MOCK_DATA`. The header shows
which one is live.

Built: sign-in against `admin_users`, a role and city-scope guard, the live
trip board with a Leaflet map, and trip search. Everything else is routed and
guarded behind a placeholder that names its tracker task. See
[`admin/README.md`](admin/README.md).

Roles come from `admin_users.role`; permissions are derived from them in
`shared/src/types/admin.ts`, which is read by both the API's
`AdminPermissionsGuard` and the console's sidebar — so a hidden screen and a
refused request can never disagree.

### What the console found

Building it turned up two defects in code that already looked finished:

- **Every endpoint was capped at five requests a minute.** `ThrottlerModule`
  registered a named `auth` bucket sized for password attempts, and a named
  throttler applies to *every* route unless something skips it — so the whole
  API inherited the auth limit. The live board, which polls every ten seconds,
  began returning 429 inside a minute. Routes now opt in with
  `@AuthRateLimited()`, and `admin-auth.e2e.spec.ts` asserts both halves: the
  limit applies to sign-in, and it does not apply to anything else.
- **`pricing.service.spec.ts` had rotted.** It pinned `2026-09-06` while the
  fixture loader rebases timestamps onto the current day, so a seeded promo
  had drifted out of its validity window. Reference instants now come from
  today's IST day.

## Conventions

- TypeScript `strict` everywhere, plus `noUncheckedIndexedAccess`. No `any`
  without a comment saying why it is unavoidable.
- Money is `numeric(12,2)` in SQL and a `number` of rupees in TypeScript; the pg
  driver's strings are parsed once, at the repository boundary.
- Geography is `geography(Point, 4326)`, longitude first, matching
  `ST_MakePoint(lon, lat)`.
- All timestamps are `timestamptz` stored in UTC and rendered in Asia/Kolkata.
- `@typescript-eslint/consistent-type-imports` is **off in `backend/` only**:
  NestJS reads constructor and `@Body()` types from `emitDecoratorMetadata`,
  which only sees value imports, so rewriting a DTO to `import type` silently
  stops that endpoint validating. It stays on in `shared/` and `mobile/`.
