-- Migration 010: match the email log to the email code (006)
-- Depends on: 007. Rollback: ../rollbacks/010_email_log_alignment_rollback.sql
-- AI-authored (Claude Code), feature 009.

BEGIN;

ALTER TABLE notification_logs
  ADD COLUMN recipient_email text        NOT NULL DEFAULT '',  -- empty when none was known
  ADD COLUMN subject         text        NOT NULL DEFAULT '',
  ADD COLUMN customer_locale text        NOT NULL DEFAULT 'ar'
    CHECK (customer_locale IN ('ar', 'en')),
  ADD COLUMN updated_at      timestamptz NOT NULL DEFAULT now();

-- The code records a rate-limited email as "failed" with is_retry_eligible, not with
-- the old "failed_rate_limited" status, so the retry index must look for that.
DROP INDEX idx_notification_logs_retry;
CREATE INDEX idx_notification_logs_retry
  ON notification_logs (next_retry_at)
  WHERE status = 'failed' AND is_retry_eligible = true;

COMMIT;
