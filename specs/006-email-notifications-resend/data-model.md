# Data Model: Resend Email Notification System

**Branch**: `006-email-notifications-resend` | **Phase**: 1 | **Date**: 2026-11-25

Builds on `002`–`005`. Two schema changes: `customer_locale` column on `bookings`;
`notification_logs` table (skeleton from `002`, completed here).

---

## Schema Change 1 — `bookings.customer_locale` (new column)

```sql
ALTER TABLE bookings
  ADD COLUMN customer_locale text NOT NULL DEFAULT 'ar'
    CHECK (customer_locale IN ('ar', 'en'));
```

| Column | Type | Notes |
|---|---|---|
| `customer_locale` | `text` | `'ar'` or `'en'`; set at booking creation; immutable after creation |

Used by: every customer-facing email, including retries. Retries use the locale saved at the
time of the original booking, not the customer's current locale preference.

---

## Schema Change 2 — `notification_logs` Table (complete definition)

```sql
CREATE TABLE notification_logs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id           uuid REFERENCES notification_logs(id), -- null for originals; original row id for retries
  booking_id          uuid NOT NULL REFERENCES bookings(id),
  recipient_email     text NOT NULL,
  notification_type   text NOT NULL
                        CHECK (notification_type IN (
                          'admin_proof_uploaded',
                          'customer_confirmed',
                          'customer_rejected',
                          'customer_cancelled_refundable',
                          'customer_cancelled_forfeited'
                        )),
  subject             text NOT NULL,
  customer_locale     text NOT NULL DEFAULT 'ar',   -- copied from bookings.customer_locale at send time
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'sent', 'failed')),
  attempt_number      int NOT NULL DEFAULT 1,       -- 1=original, 2–4=retries
  is_retry_eligible   boolean NOT NULL DEFAULT false, -- true only for HTTP 429
  retry_count         int NOT NULL DEFAULT 0,       -- remaining retries (starts at 3; decremented)
  next_retry_at       timestamptz,                  -- UTC; set when is_retry_eligible=true
  resend_email_id     text,                         -- returned by Resend on success
  error_message       text,                         -- on failure; no secrets included
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- Index for retry cron: eligible rows with time ready
CREATE INDEX idx_notification_logs_retry ON notification_logs (next_retry_at ASC)
  WHERE status = 'failed' AND is_retry_eligible = true;

-- Index for queries by booking
CREATE INDEX idx_notification_logs_booking ON notification_logs (booking_id, created_at DESC);
```

**Record lifecycle**:

```
1. INSERT status='pending' (inside booking transaction)
2. Resend call fires (detached, after transaction commits)
3a. Success → UPDATE status='sent', resend_email_id=..., updated_at=now()
3b. HTTP 429 → UPDATE status='failed', is_retry_eligible=true, retry_count=3,
                       next_retry_at=now()+Retry-After, error_message=..., updated_at=now()
3c. Other error → UPDATE status='failed', is_retry_eligible=false, error_message=..., updated_at=now()
4. (If 3b) Retry cron fires → INSERT new row: parent_id=original.id, attempt_number=original.attempt_number+1, status='pending', retry_count=remaining-1
5. Retry Resend call → same as 3a/3b/3c
   - 3a: also UPDATE original row is_retry_eligible=false (stop further retries)
   - 3b: if retry_count > 0, set next_retry_at and try again; else status='failed', is_retry_eligible=false
   - 3c: status='failed', is_retry_eligible=false
```

---

## Notification Types and Their Events

| `notification_type` | Trigger event | Recipient | Language |
|---|---|---|---|
| `admin_proof_uploaded` | `uploadPaymentProof` succeeds → `proof_uploaded` | `RESEND_ADMIN_EMAIL` | English |
| `customer_confirmed` | `confirmBooking` succeeds → `confirmed` | customer email | customer locale |
| `customer_rejected` | `rejectBooking` succeeds → `awaiting_payment` | customer email | customer locale |
| `customer_cancelled_refundable` | `cancelBooking` → `cancelled_refundable` | customer email | customer locale |
| `customer_cancelled_forfeited` | `cancelBooking` → `cancelled_forfeited` | customer email | customer locale |

