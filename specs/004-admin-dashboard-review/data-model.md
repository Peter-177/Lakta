# Data Model: Admin Verification Dashboard & Booking Lifecycle State Engine

**Branch**: `004-admin-dashboard-review` | **Phase**: 1 | **Date**: 2026-11-25

Builds on `001`, `002`, `003`. No new tables. One schema change: a new column on `bookings`.

---

## Schema Change — `bookings.current_proof_id` (new column)

```sql
ALTER TABLE bookings
  ADD COLUMN current_proof_id uuid REFERENCES payment_proofs(id);
```

| Column | Type | Nullable | Notes |
|---|---|---|---|
| `current_proof_id` | `uuid` | Yes | FK to `payment_proofs.id` — the proof the admin reviews |

**Lifecycle of `current_proof_id`**:

| Event | `current_proof_id` value |
|---|---|
| Booking created (`awaiting_payment`) | `null` |
| Customer uploads proof (`proof_uploaded`) | Set to new proof's `id` |
| Admin rejects (`awaiting_payment`) | Set to `null` (new proof not yet uploaded) |
| Admin confirms (`confirmed`) | Unchanged — stays as the confirmed proof |
| Booking expired or cancelled | Unchanged |

This column is what makes the stale-screen concurrency guard work (Decision 1). The admin's
confirm/reject action must pass back the `current_proof_id` they reviewed; the conditional
UPDATE only proceeds if it still matches.

---

## Booking Entity — Fields Used by This Feature (all defined in `002`)

| Column | Type | Usage |
|---|---|---|
| `id` | `uuid` | PK |
| `status` | `booking_status` enum | Transitions driven by this feature |
| `customer_id` | `text` | Clerk user ID |
| `customer_name` | `text` | Shown in admin queue |
| `phone_number` | `text` | Shown in booking detail |
| `slot_start_utc` | `timestamptz` | Used for reject-after-session-start check; displayed in Cairo |
| `operating_day_date` | `date` | Cairo date; used for dashboard date filter and week card |
| `expires_at` | `timestamptz` | Renewed on rejection; checked by expiry cron |
| `confirmed_at` | `timestamptz` | Set on confirmation |
| `confirmed_by` | `text` | Admin's Clerk user ID; set on confirmation |
| `last_rejection_reason` | `text` | Overwritten on each rejection; shown to customer |
| `rejection_count` | `int` | Incremented on each rejection |
| `reference_code` | `text` | `LK-XXXXXX`; shown in emails and queue |
| `current_proof_id` | `uuid` | **NEW** — see above |

---

## State Transitions Driven by This Feature

```
awaiting_payment
    │
    │ auto-expiry cron (FR-013–FR-015)         │ (from 003: customer uploads)
    ▼                                           ▼
expired (final)                           proof_uploaded
                                               │        │
                        confirmBooking ────────┘        └──── rejectBooking
                               │                                    │
                               ▼                                    ▼
                          confirmed                         awaiting_payment
                         (semi-final)                     (new 12h expires_at;
                                                          current_proof_id=null)
                               │
                        (see 002/005 for
                         cancellation paths)
```

**confirmed** is semi-final: the customer can still cancel within the free-cancellation window
(defined in `002`). No admin action can undo a confirmation in this feature.

---

## State Transition Rules

| Transition | Guard conditions | Actor |
|---|---|---|
| `proof_uploaded` → `confirmed` | status = 'proof_uploaded' AND current_proof_id matches | admin |
| `proof_uploaded` → `awaiting_payment` (reject) | status = 'proof_uploaded' AND current_proof_id matches AND slot_start_utc > now() AND reason.trim() ≠ '' | admin |
| `awaiting_payment` → `expired` | status = 'awaiting_payment' AND expires_at + 60s < now() | system (cron) |

---

## Conditional UPDATE Patterns

### confirmBooking

```sql
UPDATE bookings
SET status = 'confirmed',
    confirmed_at = now(),
    confirmed_by = $admin_clerk_id,
    updated_at = now()
WHERE id = $booking_id
  AND status = 'proof_uploaded'
  AND current_proof_id = $current_proof_id
RETURNING id;
-- 0 rows = CONFLICT (booking already processed or proof changed)
```

