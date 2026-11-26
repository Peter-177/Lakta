# Data Model: Customer Booking, InstaPay Deposit & Booking Lifecycle

**Branch**: `002-booking-payment-lifecycle` | **Phase**: 1 | **Date**: 2026-11-25

Builds on `001-slot-scheduling-availability` (studios, studio_schedules, bookings base, booking_status enum).
This feature extends those entities and adds new ones.

---

## Entity 1 — Booking (extended from 001)

Extended columns added by this feature (the 001 columns remain):

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `reference_code` | `text` | UNIQUE, NOT NULL | e.g. "LK-A7F3C2"; generated at creation |
| `customer_name` | `text` | NOT NULL | From Clerk profile or checkout input |
| `customer_email` | `text` | NOT NULL | For email notifications |
| `customer_phone` | `text` | NOT NULL | For refund contact |
| `expires_at` | `timestamptz` | NOT NULL | `created_at + INTERVAL '12 hours'` |
| `confirmed_at` | `timestamptz` | | Set when status → confirmed |
| `confirmed_by` | `text` | | Clerk admin user ID; set on confirm |
| `rejection_count` | `integer` | NOT NULL, DEFAULT 0 | Incremented on each rejection |
| `last_rejection_reason` | `text` | | Reason from last reject action |
| `last_rejection_at` | `timestamptz` | | Timestamp of last rejection |
| `cancelled_at` | `timestamptz` | | Set when status → cancelled_* |
| `cancelled_by` | `text` | | Clerk user ID of canceller |
| `cancellation_reason` | `text` | | Optional customer-provided reason |
| `free_cancellation_deadline` | `timestamptz` | | Computed at confirmation; stored for display |

**New DB constraints**:

```sql
-- Exactly 12 hours from creation
CONSTRAINT chk_expires_at CHECK (expires_at = created_at + INTERVAL '12 hours');

-- Unique booking reference code
UNIQUE (reference_code);

-- One active awaiting_payment booking per customer at a time (hoarding prevention)
CREATE UNIQUE INDEX idx_one_active_booking_per_customer
  ON bookings (customer_id)
  WHERE status = 'awaiting_payment';
```

---

## Entity 2 — PaymentProof

One receipt image per booking. Re-uploading after rejection creates a new record (the previous
record is superseded but not deleted, for audit purposes).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `booking_id` | `uuid` | NOT NULL, FK → bookings.id | |
| `storage_path` | `text` | NOT NULL | Supabase Storage internal path in private bucket |
| `original_filename` | `text` | NOT NULL | Customer's original file name |
| `file_size_bytes` | `integer` | NOT NULL | |
| `mime_type` | `text` | NOT NULL | Validated server-side (jpeg/png/webp) |
| `uploaded_by` | `text` | NOT NULL | Clerk user ID of uploader |
| `uploaded_at` | `timestamptz` | NOT NULL, DEFAULT now() | |
| `is_current` | `boolean` | NOT NULL, DEFAULT true | false when superseded by a re-upload |

---

## Entity 3 — BookingAuditLog

Permanent, unalterable record of every status change. No UPDATE or DELETE path.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `booking_id` | `uuid` | NOT NULL, FK → bookings.id | |
| `actor_type` | `audit_actor_type` | NOT NULL | enum: 'customer', 'admin', 'system' |
| `actor_id` | `text` | | Clerk user ID or 'system'; null for system |
| `previous_status` | `booking_status` | NOT NULL | |
| `new_status` | `booking_status` | NOT NULL | |
| `reason` | `text` | | Rejection reason, cancellation reason, etc. |
| `extra` | `jsonb` | | Flexible extra context (e.g. file name, reference) |
| `occurred_at` | `timestamptz` | NOT NULL, DEFAULT now() | |

---

## Entity 4 — RefundRecord

One per refundable cancellation. No automated refund is ever initiated.

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `booking_id` | `uuid` | UNIQUE, NOT NULL, FK → bookings.id | One refund per booking |
| `customer_id` | `text` | NOT NULL | Clerk user ID |
| `customer_instapay_phone` | `text` | NOT NULL | Customer's refund destination |
| `amount_egp` | `numeric(10,2)` | NOT NULL, DEFAULT 200.00 | Always 200 EGP |
| `status` | `refund_status` | NOT NULL, DEFAULT 'pending' | enum: 'pending', 'completed' |
| `completed_by` | `text` | | Clerk admin ID who marked complete |
| `instapay_reference` | `text` | | Transfer reference entered by admin |
| `completed_at` | `timestamptz` | | |
| `created_at` | `timestamptz` | NOT NULL, DEFAULT now() | |

---

## Entity 5 — NotificationLog

