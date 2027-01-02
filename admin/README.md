# @sawaari/admin — operations console

The screen an operations room keeps open. React + Vite + TypeScript, sharing
`@sawaari/shared` with the API and the mobile app so the three cannot disagree
about what a trip is.

Covers **OPS-01** (scaffold), **OPS-02** (login and role guard), **OPS-03**
(live trips and map) and **OPS-05** (driver verification) from the go-live
tracker. Every other section is routed and guarded but renders a placeholder
naming the task that builds it.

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
`Sawaari@123`, the one `database/demo_data.sql` writes.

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
  routes/                  login, live trips, trip search, verification, placeholders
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
schema.sql + reference_data.sql + demo_data.sql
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

## Driver verification

The one screen that changes anything. The queue is ordered oldest application
first, because whoever has waited longest is who to deal with next; the panel
shows the licence, Aadhaar last four and every vehicle document with its
expiry worked out from today.

Two rules are worth knowing because they are refusals, not warnings:

- **An expired document blocks approval.** Not a confirmation dialog — the
  button is disabled and the API refuses as well. An expired licence is the
  thing this queue exists to catch, and an operator working down a list should
  not be able to click past one.
- **A rejection needs a reason of at least ten characters**, because the
  driver is shown it. "no" helps nobody re-apply.

A document that is simply not required — a permit for a two-wheeler, which the
schema leaves nullable — reads "Not applicable" in grey rather than red. A
flag that fires on things that are fine is a flag operators learn to ignore.

Reading the queue is `drivers.read`, which every role has. Deciding is
`drivers.verify`, which a support agent does not have: the buttons are hidden
and the endpoint refuses. Decisions are written in a transaction with
`app.actor_type` and `app.actor_id` set, so the schema's audit trigger records
which operator put a driver on the road.

## The SOS inbox

A rider or driver holding the panic button is the one thing in this console
that is not about logistics, so the screen is built around the two minutes
after it goes off rather than around the record it leaves behind.

**Order is by who needs somebody, not by when it arrived.** Alerts nobody has
picked up come first, then the ones an operator already holds, oldest first
inside each group. An alarm that has been waiting eleven minutes with nobody
on it outranks one that arrived a moment ago and already has a name against
it.

**Both phone numbers are on the card**, as `tel:` links. The first thing an
operator does with an alarm is telephone somebody, and making them open the
trip to find the driver's number costs time in the only place it matters.

**Closed alerts stay on the page.** An inbox that empties itself hides the
thing you want twenty minutes later, when somebody asks what happened. The
tickbox only controls whether they are listed; the counters always describe
the whole board.

Two writes, both recorded:

| Action | Permission | What the database insists on |
|---|---|---|
| Pick it up | `sos.write` | Nobody else has it already; the operator's id is stored, not just a status |
| Close it | `sos.write` | It was picked up first, and there is an account of what happened of at least 10 characters |

Those rules live in `fn_sos_alerts_validate`, not only in the service, so they
hold against psql too — see `backend/test/postgres-sos.spec.ts`. Both writes
run in a transaction with `app.actor_type` and `app.actor_id` set, so the
audit log names the operator, and the mock repository reproduces every refusal
in memory so the demo cannot teach a workflow the real system forbids.

The one thing the screen deliberately does not do is let an operator reopen a
closed alarm or take one off a colleague. If the first operator got it wrong,
that is a second alert and a conversation, not a silent overwrite.

## Drivers and vehicles

Where a driver lives after verification has answered its one question. The
fleet on the left, one record on the right — the same shape as the
verification queue, because an operator moves between the two all day.

**This is the only way onto the platform.** There is no driver signup, and
OTP sign-in refuses a phone it does not know. Until somebody fills this form
in, the driver does not exist and cannot log into the driver app at all. So
the phone number on the onboarding form is not a contact detail, it is the
account.

Creating makes the `users` row, the `drivers` row and the first vehicle in one
transaction, and lands at `documents_submitted` — never `verified`. Whoever
types the form is not the person who decides the driver is fit to drive; that
is the queue next door, recorded against the name of whoever makes the call.

| Action | Permission | What the database insists on |
|---|---|---|
| Create | `drivers.write` | Unique phone, licence and plate; a plate the schema's own check accepts; a city the operator covers |
| Edit | `drivers.write` | An active vehicle must be one of this driver's, and active |
| Suspend | `drivers.write` | Verified first; no live trip; a reason of 10+ characters; an operator named |
| Reinstate | `drivers.write` | Suspended first. The reason is cleared as it goes |
| Retire a vehicle | `drivers.write` | Not while it is the one the driver is out in |

Those rules live in `fn_drivers_validate` and `fn_vehicles_validate`, not only
in the service — see `backend/test/postgres-driver-lifecycle.spec.ts`. Two of
them have a rider on the other side: an active vehicle belonging to somebody
else puts the wrong number plate on a rider's phone, and suspending a driver
mid-ride cuts off the person currently carrying one.

Suspension is kept in its own panel at the bottom of the record, behind its
own reason box. It is the one action here that stops a person earning, and it
should not sit a mis-click away from "save". A reinstated driver does not come
back online — they do that themselves from the driver app.

Editing sends only the fields that changed, and `null` means "clear this"
rather than "not sent". Without that distinction a form that does not render
the bank section would quietly delete somebody's payout details the first time
an operator corrected a spelling.

## Known gaps

- **Document images.** The schema stores numbers and expiry dates:
  `drivers.license_photo_url` is the only image column anywhere, and
  `vehicles` has none. So the verification queue checks references and dates,
  not scans. Reviewing uploaded images needs a documents table and somewhere
  to put the files — MOB-04, and a migration.
- **Polling, not push.** The board re-fetches every ten seconds
  (`VITE_LIVE_REFRESH_MS`). The WebSocket gateway is RT-01.
- **No alerting.** The SOS inbox is a screen somebody has to be looking at.
  Nothing rings a phone, sends an SMS or escalates an alarm that has been
  waiting twenty minutes. That is the single largest gap in OPS-07 and it
  needs a channel decision before it can be built.
- **Writes are verification, SOS and driver records.** Cancelling and
  adjusting a trip are OPS-09, and a button that looks like it works but does
  not is worse than no button.
- **No driver self-service.** Everything about a driver is typed by an
  operator, because there is no signup and no driver-side profile screen. A
  driver who changes their phone number has to telephone somebody.
- **Map tiles are OpenStreetMap's own**, which is fine for development and not
  for production traffic — read their tile usage policy. Choosing a provider
  is MAP-01 and DEC-04.
- **Tokens are in `localStorage`**, which is only defensible because the
  console will be served from its own origin behind an allowlist (OPS-17) and
  carries no third-party script. `src/services/session-store.ts` is the one
  file to change when that becomes an httpOnly cookie.
