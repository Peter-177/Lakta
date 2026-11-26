# Research: Admin Verification Dashboard & Booking Lifecycle State Engine

**Branch**: `004-admin-dashboard-review` | **Phase**: 0 | **Date**: 2026-11-25

Decisions inherited from earlier features (reference only — do not reimplement):
- Server-side Clerk admin role check pattern (Constitution Principle IV)
- Optimistic conditional UPDATE for concurrency (002 Decision 3)
- Fire-and-forget Resend email (002 Decision 8)
- Immutable audit log via RLS (002 Decision 12)
- Auto-expiry via Vercel Cron → protected Route Handler (002 Decision 2)
- 60-second grace period on expiry cron (002 Decision 5)

---

## Decision 1 — Stale-Screen Concurrency Guard (FR-008, Edge Cases)

**Problem**: If two admins both have a booking open and act simultaneously, or if a customer
re-uploads between the admin loading the page and clicking Confirm/Reject, only the action that
matches the current state should succeed.

**Decision**: Both `confirmBooking` and `rejectBooking` accept a `currentProofId` parameter.
The conditional UPDATE includes both `status = 'proof_uploaded'` AND
`current_proof_id = $current_proof_id`:

```sql
UPDATE bookings
SET status = 'confirmed',
    confirmed_at = now(),
    confirmed_by = $admin_id,
    updated_at = now()
WHERE id = $booking_id
  AND status = 'proof_uploaded'
  AND current_proof_id = $current_proof_id
RETURNING id;
```

If 0 rows returned: either another admin already acted OR a new proof was uploaded. The action
returns `BOOKING_ALREADY_PROCESSED` (admin acted first) or `PROOF_HAS_CHANGED` (new proof) —
both are `CONFLICT` from the client's perspective and require the admin to reload.

**Why include `current_proof_id`?**: Without it, an admin who loaded the booking before a
re-upload and then acts is accepting a receipt they never reviewed (FR-008). Requiring the proof
ID they viewed forces a reload.

**Alternatives considered**:
- Optimistic locking via `updated_at` timestamp — rejected: more complex to reason about and
  `current_proof_id` more directly captures the invariant (FR-008 is specifically about the
  receipt reviewed).
- `SELECT FOR UPDATE` serializable transaction — rejected: adds latency; the conditional UPDATE
  already guarantees atomicity without blocking.

**Bookings table needs `current_proof_id` column** (uuid FK to `payment_proofs.id`, nullable):
- Set to the new proof's ID when `uploadPaymentProof` succeeds.
- Cleared (set to null) on rejection (new proof not yet uploaded).
- Kept on confirmation (preserves the proof that was reviewed).

---

## Decision 2 — Reject Blocked After Session Start (FR-007, Edge Cases)

**Decision**: The `rejectBooking` Server Action computes the slot start time and compares it
to `now()` server-side:

```typescript
const slotStartUtc = DateTime.fromISO(booking.slot_start_utc, { zone: 'UTC' });
const nowUtc = DateTime.now().setZone('UTC');
if (nowUtc >= slotStartUtc) {
  return { ok: false, error: 'SESSION_ALREADY_STARTED' };
}
```

This check runs before the conditional UPDATE. If the session has already started, the action
returns `SESSION_ALREADY_STARTED` without touching the DB.

**Why only reject is blocked, not confirm?**: A confirmation locks payment for a session already
happening. A rejection would open a 12-hour re-upload window for a session that cannot be attended
(FR-007 explicit). The spec's clarification confirms this.

**luxon** is used (Constitution mandated) for all datetime operations.

---

## Decision 3 — Rejection Requires Non-Blank Reason (FR-006, US2 scenario 2)

**Decision**: The `rejectBooking` Server Action validates `reason.trim().length > 0`
server-side before any DB operation. If the reason is empty or only whitespace, it returns
`REASON_REQUIRED` and changes nothing.

This is a server-side check, not a client-only form check (Constitution Principle IV).

---

## Decision 4 — `current_proof_id` Tracking on Bookings

This is the main schema addition this feature requires. The `payment_proofs` insert from `003`
now also updates `bookings.current_proof_id = proof.id`. On rejection, `current_proof_id` is
set to null (the slot is still held; no current proof). On confirmation, it stays set.

