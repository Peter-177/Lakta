-- Migration: 004-admin-dashboard-review
-- Adds current_proof_id to bookings and a composite index for dashboard queries.
-- Prerequisite: 001, 002, 003 migrations.

-- Step 1: Add current_proof_id column to bookings
ALTER TABLE bookings
  ADD COLUMN current_proof_id uuid REFERENCES payment_proofs(id);

-- Step 2: Composite index for status-based dashboard queries and queue display
CREATE INDEX idx_bookings_status_slot_start
  ON bookings (status, slot_start_utc DESC);

-- Note: The auto-expiry cron uses idx_bookings_expiry from 002.
-- The queue query (WHERE status = 'proof_uploaded' ORDER BY proof upload time)
-- is served by idx_bookings_status_slot_start.

-- ============================================================
-- Auto-expiry cron SQL (runs in /api/cron/expire-bookings)
-- Defined in 002; extended here to also write audit logs.
-- ============================================================

-- Per-booking atomic expiry + audit (run in a loop for each candidate ID):
/*
WITH expired AS (
  UPDATE bookings
  SET status = 'expired', updated_at = now()
  WHERE id = $1
    AND status = 'awaiting_payment'
    AND expires_at + INTERVAL '60 seconds' < now()
  RETURNING id
)
INSERT INTO booking_audit_logs
  (booking_id, actor_type, actor_id, from_status, to_status, created_at)
SELECT id, 'system_cron', 'system', 'awaiting_payment', 'expired', now()
FROM expired;
*/

-- ============================================================
-- confirmBooking transaction
-- ============================================================

/*
BEGIN;

WITH confirmed AS (
  UPDATE bookings
  SET status = 'confirmed',
      confirmed_at = now(),
      confirmed_by = $admin_clerk_id,
      updated_at = now()
  WHERE id = $booking_id
    AND status = 'proof_uploaded'
    AND current_proof_id = $current_proof_id
  RETURNING id, 'proof_uploaded'::text AS from_status
)
INSERT INTO booking_audit_logs
  (booking_id, actor_type, actor_id, from_status, to_status, reason, created_at)
SELECT id, 'admin', $admin_clerk_id, from_status, 'confirmed', null, now()
FROM confirmed;

-- If affected rows = 0: ROLLBACK and return CONFLICT to caller.
COMMIT;
*/

-- ============================================================
-- rejectBooking transaction
-- ============================================================

/*
BEGIN;

WITH rejected AS (
  UPDATE bookings
  SET status = 'awaiting_payment',
      expires_at = now() + INTERVAL '12 hours',
      last_rejection_reason = $reason,
      rejection_count = rejection_count + 1,
      current_proof_id = null,
      updated_at = now()
  WHERE id = $booking_id
    AND status = 'proof_uploaded'
    AND current_proof_id = $current_proof_id
  RETURNING id, 'proof_uploaded'::text AS from_status
)
INSERT INTO booking_audit_logs
  (booking_id, actor_type, actor_id, from_status, to_status, reason, created_at)
SELECT id, 'admin', $admin_clerk_id, from_status, 'awaiting_payment', $reason, now()
FROM rejected;

-- If affected rows = 0: ROLLBACK and return CONFLICT to caller.
COMMIT;
*/

-- ============================================================
-- Rollback migration
-- ============================================================

/*
DROP INDEX IF EXISTS idx_bookings_status_slot_start;
ALTER TABLE bookings DROP COLUMN IF EXISTS current_proof_id;
*/
