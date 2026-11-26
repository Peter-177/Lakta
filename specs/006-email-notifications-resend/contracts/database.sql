-- Migration: 006-email-notifications-resend
-- Adds customer_locale to bookings; defines the complete notification_logs table.
-- Prerequisite: 001–005 migrations.

-- Step 1: customer_locale on bookings
ALTER TABLE bookings
  ADD COLUMN customer_locale text NOT NULL DEFAULT 'ar'
    CHECK (customer_locale IN ('ar', 'en'));

-- Step 2: notification_logs (complete definition)
CREATE TABLE notification_logs (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id           uuid REFERENCES notification_logs(id),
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
  customer_locale     text NOT NULL DEFAULT 'ar',
  status              text NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'sent', 'failed')),
  attempt_number      int NOT NULL DEFAULT 1
                        CHECK (attempt_number BETWEEN 1 AND 4),
  is_retry_eligible   boolean NOT NULL DEFAULT false,
  retry_count         int NOT NULL DEFAULT 0
                        CHECK (retry_count BETWEEN 0 AND 3),
  next_retry_at       timestamptz,
  resend_email_id     text,
  error_message       text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- Index for retry cron
CREATE INDEX idx_notification_logs_retry ON notification_logs (next_retry_at ASC)
  WHERE status = 'failed' AND is_retry_eligible = true;

-- Index for queries by booking
CREATE INDEX idx_notification_logs_booking ON notification_logs (booking_id, created_at DESC);

-- RLS: no UPDATE/DELETE allowed via anon or authenticated role.
-- Only service-role key (server-side) may UPDATE status.
-- INSERT via service-role only (called by Server Actions).

-- ============================================================
-- sendNotification flow (pseudo-SQL, executed by the utility)
-- ============================================================

/*
-- Step 1: INSERT pending record (inside booking transaction OR immediately after)
INSERT INTO notification_logs
  (booking_id, recipient_email, notification_type, subject, customer_locale,
   status, attempt_number, created_at, updated_at)
VALUES ($booking_id, $recipient, $type, $subject, $locale,
        'pending', 1, now(), now())
RETURNING id;

-- Step 2: Call resend.emails.send() [server-side, in detached Promise]

-- Step 3a: On success
UPDATE notification_logs
SET status = 'sent', resend_email_id = $id, updated_at = now()
WHERE id = $log_id;

-- Step 3b: On HTTP 429
UPDATE notification_logs
SET status = 'failed', is_retry_eligible = true,
    retry_count = 3, next_retry_at = now() + $retry_after_ms * interval '1 millisecond',
    error_message = $msg, updated_at = now()
WHERE id = $log_id;

-- Step 3c: On other failure
UPDATE notification_logs
SET status = 'failed', is_retry_eligible = false,
    error_message = $msg, updated_at = now()
WHERE id = $log_id;
*/

-- ============================================================
-- Retry cron query (finds eligible rows)
-- ============================================================

/*
SELECT nl.id, nl.booking_id, nl.notification_type, nl.recipient_email,
       nl.customer_locale, nl.subject, nl.attempt_number, nl.retry_count,
       nl.created_at
FROM notification_logs nl
WHERE nl.status = 'failed'
  AND nl.is_retry_eligible = true
  AND nl.next_retry_at <= now()
  AND nl.attempt_number < 4
  AND nl.created_at + INTERVAL '1 hour' > now()  -- within 1-hour window
  AND NOT EXISTS (
    -- Don't retry if a later attempt already succeeded
    SELECT 1 FROM notification_logs r
    WHERE r.parent_id = nl.id AND r.status = 'sent'
  )
ORDER BY nl.next_retry_at ASC
LIMIT 50;
*/

-- ============================================================
-- Rollback migration
-- ============================================================

/*
DROP INDEX IF EXISTS idx_notification_logs_retry;
DROP INDEX IF EXISTS idx_notification_logs_booking;
DROP TABLE IF EXISTS notification_logs;
ALTER TABLE bookings DROP COLUMN IF EXISTS customer_locale;
*/
