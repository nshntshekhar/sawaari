# @sawaari/admin — operations console

The screen an operations room keeps open. React + Vite + TypeScript, sharing
`@sawaari/shared` with the API and the mobile app so the three cannot disagree
about what a trip is.

Covers **OPS-01** (scaffold), **OPS-02** (login and role guard) and **OPS-03**
(live trips and map) from the go-live tracker. Every other section is routed
and guarded but renders a placeholder naming the task that builds it.

## Running it

```bash
npm install                 # from the repo root — this is a workspace
npm run start:admin         # http://localhost:5173
```

`admin/.env.local` is not committed; copy the example first.

```bash
cp admin/.env.example admin/.env.local          # macOS / Linux
```

```bat
copy admin\.env.example admin\.env.local        :: Windows cmd
```

If `npm run start:admin` fails with *"You installed esbuild for another
platform"*, npm skipped esbuild's postinstall script — it is the one that
fetches the platform binary Vite needs. Run `npm approve-scripts`, allow
esbuild, and `npm install` again.

Out of the box it reads JSON fixtures and needs nothing else running. Sign in
with any of the five demo accounts the login page lists; the password is
`Sawaari@123`, the one `database/seed_data.sql` writes.

### Against the real API

```bash
# admin/.env.local
VITE_USE_MOCK_DATA=false
VITE_API_BASE_URL=http://localhost:3000/api/v1
```

Then start the backend (`npm run start:backend`). Its `CORS_ORIGINS` must list
`http://localhost:5173`; `.env.example` already does.

Nothing else changes. No screen, hook or component knows which of the two it
is talking to — `src/services/index.ts` is the single line that decides, and
the header shows a **Mock data** or **Live API** badge so you always know
which you are looking at.

## How it is put together

```
src/
  config/env.ts            every VITE_ variable, read and checked once
  services/
    types.ts               the interfaces every screen depends on
    index.ts               THE SWITCH — mock or api, decided here and nowhere else
    session-store.ts       where the tokens live between page loads
    api/                   the HTTP implementation: one method, one endpoint
    mock/                  the fixture implementation, with the same rules
    mock/fixtures/         generated from the database — never hand-edited
  auth/                    session context and the route guard
  hooks/useTrips.ts        React Query; the only way a screen gets data
  components/              shell, table states, status pills, the Leaflet map
  routes/                  login, live trips, trip search, placeholders
  navigation/nav-items.ts  the sidebar, and which permission each item needs
  styles/tokens.css        design tokens, ported from mockup/styles.css
```

### The mock is not a stub

`src/services/mock/` reproduces what the API enforces, not what the screens
would find convenient: a wrong password is a 401, a city outside your scope is
a 403, a scoped operator's board is filtered before it is counted. A mock that
is more permissive than the server is worse than no mock, because it lets a
bug reach production looking green. `test/mock-services.spec.ts` and
`backend/test/admin.e2e.spec.ts` assert the same rules on both sides.

### Fixtures are generated, never written

```
schema.sql + seed_data.sql
  -> a real Postgres
  -> backend/tools/generate-fixtures.js   -> backend/src/fixtures/*.json
  -> admin/tools/generate-fixtures.mjs    -> admin/src/services/mock/fixtures/*.json
```

Re-run both after changing the seed:

```bash
npm run db:reset
node backend/tools/generate-fixtures.js
node admin/tools/generate-fixtures.mjs
```

That chain is why the mock console shows the same ₹90 fare and ₹76.50 driver
earning that the database's own trigger computed.

### Roles

`admin_users.role` is what the database stores; permissions are what the code
checks. The mapping lives in `shared/src/types/admin.ts`, so the API guard
(`AdminPermissionsGuard`) and this console's sidebar read one list and cannot
drift. A role that cannot see a section in the navigation also gets a 403 from
the endpoint behind it.

| Role | Can |
| --- | --- |
| `super_admin` | everything, including managing operators |
| `ops_manager` | trips, drivers, SOS, tickets, pricing, promos; reads finance |
| `support_agent` | reads trips and drivers; acts on SOS and tickets |
| `finance` | reads trips and drivers; settlements and refunds |
| `read_only` | reads only |

`city_scope` narrows it further: a scoped operator's board, search and city
filter are all restricted to their cities, and asking for another city is
refused rather than quietly returning nothing — a blank screen reads as "no
trips", which is a dangerous thing for an ops console to imply.

## Checks

```bash
npm run typecheck --workspace @sawaari/admin
npm run lint      --workspace @sawaari/admin
npm run test      --workspace @sawaari/admin   # vitest, 33 tests
npm run build     --workspace @sawaari/admin
```

## Known gaps

- **Trip detail (OPS-04) does not exist**, so trip codes are text, not links.
  The API endpoint (`GET /admin/trips/:id`) and the history endpoint are built
  and tested; only the screen is missing.
- **Polling, not push.** The board re-fetches every ten seconds
  (`VITE_LIVE_REFRESH_MS`). The WebSocket gateway is RT-01.
- **No writes.** Nothing in the console changes anything yet. Cancelling and
  adjusting a trip are OPS-09, and a button that looks like it works but does
  not is worse than no button.
- **Map tiles are OpenStreetMap's own**, which is fine for development and not
  for production traffic — read their tile usage policy. Choosing a provider
  is MAP-01 and DEC-04.
- **Tokens are in `localStorage`**, which is only defensible because the
  console will be served from its own origin behind an allowlist (OPS-17) and
  carries no third-party script. `src/services/session-store.ts` is the one
  file to change when that becomes an httpOnly cookie.