### rejectBooking

```sql
UPDATE bookings
SET status = 'awaiting_payment',
    expires_at = now() + INTERVAL '12 hours',
    last_rejection_reason = $reason,
    rejection_count = rejection_count + 1,
    current_proof_id = null,
    updated_at = now()
WHERE id = $booking_id
  AND status = 'proof_uploaded'
  AND current_proof_id = $current_proof_id
RETURNING id;
-- 0 rows = CONFLICT
-- Pre-condition: slot_start_utc > now() verified in application before this UPDATE
```

### Auto-expiry (per booking)

```sql
WITH expired AS (
  UPDATE bookings
  SET status = 'expired', updated_at = now()
  WHERE id = $id
    AND status = 'awaiting_payment'
    AND expires_at + INTERVAL '60 seconds' < now()
  RETURNING id
)
INSERT INTO booking_audit_logs (booking_id, actor_type, actor_id, from_status, to_status, created_at)
SELECT id, 'system_cron', 'system', 'awaiting_payment', 'expired', now()
FROM expired;
```

---

## New Index

```sql
CREATE INDEX idx_bookings_status_slot_start ON bookings (status, slot_start_utc DESC);
```

Used by:
- Admin queue query: `WHERE status = 'proof_uploaded' ORDER BY slot_start_utc`
- Dashboard list with status filter + date range
- Expiry cron: already covered by `002`'s `idx_bookings_expiry`

---

## Dashboard Queries

### Metric cards

```sql
-- Confirmed This Week (Sat–Fri Cairo)
SELECT COUNT(*) FROM bookings
WHERE status = 'confirmed'
  AND operating_day_date >= $week_start_cairo
  AND operating_day_date < $week_end_cairo;

-- Pending Proofs (all time)
SELECT COUNT(*) FROM bookings WHERE status = 'proof_uploaded';

-- Today's Sessions (Cairo operating day)
SELECT COUNT(*) FROM bookings
WHERE status = 'confirmed'
  AND operating_day_date = $today_cairo;
```

Week boundaries (`$week_start_cairo`, `$week_end_cairo`) are Cairo `date` values computed
server-side with luxon (Decision 5). `operating_day_date` is a Postgres `date` stored in Cairo
time per `001`.

### Booking list (filterable)

```sql
SELECT b.id, b.reference_code, b.status, b.slot_start_utc,
       b.operating_day_date, b.customer_name, b.phone_number,
       b.last_rejection_reason, b.rejection_count,
       b.expires_at, b.confirmed_at, b.current_proof_id
FROM bookings b
WHERE ($status IS NULL OR b.status = $status          -- null = "All" filter
       OR ($status = 'cancelled'
           AND b.status IN ('cancelled_refundable', 'cancelled_forfeited')))
  AND ($date_from IS NULL OR b.operating_day_date >= $date_from)
  AND ($date_to   IS NULL OR b.operating_day_date <= $date_to)
ORDER BY
  CASE WHEN b.status = 'proof_uploaded' THEN 0 ELSE 1 END,
  b.slot_start_utc DESC
LIMIT 100;
```

The ORDER BY puts `proof_uploaded` rows first (review queue priority), then others by recency.
When the "Pending Review" filter is active, all rows have status = 'proof_uploaded', so the
oldest-first sort applies: `ORDER BY slot_start_utc ASC`.

---

## Validation Rules

| Rule | Where enforced |
|---|---|
| Caller is an admin | Server Action: `auth().sessionClaims?.metadata?.role === 'admin'` |
| Booking is `proof_uploaded` before confirm/reject | Conditional UPDATE (0 rows = failed) |
| `current_proof_id` matches the reviewed proof | Conditional UPDATE (FR-008) |
| Session has not started before reject | Server Action luxon check (Decision 2) |
| Rejection reason is non-blank | Server Action before DB call (Decision 3) |
| Audit log and status change are atomic | Postgres transaction (FR-018) |
| Auto-expiry skips `proof_uploaded` and other statuses | WHERE clause includes `status = 'awaiting_payment'` |
| Cron endpoint requires secret | Route Handler checks `x-cron-secret` header (002 pattern) |
