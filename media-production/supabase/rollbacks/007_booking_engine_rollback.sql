-- Rollback for 007_booking_engine.sql
-- Row level security is intentionally left enabled: disabling it would expose all data.
DROP FUNCTION IF EXISTS refund_complete(uuid, text, text);
DROP FUNCTION IF EXISTS booking_cancel(uuid, text, text, text, text);
DROP FUNCTION IF EXISTS booking_reject(uuid, text, uuid, text);
DROP FUNCTION IF EXISTS booking_confirm(uuid, text, uuid);
DROP FUNCTION IF EXISTS booking_submit_proof(uuid, text, text, text, text, integer);
DROP FUNCTION IF EXISTS booking_create(uuid, text, date, timestamptz, text, text, text, text);
DROP FUNCTION IF EXISTS booking_expire_overdue();
GRANT UPDATE, DELETE, TRUNCATE ON booking_audit_logs TO service_role;
DROP INDEX IF EXISTS idx_one_active_booking_per_customer;
ALTER TABLE notification_logs DROP COLUMN IF EXISTS first_attempt_at;
ALTER TABLE refund_records DROP COLUMN IF EXISTS completed_by;
ALTER TABLE booking_audit_logs DROP COLUMN IF EXISTS previous_status, DROP COLUMN IF EXISTS new_status;
ALTER TABLE studios DROP COLUMN IF EXISTS instapay_account_holder, DROP COLUMN IF EXISTS instapay_mobile;
ALTER TABLE studio_settings ALTER COLUMN booking_hold_minutes SET DEFAULT 30;
