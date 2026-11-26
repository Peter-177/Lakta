-- Rollback for migration 002_booking_lifecycle
-- Run BEFORE rolling back 001 (this depends on those tables).

DROP TABLE IF EXISTS studio_settings;
DROP TABLE IF EXISTS notification_logs;
DROP TABLE IF EXISTS refund_records;
DROP TABLE IF EXISTS booking_audit_logs;
DROP TABLE IF EXISTS payment_proofs;

DROP TYPE IF EXISTS notification_status;
DROP TYPE IF EXISTS notification_type;
DROP TYPE IF EXISTS refund_status;
DROP TYPE IF EXISTS audit_actor_type;

DROP INDEX IF EXISTS idx_one_active_booking_per_customer;

ALTER TABLE bookings
  DROP CONSTRAINT IF EXISTS chk_expires_at,
  DROP COLUMN IF EXISTS reference_code,
  DROP COLUMN IF EXISTS customer_name,
  DROP COLUMN IF EXISTS customer_email,
  DROP COLUMN IF EXISTS customer_phone,
  DROP COLUMN IF EXISTS expires_at,
  DROP COLUMN IF EXISTS confirmed_at,
  DROP COLUMN IF EXISTS confirmed_by,
  DROP COLUMN IF EXISTS rejection_count,
  DROP COLUMN IF EXISTS last_rejection_reason,
  DROP COLUMN IF EXISTS last_rejection_at,
  DROP COLUMN IF EXISTS cancelled_at,
  DROP COLUMN IF EXISTS cancelled_by,
  DROP COLUMN IF EXISTS cancellation_reason;
