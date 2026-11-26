# Research: Cancellation Policy & Manual Refund Engine

**Branch**: `005-cancellation-refund-policy` | **Phase**: 0 | **Date**: 2026-11-25

Decisions inherited from earlier features (reference only — do not reimplement):
- Server-side Clerk auth + customer ownership check (Constitution Principle IV)
- Conditional UPDATE for optimistic concurrency (002/004 pattern)
- Fire-and-forget Resend email (002 Decision 8)
- Immutable audit log (002 Decision 12)
- luxon for UTC↔Cairo and 24-hour arithmetic (001)
- `refund_records` table skeleton defined in 002 — this feature completes it

---

## Decision 1 — Free-Cancellation Deadline Formula and Zero-Window Case (FR-002, US3, Edge Cases)

**Decision**: The deadline is computed server-side at the moment the action is processed
(FR-003). The formula:

```typescript
// luxon
const confirmedAt = DateTime.fromISO(booking.confirmed_at, { zone: 'UTC' });
const slotStart = DateTime.fromISO(booking.slot_start_utc, { zone: 'UTC' });

const limitA = confirmedAt.plus({ hours: 24 });   // confirmed_at + 24h
const limitB = slotStart.minus({ hours: 24 });    // slot_start_utc - 24h

const freeDeadline = DateTime.min(limitA, limitB);

// A free window exists only if the deadline is strictly after confirmed_at
const hasFreeWindow = freeDeadline > confirmedAt;
```

If `hasFreeWindow` is false (limitB <= confirmedAt), the customer has no free window; every
cancellation is `cancelled_forfeited`.

**Short-notice example** (Wednesday 10:30, session Thursday 08:00):
- limitA = Thursday 10:30 (confirmed + 24h)
- limitB = Wednesday 08:00 (session - 24h) ← before confirmation
- `freeDeadline` = Wednesday 08:00
- `hasFreeWindow` = false (deadline is not after confirmation time)

**At the boundary** (US3 scenario 2): `currentUtc <= freeDeadline` → refundable.
`currentUtc > freeDeadline` → forfeited. Using `<=` matches the spec's "at or before the deadline".

**"24 elapsed hours"**: Using luxon `.plus({ hours: 24 })` and `.minus({ hours: 24 })` gives
wall-clock elapsed hours, which is correct even if Egypt's clocks change during that period
(Cairo does not currently observe DST, but the approach is DST-safe).

---

## Decision 2 — Stale-Outcome Guard: `acceptedOutcome` Parameter (FR-007, US2 scenario 4)

**Problem**: A customer sees "refundable", then the deadline passes before they click "Confirm
Cancellation". If the Server Action were to re-evaluate and silently forfeit, the customer would
lose their deposit without an explicit warning (FR-007 explicit).

**Decision**: The `cancelBooking` Server Action accepts an `acceptedOutcome` parameter
(`'refundable' | 'forfeited'`). The server recomputes the outcome at the moment the request
arrives. If the actual outcome differs from `acceptedOutcome`, the action returns
`OUTCOME_CHANGED` with the actual outcome — no booking is cancelled. The client shows the
appropriate warning (refundable → forfeited transition means forfeiture warning), the customer
must acknowledge and confirm again, this time passing `acceptedOutcome: 'forfeited'`.

This creates a two-step UI flow:
1. `getCancellationPreview(bookingId)` → show outcome + deadline to customer
2. `cancelBooking({ bookingId, acceptedOutcome, instapayHandle?, reason? })`
   - If outcome matches: proceed.
   - If outcome changed: return `OUTCOME_CHANGED`; UI shows new warning; customer confirms again.

**Edge case**: forfeited → refundable transition is theoretically impossible (clocks don't go
backwards), but the check is symmetric and handles it gracefully.

---

## Decision 3 — Concurrency: Conditional UPDATE (FR-014, Edge Cases)

**Decision**: Same optimistic pattern as 002/004.