---

## Email Content Requirements Summary

| Type | Subject | Required body content |
|---|---|---|
| `admin_proof_uploaded` | `[Lakta Media] New Payment Proof Uploaded - Booking #<ref>` | Customer name, phone, session date/time (Cairo), 200 EGP, admin review link |
| `customer_confirmed` | (localized) `Your booking is confirmed — #<ref>` | Booking ref, session date/time (Cairo), studio location + directions, preparation guidelines, free-cancellation summary (deadline or no-free-window notice) |
| `customer_rejected` | (localized) `Your booking needs a new receipt — #<ref>` | Booking ref, session date/time (Cairo), admin's reason (verbatim), re-upload deadline (Cairo), link to booking |
| `customer_cancelled_refundable` | (localized) `Your booking has been cancelled — Refund pending #<ref>` | Booking ref, session date/time (Cairo), "200 EGP within 24–48 hours to InstaPay account" |
| `customer_cancelled_forfeited` | (localized) `Your booking has been cancelled #<ref>` | Booking ref, session date/time (Cairo), deposit not returned |

**RTL note**: HTML emails in Arabic use `dir="rtl"` on the root `<html>` element. This is an
email-specific exception to Constitution Principle VII (which applies to web UI CSS). React Email
renders this correctly.

---

## Retry Guard Conditions

Before executing a retry attempt for a `customer_rejected` notification:

```sql
-- Check if the retry is still relevant
SELECT status FROM bookings WHERE id = $booking_id;
-- If status is NOT 'awaiting_payment' → cancel retry (booking no longer in rejection state)
-- Also check: SELECT COUNT(*) FROM payment_proofs WHERE booking_id=$id AND is_current=true AND uploaded_at > $original_created_at
-- If new proof exists → cancel retry (re-upload already happened)
```

For all other notification types: no staleness check needed. `confirmed`, `cancelled_refundable`,
and `cancelled_forfeited` are final states. `admin_proof_uploaded` retries for a fresh upload
are still valid regardless of subsequent booking state changes (the upload did happen).

---

## Environment Variables

| Variable | Usage | Secret? |
|---|---|---|
| `RESEND_API_KEY` | Resend SDK initialization | Yes — never `NEXT_PUBLIC_` |
| `RESEND_SENDER_EMAIL` | From address in all emails | No (dev: `onboarding@resend.dev`) |
| `RESEND_ADMIN_EMAIL` | Recipient for admin notifications | No |
| `NEXT_PUBLIC_SITE_URL` | Base URL for booking links in emails | No — used server-side to build links |

`RESEND_API_KEY` MUST NOT appear in browser bundles, source maps, emails, or notification
records (Constitution Principle VI, FR-015).

---

## Validation Rules

| Rule | Where enforced |
|---|---|
| INSERT pending record before Resend call | `sendNotification` utility |
| Resend call in detached Promise (never awaited by calling Server Action) | `sendNotification` |
| HTTP 429 → `is_retry_eligible=true`; others → false | Error classifier in `sendNotification` |
| Retry only within 1 hour of original attempt | Cron: `created_at + 1h > now()` check |
| Max 4 total attempts (1 + 3 retries) | Cron: `attempt_number < 4` check |
| Rejection retry stopped if booking no longer `awaiting_payment` | Cron staleness check |
| No duplicate send after `sent` exists for same parent | Cron idempotency check |
| Plain text rendering of user-entered content | React Email string children (auto-escaped) |
| Links do not contain tokens | Hardcoded URL patterns only |
| Credentials excluded from records | `error_message` scrubbed; no env vars logged |
