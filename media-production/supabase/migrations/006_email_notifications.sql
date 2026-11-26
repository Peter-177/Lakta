-- Feature 006: Email Notifications (Resend) Schema
-- Depends on: 002_booking_lifecycle.sql

-- customer_locale: needed to send bilingual emails
ALTER TABLE bookings
  ADD COLUMN customer_locale text NOT NULL DEFAULT 'ar'
  CHECK (customer_locale IN ('ar', 'en'));

-- Enhance notification_logs with retry support
ALTER TABLE notification_logs
  ADD COLUMN resend_email_id text,
  ADD COLUMN attempt_number integer NOT NULL DEFAULT 1,
  ADD COLUMN is_retry_eligible boolean NOT NULL DEFAULT false,
  ADD COLUMN next_retry_at timestamptz,
  ADD COLUMN parent_id uuid REFERENCES notification_logs(id);

-- Index for retry cron: eligible rows with a due next_retry_at
CREATE INDEX idx_notification_logs_retry
  ON notification_logs (next_retry_at)
  WHERE status = 'failed_rate_limited'
    AND is_retry_eligible = true
    AND attempt_number < 4;