```sql
UPDATE bookings
SET status = $new_status,  -- 'cancelled_refundable' or 'cancelled_forfeited'
    cancelled_at = now(),
    cancelled_by_clerk_id = $customer_id,
    cancellation_reason = $reason,
    free_cancellation_deadline_utc = $deadline,
    updated_at = now()
WHERE id = $booking_id
  AND status = 'confirmed'
  AND customer_id = $customer_id
RETURNING id;
-- 0 rows = CONFLICT (double-tap or simultaneous request)
```

The `customer_id` check is in the WHERE clause as well as the application auth check —
defense in depth.

If 0 rows returned: return `CONFLICT`. The booking is unchanged. The customer sees the current
state (which may already be cancelled by a parallel request).

The booking status change, audit log insert and refund record insert (if refundable) are
wrapped in a single Postgres transaction (FR-014).

---

## Decision 4 — InstaPay Validation (FR-008)

**Decision**: Server-side validation using two patterns:

```typescript
const EG_MOBILE_RE = /^(010|011|012|015)\d{8}$/;
const IPA_HANDLE_RE = /^[a-zA-Z0-9_]{3,20}$/;

function isValidInstapayDestination(value: string): boolean {
  return EG_MOBILE_RE.test(value) || IPA_HANDLE_RE.test(value);
}
```

**What is accepted**:
- Egyptian mobile: `010`, `011`, `012`, or `015` prefix followed by exactly 8 digits (11 digits total).
- InstaPay handle: 3–20 characters, alphanumeric or underscore, no spaces.

The system does not verify the account exists (FR-008). A wrong-but-plausible number means
the admin contacts the customer outside the system (spec assumption).

---

## Decision 5 — `free_cancellation_deadline_utc` Stored on Booking (FR-011)

**Decision**: Record the deadline used in the decision at the time of cancellation, alongside
the cancellation time. This creates an auditable record of which policy was applied. The column
is set only on cancellation; it is null for all other statuses.

This is a nullable `timestamptz` column on `bookings`. It is NOT computed at confirmation time
(the formula is deterministic from already-stored fields, so storing it at confirmation adds
no extra durability). It is stored at cancellation to freeze the value that was used.

---

## Decision 6 — `refund_records` Table (FR-013, FR-016–FR-019)

The `refund_records` skeleton from `002` is used here with these constraints:
- One row per booking (`UNIQUE (booking_id)`)
- Created only on `cancelled_refundable` transition; never on `cancelled_forfeited`
- `status` starts as `'pending'`; only admin can set to `'completed'`
- Completion requires a non-blank `instapay_reference`
- Double-completion refused via `WHERE status = 'pending'` conditional UPDATE
- No `rejected` status (spec assumption)

Fields needed beyond the `002` skeleton:
- `customer_instapay_destination text` — the handle or number the customer provided at cancellation
- `customer_phone text` — the customer's account phone (from `bookings`; shown to admin for contact)
- `booking_reference_code text` — denormalized from `bookings.reference_code` for quick display

---

## Decision 7 — Session-Started Check (FR-001, Edge Cases)

**Decision**: Both `getCancellationPreview` and `cancelBooking` check that
`slot_start_utc > now()` before proceeding. If the session has started or passed:
- Preview returns `SESSION_STARTED` — customer sees an error.
- Cancel action returns `SESSION_ALREADY_STARTED` — no booking change.

The session-started check runs before the deadline formula.

---

## Decision 8 — Cancellation Email Content (FR-015)

**Refundable cancellation email**:
- Subject: `Your Lakta Media booking has been cancelled — Refund pending (#LK-XXXXXX)`
- Body: session details, "200 EGP will be refunded within 24–48 hours", booking reference
- Fire-and-forget; failure logged to `notification_logs` with `type = 'booking_cancelled_refundable'`

**Forfeited cancellation email**:
- Subject: `Your Lakta Media booking has been cancelled (#LK-XXXXXX)`
- Body: session details, "Your 200 EGP deposit will not be returned", booking reference
- Fire-and-forget; failure logged with `type = 'booking_cancelled_forfeited'`

Both bilingual (Arabic + English) via next-intl server-side catalogs (Constitution Principle VII).
