# Research: Studio Operating Hours, Slot Scheduling & Anti-Double-Booking

**Branch**: `001-slot-scheduling-availability` | **Phase**: 0 | **Date**: 2026-11-25

---

## Decision 1 — Anti-Double-Booking: Partial Unique Index

**Decision**: Enforce a partial unique index on `(studio_id, slot_start_utc)` filtered to active
booking statuses (`awaiting_payment`, `proof_uploaded`, `confirmed`).

```sql
CREATE UNIQUE INDEX idx_unique_active_studio_slot
  ON bookings (studio_id, slot_start_utc)
  WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');
```

**Rationale**: A partial index allows multiple cancelled/expired rows for the same slot (needed
for audit history) while guaranteeing only one active booking per slot at the database level.
Any race between two simultaneous `INSERT` statements causes one to hit a unique constraint
violation (Postgres error `23505`), which is caught by the Server Action and surfaced as the
"slot just reserved" message (FR-009). This satisfies Constitution Principle II with no
application-level locks.

**Why not an exclusion constraint?**: An exclusion constraint on a time range would be needed
only if bookings had variable durations. All sessions are fixed 2-hour windows, so the slot
start time alone is sufficient to identify a slot. A partial unique index is simpler and faster.

**Why not application-level locking?**: Advisory locks (`pg_try_advisory_lock`) or `SELECT FOR UPDATE`
require the application to hold a connection open for the lock duration and are fragile under
connection pooling (Supabase uses PgBouncer). The unique index constraint is lockless and
survives connection pooler restarts.

**Alternatives considered**:
- Exclusion constraint on `tstzrange` — rejected: variable-duration bookings not in scope; adds
  `btree_gist` extension dependency.
- Application-level mutex — rejected: not database-level; violates Constitution Principle II.

---

## Decision 2 — Slot Generation: Pure Function, No Materialized Slots Table

**Decision**: Generate the daily slot grid as a pure function in TypeScript (server-side) on
demand. Slots are not stored as rows; availability is computed by querying active bookings.

**Rationale**:
- The slot schedule is deterministic from the operating schedule rules: 10 fixed start times per
  operating day. There is no need to pre-populate 365 × 10 = 3,650 slot rows per year.
- Availability query: given a date range, generate the slot grid, then LEFT JOIN against active
  bookings to mark occupied slots. One query, no slot table.
- Simplicity: no background job to seed future slots, no stale-slot cleanup.

**Slot generation function signature**:
```typescript
function generateDaySlots(operatingDayDate: Date, studioTimezone: string): SlotWindow[]
// returns 10 SlotWindow objects with { startUtc, endUtc }
// operatingDayDate is the Cairo calendar date of the operating day
// midnight/02:00 slots extend into the next calendar date
```

**Alternatives considered**:
- Pre-generated `slots` table — rejected: adds write complexity (seed jobs, cleanup), no
  advantage for a fixed 10-slot grid.
- Supabase RPC / Postgres function for slot generation — deferred: could be useful for server-
  side availability queries; initial implementation in TypeScript for testability (Constitution
  Principle V). Can be migrated to Postgres if performance requires it.

---

## Decision 3 — Overnight Slots and Operating Day Attribution

**Decision**: The operating day is the Cairo calendar date on which the studio session was
scheduled, regardless of when it ends. Slots at 00:00 and 02:00 belong to the same operating
day as the 22:00 slot that precedes them.

**Cairo slot → UTC conversion** (UTC+2 standard, UTC+3 DST):

| Cairo start | UTC (standard UTC+2) | UTC (DST UTC+3) | Operating day |
|---|---|---|---|
| 08:00 Thu | 06:00 Thu UTC | 05:00 Thu UTC | Thursday |
| 22:00 Thu | 20:00 Thu UTC | 19:00 Thu UTC | Thursday |
| 00:00 Thu→Fri | 22:00 Thu UTC | 21:00 Thu UTC | Thursday |
| 02:00 Thu→Fri | 00:00 Fri UTC | 23:00 Thu UTC | Thursday |

**Key rule**: The 00:00 and 02:00 slots on Thursday's operating day are PERMITTED even though
their Cairo display time falls on Friday's calendar date (Friday wall clock 00:00–04:00). Friday
is a closed *operating day*, not a closed *clock time*. The check is: does the
`operating_day_date` fall on a Friday? Not: does the UTC timestamp's Cairo equivalent fall on
a Friday.

**DST handling**: Egypt's DST transitions are stored in `Africa/Cairo` IANA zone. The slot start
time is always defined in Cairo wall-clock time. To convert: use a library that understands IANA
timezone data (e.g., `Temporal.ZonedDateTime` in Node 22, or the `@js-joda/timezone` / `luxon`
libraries). Never hardcode UTC+2 or UTC+3 offsets.

**Recommended library**: `luxon` — mature, available in Next.js environments, supports
`DateTime.fromObject({ zone: 'Africa/Cairo' })` → `.toUTC()`. Alternatively, the
`Intl.DateTimeFormat` API + `Date` for UTC conversion, but only with explicit tz handling.