One record per email attempt (sent or failed).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `booking_id` | `uuid` | NOT NULL, FK → bookings.id | |
| `notification_type` | `notification_type` | NOT NULL | enum below |
| `recipient_email` | `text` | NOT NULL | |
| `subject` | `text` | NOT NULL | |
| `status` | `notification_status` | NOT NULL | enum: 'sent', 'failed', 'rate_limited' |
| `provider_message_id` | `text` | | Resend message ID on success |
| `error_message` | `text` | | Error text on failure |
| `attempted_at` | `timestamptz` | NOT NULL, DEFAULT now() | |

**notification_type enum**:
`'admin_proof_uploaded'`, `'customer_confirmed'`, `'customer_rejected'`, `'customer_cancelled_refundable'`, `'customer_cancelled_forfeited'`

---

## Entity 6 — StudioSettings

Key-value store for studio-specific configuration (InstaPay details, etc.).

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | `uuid` | PK | |
| `studio_id` | `uuid` | NOT NULL, FK → studios.id | |
| `key` | `text` | NOT NULL | |
| `value` | `text` | NOT NULL | |
| UNIQUE | | `(studio_id, key)` | |

**Required keys** (seeded with placeholder values):
- `instapay_handle` — e.g. "@lakta.studio"
- `instapay_account_holder` — e.g. "Lakta Media Production"
- `instapay_mobile` — e.g. "01XXXXXXXXX"
- `instapay_qr_storage_path` — Supabase Storage path (public bucket for QR)

---

## Enums (new)

```sql
CREATE TYPE audit_actor_type AS ENUM ('customer', 'admin', 'system');

CREATE TYPE refund_status AS ENUM ('pending', 'completed');

CREATE TYPE notification_type AS ENUM (
  'admin_proof_uploaded',
  'customer_confirmed',
  'customer_rejected',
  'customer_cancelled_refundable',
  'customer_cancelled_forfeited'
);

CREATE TYPE notification_status AS ENUM ('sent', 'failed', 'rate_limited');
```

---

## Booking Status Transitions (complete lifecycle)

```
(slot available)
       │
       │ customer reserves (createBooking Server Action)
       ▼
 awaiting_payment ──── expires_at + 60s grace passes → expired (cron, actor: system)
       │
       │ customer uploads valid proof (uploadProof Server Action)
       ▼
 proof_uploaded ──── NEVER expires automatically
       │
       ├──── admin confirms ──────────────────────────► confirmed
       │                                                     │
       └──── admin rejects (reason required) ─────────► awaiting_payment (new expires_at = now + 12h)
                                                             │
                                                 (cycle: re-upload → proof_uploaded → ...)
                                                             │
                                                       expires → expired

 confirmed ──── within free window + session not started ──► cancelled_refundable (refund record created)
         └───── after free window OR session started ────────► cancelled_forfeited
```

**Rules on transitions**:
- `confirmed → expired`: NEVER (FR-027)
- `proof_uploaded → expired`: NEVER (FR-015)
- Cancellation only from `confirmed` and only before session start (FR-028)
- Every transition creates a `booking_audit_logs` row (FR-025)

---

## Free Cancellation Window Calculation

```
freeDeadline = MIN(
  confirmed_at + 24 hours,
  slot_start_utc − 24 hours
)

if freeDeadline <= confirmed_at:
  no free window (booking confirmed < 48h before session)
  → customer is told at confirmation time

cancellation time <= freeDeadline → cancelled_refundable
cancellation time > freeDeadline → cancelled_forfeited
cancellation time >= slot_start_utc → REFUSED (session started)
```

---

## Validation Rules Summary

| Rule | Enforced where |
|---|---|
| `expires_at = created_at + 12h` | DB CHECK constraint + Server Action |
| `deposit_amount_egp = 200.00` | DB DEFAULT + Server Action (never trusted from client) |
| One `awaiting_payment` booking per customer | Partial unique index |
| `reference_code` unique | UNIQUE constraint + retry on collision |
| File content is JPEG/PNG/WEBP, ≤ 10 MB | Server Action (`file-type` magic bytes check) |
| Upload only while `awaiting_payment` + within grace | Server Action conditional check |
| Admin confirm/reject only while `proof_uploaded` | Conditional UPDATE (0 rows = already processed) |
| Cancel only while `confirmed` and before session start | Server Action + conditional UPDATE |
| Free-cancellation window calculation | Server Action only (never client-side) |
| Admin role check on every admin action | Clerk metadata check in Server Action |
| Signed URL expiry = 15 minutes | Supabase `createSignedUrl(path, 900)` |
| No UPDATE/DELETE on audit logs | RLS policy (no UPDATE/DELETE policy defined) |
