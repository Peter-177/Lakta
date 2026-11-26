# Data Model: Cancellation Policy & Manual Refund Engine

**Branch**: `005-cancellation-refund-policy` | **Phase**: 1 | **Date**: 2026-11-25

Builds on `001`, `002`, `003`, `004`. Two schema changes: new columns on `bookings`;
`refund_records` table (skeleton defined in `002`, completed here).

---

## Schema Change 1 — New Columns on `bookings`

```sql
ALTER TABLE bookings
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN cancelled_by_clerk_id text,
  ADD COLUMN cancellation_reason text,
  ADD COLUMN free_cancellation_deadline_utc timestamptz;
```

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `cancelled_at` | `timestamptz` | Yes | UTC; set on cancellation |
| `cancelled_by_clerk_id` | `text` | Yes | Customer's Clerk ID |
| `cancellation_reason` | `text` | Yes | Optional customer-provided reason |
| `free_cancellation_deadline_utc` | `timestamptz` | Yes | The deadline applied; null until cancelled |

These are null for all statuses until the booking is cancelled. They are immutable after
cancellation (no UPDATE policy in the application).

`free_cancellation_deadline_utc` stores the value of `MIN(confirmed_at + 24h, slot_start_utc − 24h)`
computed at cancellation time. When there is no free window (`deadline <= confirmed_at`), this
column is set to the computed value anyway — it still records which policy was applied.

---

## Schema Change 2 — `refund_records` Table (complete definition)

```sql
CREATE TABLE refund_records (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id                  uuid NOT NULL REFERENCES bookings(id),
  customer_id                 text NOT NULL,          -- Clerk user ID (text, not uuid)
  booking_reference_code      text NOT NULL,          -- denormalized from bookings
  amount_egp                  numeric(10,2) NOT NULL DEFAULT 200.00,
  customer_instapay_destination text NOT NULL,        -- handle or mobile entered at cancellation
  customer_phone              text NOT NULL,          -- account phone for admin contact
  status                      text NOT NULL DEFAULT 'pending'
                                CHECK (status IN ('pending', 'completed')),
  refunded_by_admin_id        text,                  -- Clerk user ID of completing admin
  instapay_reference          text,                  -- transfer reference entered by admin
  refunded_at                 timestamptz,           -- UTC; set on completion
  created_at                  timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT uq_refund_per_booking UNIQUE (booking_id)
);

-- Index for admin pending-refunds list (oldest-first by created_at)
CREATE INDEX idx_refund_records_pending ON refund_records (created_at ASC)
  WHERE status = 'pending';
```

**Constraints**:
- `UNIQUE (booking_id)` — at most one refund record per booking (FR-013)
- `status IN ('pending', 'completed')` — no `rejected` status (spec assumption)
- `instapay_reference` and `refunded_by_admin_id` are set together on completion
- Once `status = 'completed'`, no UPDATE is permitted through the application

---

## Booking Entity — Cancellation Statuses

| Status | Meaning |
|---|---|
| `cancelled_refundable` | Cancelled within free window; a pending `refund_records` row exists |
| `cancelled_forfeited` | Cancelled outside free window; no refund row |

Both statuses are **final** — no transition out is defined in this feature.

---

## State Transitions Driven by This Feature

```
confirmed
    │
    │ customer cancels (Server Action)
    │   ├── now ≤ MIN(confirmed_at+24h, slot_start-24h) + slot not started
    │   │       → cancelled_refundable
    │   │         + refund_records row (status='pending')
    │   │
    │   └── now > MIN(...) + slot not started
    │           → cancelled_forfeited
    │             (no refund_records row)
    │
    ├── slot_start_utc ≤ now → SESSION_ALREADY_STARTED (refused)
    └── status ≠ 'confirmed' → BOOKING_NOT_CONFIRMED (refused)
```

```
refund_records (status='pending')
    │
    │ admin marks refund complete (Server Action)
    │ with non-blank instapay_reference
    ▼
refund_records (status='completed')
    (final — no further transitions)
```

---

## Free-Cancellation Deadline Formula

```
freeDeadline = MIN(confirmed_at + 24h, slot_start_utc − 24h)
hasFreeWindow = freeDeadline > confirmed_at
```

| Confirmed | Session | limitA (conf+24h) | limitB (session−24h) | Deadline | Free window? |
|---|---|---|---|---|---|
| Dec 1 10:00 | Dec 6 10:00 | Dec 2 10:00 | Dec 5 10:00 | Dec 2 10:00 | Yes |
| Dec 1 10:00 | Dec 2 16:00 | Dec 2 10:00 | Dec 1 16:00 | Dec 1 16:00 | Yes |
| Dec 1 10:00 | Dec 3 10:00 | Dec 2 10:00 | Dec 2 10:00 | Dec 2 10:00 | Yes |
| Dec 1 10:00 | Dec 2 08:00 | Dec 2 10:00 | Dec 1 08:00 | Dec 1 08:00 | No (before conf) |

---

## Conditional UPDATE Patterns

### cancelBooking

```sql
UPDATE bookings
SET status = $new_status,  -- 'cancelled_refundable' or 'cancelled_forfeited'
    cancelled_at = now(),
    cancelled_by_clerk_id = $customer_id,
    cancellation_reason = $reason,
    free_cancellation_deadline_utc = $computed_deadline,
    updated_at = now()
WHERE id = $booking_id
  AND status = 'confirmed'
  AND customer_id = $customer_id
RETURNING id;
-- 0 rows = CONFLICT
```

Wrapped in a transaction with:
1. The booking UPDATE
2. `INSERT INTO booking_audit_logs ...`
3. `INSERT INTO refund_records ...` (only if `cancelled_refundable`)

### markRefundComplete

```sql
UPDATE refund_records
SET status = 'completed',
    instapay_reference = $reference,
    refunded_by_admin_id = $admin_id,
    refunded_at = now()
WHERE id = $refund_id
  AND status = 'pending'
RETURNING id;
-- 0 rows = already completed (SC-005)
```

---

## Validation Rules

| Rule | Where enforced |
|---|---|
| Caller owns the booking | Server Action: `booking.customer_id = currentUser.id` |
| Booking is `confirmed` | Conditional UPDATE WHERE `status='confirmed'` |
| Session has not started | Server Action: `slot_start_utc > now()` check before UPDATE |
| `acceptedOutcome` matches recomputed outcome | Server Action: returns `OUTCOME_CHANGED` if mismatch |
| InstaPay destination is valid format (refundable path) | Server Action regex check before UPDATE |
| Cancellation reason is optional | No validation; stored verbatim or null |
| Cancellation + audit + refund are atomic | Postgres transaction (FR-014) |
| At most one refund per booking | `UNIQUE (booking_id)` on `refund_records` |
| Refund completion requires non-blank reference | Server Action `reference.trim().length > 0` |
| Refund completed only once | Conditional UPDATE WHERE `status='pending'` |
| Admin role for refund actions | Server-side Clerk admin check (FR-019) |
| Customer cannot see another customer's refund | Server Action ownership check on `getPendingRefunds` only for admins |
