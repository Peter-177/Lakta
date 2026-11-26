-- Migration 012: emails about top-ups
-- Depends on: 011. Rollback: ../rollbacks/012_wallet_notifications_rollback.sql
-- AI-authored (Claude Code), feature 009.

-- A new enum value can be used only after it is committed, so nothing below uses these.
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'admin_topup_requested';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'customer_topup_approved';
ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'customer_topup_rejected';

BEGIN;

-- An email record belongs to a booking or to a top-up request.
ALTER TABLE notification_logs
  ALTER COLUMN booking_id DROP NOT NULL,
  ADD COLUMN topup_id uuid REFERENCES wallet_topups (id),
  ADD CONSTRAINT chk_notification_subject CHECK (num_nonnulls(booking_id, topup_id) = 1);

CREATE INDEX idx_notification_logs_topup ON notification_logs (topup_id)
  WHERE topup_id IS NOT NULL;

COMMIT;
