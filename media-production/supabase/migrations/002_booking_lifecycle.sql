-- Migration 002: Booking Lifecycle
-- Extends 001 schema; depends on studios, studio_schedules, bookings tables existing.

-- ---------------------------------------------------------------------------
-- Extend bookings with lifecycle columns
-- ---------------------------------------------------------------------------

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS reference_code text UNIQUE NOT NULL
      DEFAULT 'LK-' || upper(substring(gen_random_uuid()::text, 1, 6)),
  ADD COLUMN IF NOT EXISTS customer_name text,
  ADD COLUMN IF NOT EXISTS customer_email text,
  ADD COLUMN IF NOT EXISTS customer_phone text,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmed_by text,
  ADD COLUMN IF NOT EXISTS rejection_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_rejection_reason text,
  ADD COLUMN IF NOT EXISTS last_rejection_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by text,
  ADD COLUMN IF NOT EXISTS cancellation_reason text;

-- expires_at must be in the future relative to created_at
ALTER TABLE bookings
  ADD CONSTRAINT chk_expires_at CHECK (
    expires_at IS NULL OR expires_at > created_at
  );

-- ---------------------------------------------------------------------------
-- payment_proofs
-- ---------------------------------------------------------------------------

CREATE TABLE payment_proofs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  file_size_bytes integer NOT NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  uploaded_by text NOT NULL,
  is_current boolean NOT NULL DEFAULT true
);

CREATE INDEX idx_payment_proofs_booking ON payment_proofs (booking_id);

-- ---------------------------------------------------------------------------
-- One active booking per customer per studio at a time (anti-hoarding)
-- ---------------------------------------------------------------------------

CREATE UNIQUE INDEX idx_one_active_booking_per_customer
  ON bookings (studio_id, customer_id)
  WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');

-- ---------------------------------------------------------------------------
-- booking_audit_logs
-- ---------------------------------------------------------------------------

CREATE TYPE audit_actor_type AS ENUM ('customer', 'admin', 'system');

CREATE TABLE booking_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id),
  actor_type audit_actor_type NOT NULL,
  actor_id text,
  action text NOT NULL,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_booking ON booking_audit_logs (booking_id);

-- ---------------------------------------------------------------------------
-- refund_records
-- ---------------------------------------------------------------------------

CREATE TYPE refund_status AS ENUM ('pending', 'processing', 'completed', 'cancelled');

CREATE TABLE refund_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id),
  amount_egp integer NOT NULL DEFAULT 200,
  status refund_status NOT NULL DEFAULT 'pending',
  instapay_destination text,
  admin_reference text,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_refund_records_booking ON refund_records (booking_id);

-- ---------------------------------------------------------------------------
-- notification_logs
-- ---------------------------------------------------------------------------

CREATE TYPE notification_type AS ENUM (
  'admin_proof_uploaded', 'customer_confirmed', 'customer_rejected',
  'customer_cancelled_refundable', 'customer_cancelled_forfeited'
);

CREATE TYPE notification_status AS ENUM ('pending', 'sent', 'failed', 'failed_rate_limited');

CREATE TABLE notification_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id),
  notification_type notification_type NOT NULL,
  status notification_status NOT NULL DEFAULT 'pending',
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

CREATE INDEX idx_notification_logs_booking ON notification_logs (booking_id);

-- ---------------------------------------------------------------------------
-- studio_settings
-- ---------------------------------------------------------------------------

CREATE TABLE studio_settings (
  studio_id uuid PRIMARY KEY REFERENCES studios(id),
  booking_hold_minutes integer NOT NULL DEFAULT 30,
  max_rejections integer NOT NULL DEFAULT 3,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Back-fill settings row for every existing studio
INSERT INTO studio_settings (studio_id)
SELECT id FROM studios
ON CONFLICT (studio_id) DO NOTHING;
