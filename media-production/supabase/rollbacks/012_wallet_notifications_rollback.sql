-- Rollback for 012_wallet_notifications.sql
-- Refused while any top-up email is recorded. The three new values stay in the
-- notification_type enum: Postgres cannot remove a value, and unused ones do nothing.

BEGIN;

DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM notification_logs WHERE topup_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Rollback refused: some email records belong to a top-up request.';
  END IF;
END
$guard$;

DROP INDEX idx_notification_logs_topup;
ALTER TABLE notification_logs
  DROP CONSTRAINT chk_notification_subject,
  DROP COLUMN topup_id,
  ALTER COLUMN booking_id SET NOT NULL;

COMMIT;
