-- Migration: 005-cancellation-refund-policy
-- New cancellation columns on bookings; complete refund_records table definition.
-- Prerequisite: 001, 002, 003, 004 migrations.

-- Step 1: New columns on bookings
ALTER TABLE bookings
  ADD COLUMN cancelled_at                    timestamptz,
  ADD COLUMN cancelled_by_clerk_id           text,
  ADD COLUMN cancellation_reason             text,
  ADD COLUMN free_cancellation_deadline_utc  timestamptz;

-- Step 2: refund_records table
CREATE TABLE refund_records (
  id                            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id                    uuid NOT NULL REFERENCES bookings(id),
  customer_id                   text NOT NULL,
  booking_reference_code        text NOT NULL,
  amount_egp                    numeric(10,2) NOT NULL DEFAULT 200.00,
  customer_instapay_destination text NOT NULL,
  customer_phone                text NOT NULL,
  status                        text NOT NULL DEFAULT 'pending'
                                  CHECK (status IN ('pending', 'completed')),
  refunded_by_admin_id          text,
  instapay_reference            text,
  refunded_at                   timestamptz,
  created_at                    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT uq_refund_per_booking UNIQUE (booking_id)
);

-- Index for admin pending-refunds list
CREATE INDEX idx_refund_records_pending ON refund_records (created_at ASC)
  WHERE status = 'pending';

-- RLS: immutable once inserted (no UPDATE/DELETE via anon or authenticated role)
-- Only the service-role key (server-side) may update status to 'completed'.

-- ============================================================
-- cancelBooking transaction
-- ============================================================

/*
BEGIN;

-- Step a: Update booking status (optimistic concurrency)
WITH cancelled AS (
  UPDATE bookings
  SET status = $new_status,
      cancelled_at = now(),
      cancelled_by_clerk_id = $customer_id,
      cancellation_reason = $reason,
      free_cancellation_deadline_utc = $computed_deadline,
      updated_at = now()
  WHERE id = $booking_id
    AND status = 'confirmed'
    AND customer_id = $customer_id
  RETURNING id, $old_status AS from_status
)

-- Step b: Audit log (always, within same transaction)
INSERT INTO booking_audit_logs
  (booking_id, actor_type, actor_id, from_status, to_status, reason, created_at)
SELECT id, 'customer', $customer_id, from_status, $new_status, $reason, now()
FROM cancelled;

-- Step c: Refund record (only for cancelled_refundable)
-- (Include only when $new_status = 'cancelled_refundable')
INSERT INTO refund_records
  (booking_id, customer_id, booking_reference_code,
   amount_egp, customer_instapay_destination, customer_phone, status, created_at)
VALUES
  ($booking_id, $customer_id, $reference_code,
   200.00, $instapay_destination, $customer_phone, 'pending', now());

-- If cancelled CTE returned 0 rows: ROLLBACK, return CONFLICT to caller.
COMMIT;
*/

-- ============================================================
-- markRefundComplete
-- ============================================================

/*
UPDATE refund_records
SET status = 'completed',
    instapay_reference = $reference,
    refunded_by_admin_id = $admin_id,
    refunded_at = now()
WHERE id = $refund_id
  AND status = 'pending'
RETURNING id;
-- 0 rows = ALREADY_COMPLETED
*/

-- ============================================================
-- Rollback migration
-- ============================================================

/*
DROP INDEX IF EXISTS idx_refund_records_pending;
DROP TABLE IF EXISTS refund_records;
ALTER TABLE bookings
  DROP COLUMN IF EXISTS cancelled_at,
  DROP COLUMN IF EXISTS cancelled_by_clerk_id,
  DROP COLUMN IF EXISTS cancellation_reason,
  DROP COLUMN IF EXISTS free_cancellation_deadline_utc;
*/