**Migration**: `ALTER TABLE bookings ADD COLUMN current_proof_id uuid REFERENCES payment_proofs(id);`

This is a nullable FK — no existing rows break. No index needed unless querying by
`current_proof_id` directly (the confirmation/rejection UPDATE uses `booking_id` + status +
proof_id, which hits the PK on `bookings` and the partial index).

---

## Decision 5 — Week Boundary for "Confirmed This Week" Card (FR-022)

**Problem**: The spec says the week runs Saturday to Friday in Cairo time.

**Decision**: Compute Saturday to Friday in `Africa/Cairo` time, then convert to UTC range for
the DB query:

```typescript
// luxon
const nowCairo = DateTime.now().setZone('Africa/Cairo');
const dayOfWeek = nowCairo.weekday; // 1=Mon … 7=Sun; Sat=6, Fri=5
// Days since last Saturday
const daysSinceSat = (dayOfWeek + 1) % 7; // Sat=0, Sun=1, Mon=2 … Fri=6
const weekStart = nowCairo.startOf('day').minus({ days: daysSinceSat });
const weekEnd = weekStart.plus({ days: 7 });
// Convert to UTC for DB query
const weekStartUtc = weekStart.toUTC();
const weekEndUtc = weekEnd.toUTC();
```

Query: `WHERE status = 'confirmed' AND operating_day_date >= $weekStart AND operating_day_date < $weekEnd`

Note: `operating_day_date` is a Cairo date, not UTC. The range boundaries must be Cairo dates
(not UTC ISO strings).

---

## Decision 6 — Dashboard Query Strategy (SC-003: 100 bookings in < 500ms)

**Decision**: Three separate queries, each using existing indexes. No heavy JOINs on the list
path. The booking list includes denormalized `customer_name`, `phone_number`, `slot_start_utc`
(all on the `bookings` table from `002`).

Existing indexes used:
- `idx_bookings_status` (implicit from `002` partial indexes) — filter by status
- `idx_bookings_slot_start` — sort and date-range filter

New index needed:
```sql
CREATE INDEX idx_bookings_status_slot_start ON bookings (status, slot_start_utc DESC);
```

The cards query runs three COUNT(*) queries; each is fast against the indexed status column.

**Dashboard list**: Returns max 100 rows per page. No cursor-based pagination in this feature
(admin-only tool, volume low).

---

## Decision 7 — Auto-Expiry Idempotency and Audit Log (FR-013–FR-016)

The cron handler from `002` already does the idempotent batch UPDATE. `004` extends it to also
insert `booking_audit_logs` rows for each expired booking.

**Atomic per-booking**: Each expiry is wrapped in a mini-transaction:
```sql
-- For each booking in the expiry batch:
WITH expired AS (
  UPDATE bookings
  SET status = 'expired', updated_at = now()
  WHERE id = $id AND status = 'awaiting_payment' AND expires_at < now()
  RETURNING id, status AS new_status
)
INSERT INTO booking_audit_logs (booking_id, actor_type, actor_id, from_status, to_status, created_at)
SELECT id, 'system_cron', 'system', 'awaiting_payment', 'expired', now()
FROM expired;
```

If the booking's status changed between the outer scan and this inner update (concurrent upload
in the 60-second grace window), `expired` CTE returns 0 rows and the audit INSERT is skipped.
No double-audit.

**US3 scenario 4** (failure on one doesn't stop others): Each booking runs in its own statement.
The Route Handler processes them in a loop; a DB error on one is caught and logged, and the loop
continues.

---

## Decision 8 — Email Content (FR-011, US1 scenario 4, US2 scenario 6)

**Confirmation email to customer**:
- Subject: `Your Lakta Media booking is confirmed — #LK-XXXXXX`
- Body: session date/time (Cairo), studio name and location, preparation guidelines, booking reference
- Sent fire-and-forget, failure logged to `notification_logs` with `type = 'booking_confirmed'`

**Rejection email to customer**:
- Subject: `Action needed on your Lakta Media booking — #LK-XXXXXX`
- Body: rejection reason (verbatim from admin), new re-upload deadline (Cairo time), re-upload link
- Sent fire-and-forget, failure logged with `type = 'booking_rejected'`

Both emails are bilingual (Arabic + English) using next-intl message catalogs on the server
(Constitution Principle VII). The admin's rejection reason is shown verbatim — it is not
translated.
