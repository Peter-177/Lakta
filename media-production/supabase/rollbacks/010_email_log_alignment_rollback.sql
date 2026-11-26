-- Rollback for 010_email_log_alignment.sql
-- Drops the recorded recipient, subject, language and outcome time of every email.

BEGIN;

DROP INDEX idx_notification_logs_retry;
CREATE INDEX idx_notification_logs_retry
  ON notification_logs (next_retry_at)
  WHERE status = 'failed_rate_limited'
    AND is_retry_eligible = true
    AND attempt_number < 4;

ALTER TABLE notification_logs
  DROP COLUMN recipient_email,
  DROP COLUMN subject,
  DROP COLUMN customer_locale,
  DROP COLUMN updated_at;

COMMIT;
