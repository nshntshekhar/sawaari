# Sawaari

Ride-hailing for Bihar — Patna, Gaya, Muzaffarpur and the towns in between.

```
sawaari/
  database/         PostgreSQL 14+ / PostGIS — 21 tables, 19 functions, 34 triggers
  mockup/           The nine-screen HTML/CSS/jQuery spec the app is built against
  shared/           TypeScript types + the fare formula, used by both sides
  backend/          NestJS API — 39 endpoints, Swagger at /api/v1/docs
  mobile/           React Native (Expo) rider and driver app
```

## Quick start

```bash
npm install
npm run build --workspace @sawaari/shared   # both packages import from dist

# API on fixtures — no database needed
cp backend/.env.example backend/.env
npm run start:backend                        # http://localhost:3000/api/v1/docs

# App on fixtures
cp mobile/.env.example mobile/.env
npm run start:mobile
```

`npm run verify` runs typecheck, lint and tests across all three packages.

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
psql -d sawaari -v ON_ERROR_STOP=1 -f database/seed_data.sql
```

The seed ends with an assertion block. A clean load prints:

```
NOTICE:  Seed verified: SWR-PAT001 = ₹90.00 total, ₹13.50 commission, ₹76.50 to the driver, OTP 3457.
```

If those numbers ever change, the load **fails** rather than quietly leaving the
app agreeing with figures the database no longer produces.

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
JSON into `backend/src/fixtures/` and `mobile/src/services/mock/fixtures/`. The
money in the fixtures is whatever the schema's own triggers computed, so the
mock data source cannot drift away from what the real one returns.

```bash
DATABASE_URL=postgres://…/sawaari node backend/tools/generate-fixtures.js
```

Fixture timestamps are rebased onto the current day at load time, so the driver
Earnings screen always has a populated "today".

## Backend

NestJS, TypeScript strict, 39 endpoints documented at **`/api/v1/docs`** — the
contract the app's HTTP services are written against.

- **Modules** — `auth`, `users`, `drivers`, `vehicles`, `pricing`, `trips`,
  `ratings`, `wallet`, `health`. Each owns its repository interface, a mock
  implementation and a Postgres implementation.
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
| `mobile/test/mock-services.spec.ts` | The app's mock services enforce the same rules the API does |

Two suites need a database and skip themselves without one:

```bash
PARITY_DATABASE_URL=postgres://…/sawaari npm test --workspace @sawaari/backend
```

| Suite | What it holds down |
|---|---|
| `pricing.parity.spec.ts` | `calculateFareFromRule` and `fn_calculate_fare` agree across eleven cases, and the two commission functions agree — so a quote shown before a ride equals the fare charged after it |
| `postgres-repositories.spec.ts` | The Postgres repositories against real SQL: the seeded trip reads back with its money intact, a full lifecycle is priced by the trigger, `SAWAARI_DRIVER_BUSY` comes from the database, `fn_nearby_drivers` works, overdrafts are refused and the ledger is idempotent |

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
