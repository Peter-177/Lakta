-- Feature 003: Payment Proof Storage Schema
-- Depends on: 002_booking_lifecycle.sql

-- Add current_proof_id FK (points to most recent proof for a booking)
ALTER TABLE bookings
  ADD COLUMN current_proof_id uuid REFERENCES payment_proofs(id) ON DELETE SET NULL;

-- Index for admin queue: bookings awaiting proof review sorted by slot time
CREATE INDEX idx_bookings_status_slot_start
  ON bookings (status, slot_start_utc)
  WHERE status = 'proof_uploaded';

-- Private storage bucket for payment proofs
-- Bucket must NEVER be public (Constitution security rule)
INSERT INTO storage.buckets (id, name, public)
VALUES ('payment-proofs', 'payment-proofs', false)
ON CONFLICT (id) DO NOTHING;

-- RLS: authenticated users can upload only to their own path prefix
CREATE POLICY "customers_upload_own_proofs"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'payment-proofs'
    AND (storage.foldername(name))[1] IN (
      SELECT id::text FROM bookings WHERE customer_id = auth.uid()::text
    )
  );

-- RLS: authenticated users can read only their own proof objects
CREATE POLICY "customers_read_own_proofs"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND (storage.foldername(name))[1] IN (
      SELECT id::text FROM bookings WHERE customer_id = auth.uid()::text
    )
  );