**Alternatives considered**:
- `date-fns-tz` — viable alternative; `luxon` preferred for its immutable API and IANA zone support.
- `moment-timezone` — rejected: deprecated, large bundle.

---

## Decision 4 — Friday Operating Day Check (Server-Side)

**Decision**: Validate the `operating_day_date` parameter (Cairo date) in the Server Action
before any database operation. Reject if `getDay()` for that date in `Africa/Cairo` timezone
equals 5 (Friday).

**Why not check slot_start_utc?**: A Friday operating day's 00:00 and 02:00 slots have UTC
timestamps that fall on Saturday; checking the UTC day would incorrectly allow or block them.
The check must be on the *operating day* date, not the UTC slot time.

**Server-side rule** (pseudocode):
```typescript
const operatingDay = DateTime.fromISO(params.operatingDayDate, { zone: 'Africa/Cairo' });
if (operatingDay.weekday === 5) { // luxon: 5 = Friday (ISO weekday: Mon=1, Sun=7)
  throw new Error('FRIDAY_CLOSED');
}
```

**Alternatives considered**: Frontend-only Friday blocking — rejected: Constitution Principle IV
requires server-side validation independent of what the UI allows.

---

## Decision 5 — Availability Query Strategy

**Decision**: Query Supabase for active bookings within the requested date window, then merge
with the generated slot grid in TypeScript.

```sql
SELECT slot_start_utc, studio_id
FROM bookings
WHERE studio_id = $1
  AND slot_start_utc >= $2
  AND slot_start_utc < $3
  AND status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');
```

Then in TypeScript: for each generated slot, check if `slot_start_utc` appears in the query
result set. If yes → `reserved`; if no → `available`.

**30-day window performance**: 10 slots/day × 30 days = 300 slots per query window. With a
btree index on `(studio_id, slot_start_utc)` and status filtering, this query returns in < 5ms
at any realistic booking volume (SC-002: < 1 second, well within budget).

**Index needed**:
```sql
CREATE INDEX idx_bookings_studio_slot ON bookings (studio_id, slot_start_utc)
  WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');
```

This can share the same index as the unique constraint, or be a separate covering index.

---

## Decision 6 — Booking Creation: Conflict Handling

**Decision**: Attempt an `INSERT INTO bookings (...)` from a Server Action. On Postgres unique
constraint violation (`23505`), catch the error and return a structured "slot just reserved"
response to the client. No pre-check SELECT before the INSERT.

**Rationale**: A "check then insert" pattern has a TOCTOU (time-of-check-time-of-use) race.
The correct pattern is optimistic insert + catch conflict. This is the only pattern that
satisfies SC-001 (zero double-bookings under simultaneous attempts).

```typescript
try {
  await supabase.from('bookings').insert({ ... });
} catch (err) {
  if (isPostgresUniqueViolation(err)) {
    return { error: 'SLOT_CONFLICT' };
  }
  throw err;
}
```

**Supabase client note**: The JS Supabase client wraps Postgres errors; the unique violation is
surfaced as `error.code === '23505'` in the returned error object from `.insert()`.

---

## Decision 7 — Clerk user_id as text in bookings table

**Decision**: `bookings.customer_id` column is typed `text`, not `uuid`.

**Rationale**: Clerk user IDs are strings like `user_2abc...`, not UUIDs. Using `uuid` type
causes a Postgres type mismatch on insert. Constitution Technology Stack constraint: "Any
Supabase column that references a Clerk user MUST be typed `text`, not `uuid`."

---

## Decision 8 — RLS Policy for bookings

**Decision**: Supabase RLS on the `bookings` table uses Clerk's third-party auth JWT integration
(not deprecated JWT template). Policy:
- Customers can SELECT their own bookings (`auth.jwt()->>'sub' = customer_id`).
- INSERT is restricted to authenticated users, with `customer_id` set server-side by the
  Server Action to the authenticated user's Clerk ID.
- Admin reads handled via service-role key in Server Actions (bypasses RLS).

**Rationale**: Constitution constraint: "Supabase RLS policies that check user identity MUST
use Supabase's third-party auth (JWT) integration."

---

## Decision 9 — Testing: Integration Tests on Real Postgres

**Decision**: Conflict-prevention tests MUST use a real Postgres database (local or Supabase
test project), not mocks. Constitution Principle V requires test coverage for state logic;
Constitution Principle II requires DB-level constraint enforcement — only real Postgres can
verify the unique index fires correctly.

**Test approach for SC-001** (simultaneous booking stress):
- Use `Promise.all` with N concurrent Server Action or direct DB insert calls targeting the
  same slot.
- Assert: exactly 1 resolves to success; all others resolve to `SLOT_CONFLICT`.

**Unit test approach for slot generation** (Constitution Principle V):
- Test `generateDaySlots` for all 10 slot times including overnight, across DST boundary dates.
- Test Friday operating day check for all edge cases (overnight Thursday slots near Friday).
