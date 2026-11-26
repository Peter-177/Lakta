-- Feature 005: Cancellation & Refund Policy Schema
-- Depends on: 002_booking_lifecycle.sql

-- free_cancellation_deadline_utc: set at confirmation time by confirmBooking (T504)
-- NULL = no free window (booking confirmed too close to slot_start_utc)
ALTER TABLE bookings
  ADD COLUMN free_cancellation_deadline_utc timestamptz;

-- Ensure single pending refund per booking
-- (refund_records table created in 002; this adds the uniqueness constraint)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE indexname = 'idx_one_pending_refund_per_booking'
  ) THEN
    CREATE UNIQUE INDEX idx_one_pending_refund_per_booking
      ON refund_records (booking_id)
      WHERE status = 'pending';
  END IF;
END$$;
