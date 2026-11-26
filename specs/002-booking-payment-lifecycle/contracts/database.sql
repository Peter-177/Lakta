-- Database contract for 002-booking-payment-lifecycle
-- Extends the schema from 001-slot-scheduling-availability.
-- Run 001 migrations first.

-- ---------------------------------------------------------------------------
-- New enums
-- ---------------------------------------------------------------------------

CREATE TYPE audit_actor_type AS ENUM ('customer', 'admin', 'system');

CREATE TYPE refund_status AS ENUM ('pending', 'completed');

CREATE TYPE notification_type AS ENUM (
  'admin_proof_uploaded',
  'customer_confirmed',
  'customer_rejected',
  'customer_cancelled_refundable',
  'customer_cancelled_forfeited'
);

CREATE TYPE notification_status AS ENUM ('sent', 'failed', 'rate_limited');

-- ---------------------------------------------------------------------------
-- Extend bookings (from 001)
-- ---------------------------------------------------------------------------

ALTER TABLE bookings
  ADD COLUMN reference_code          text        UNIQUE NOT NULL,
  ADD COLUMN customer_name           text        NOT NULL DEFAULT '',
  ADD COLUMN customer_email          text        NOT NULL DEFAULT '',
  ADD COLUMN customer_phone          text        NOT NULL DEFAULT '',
  ADD COLUMN expires_at              timestamptz NOT NULL,
  ADD COLUMN confirmed_at            timestamptz,
  ADD COLUMN confirmed_by            text,
  ADD COLUMN rejection_count         integer     NOT NULL DEFAULT 0,
  ADD COLUMN last_rejection_reason   text,
  ADD COLUMN last_rejection_at       timestamptz,
  ADD COLUMN cancelled_at            timestamptz,
  ADD COLUMN cancelled_by            text,
  ADD COLUMN cancellation_reason     text,
  ADD COLUMN free_cancellation_deadline timestamptz,
  ADD CONSTRAINT chk_expires_at CHECK (expires_at = created_at + INTERVAL '12 hours');

-- One awaiting_payment booking per customer at a time (hoarding prevention, Constitution II)
CREATE UNIQUE INDEX idx_one_active_booking_per_customer
  ON bookings (customer_id)
  WHERE status = 'awaiting_payment';

-- Performance index for expiry cron query
CREATE INDEX idx_bookings_expiry
  ON bookings (expires_at)
  WHERE status = 'awaiting_payment';

-- ---------------------------------------------------------------------------
-- payment_proofs
-- ---------------------------------------------------------------------------

CREATE TABLE payment_proofs (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id        uuid        NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  storage_path      text        NOT NULL,  -- Supabase Storage path (private bucket)
  original_filename text        NOT NULL,
  file_size_bytes   integer     NOT NULL,
  mime_type         text        NOT NULL,
  uploaded_by       text        NOT NULL,  -- Clerk user ID
  uploaded_at       timestamptz NOT NULL DEFAULT now(),
  is_current        boolean     NOT NULL DEFAULT true
);

CREATE INDEX idx_payment_proofs_booking ON payment_proofs (booking_id) WHERE is_current = true;

ALTER TABLE payment_proofs ENABLE ROW LEVEL SECURITY;
-- No customer-facing SELECT policy; admin access via service-role key only.

-- ---------------------------------------------------------------------------
-- booking_audit_logs (immutable — no UPDATE or DELETE path)
-- ---------------------------------------------------------------------------

CREATE TABLE booking_audit_logs (
  id               uuid              PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id       uuid              NOT NULL REFERENCES bookings(id),
  actor_type       audit_actor_type  NOT NULL,
  actor_id         text,
  previous_status  booking_status    NOT NULL,
  new_status       booking_status    NOT NULL,
  reason           text,
  extra            jsonb,
  occurred_at      timestamptz       NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_booking ON booking_audit_logs (booking_id, occurred_at DESC);

ALTER TABLE booking_audit_logs ENABLE ROW LEVEL SECURITY;
-- No RLS policies for UPDATE or DELETE — structurally immutable from application level.
-- INSERT via service-role key from Server Actions only.

-- ---------------------------------------------------------------------------
-- refund_records
-- ---------------------------------------------------------------------------

CREATE TABLE refund_records (
  id                       uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id               uuid          UNIQUE NOT NULL REFERENCES bookings(id),
  customer_id              text          NOT NULL,
  customer_instapay_phone  text          NOT NULL,
  amount_egp               numeric(10,2) NOT NULL DEFAULT 200.00,
  status                   refund_status NOT NULL DEFAULT 'pending',
  completed_by             text,
  instapay_reference       text,
  completed_at             timestamptz,
  created_at               timestamptz   NOT NULL DEFAULT now()
);

CREATE INDEX idx_refunds_pending ON refund_records (created_at) WHERE status = 'pending';

ALTER TABLE refund_records ENABLE ROW LEVEL SECURITY;
-- Service-role key access from Server Actions only.

-- ---------------------------------------------------------------------------
-- notification_logs
-- ---------------------------------------------------------------------------

CREATE TABLE notification_logs (
  id                  uuid                 PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id          uuid                 NOT NULL REFERENCES bookings(id),
  notification_type   notification_type    NOT NULL,
  recipient_email     text                 NOT NULL,
  subject             text                 NOT NULL,
  status              notification_status  NOT NULL,
  provider_message_id text,
  error_message       text,
  attempted_at        timestamptz          NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_booking ON notification_logs (booking_id, attempted_at DESC);
CREATE INDEX idx_notifications_retry ON notification_logs (attempted_at) WHERE status = 'rate_limited';

-- ---------------------------------------------------------------------------
-- studio_settings
-- ---------------------------------------------------------------------------

CREATE TABLE studio_settings (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id  uuid NOT NULL REFERENCES studios(id),
  key        text NOT NULL,
  value      text NOT NULL,
  UNIQUE (studio_id, key)
);

-- Seed data placeholder (run after inserting studio row):
-- INSERT INTO studio_settings (studio_id, key, value) VALUES
--   ('<studio_id>', 'instapay_handle',         '@lakta.studio-placeholder'),
--   ('<studio_id>', 'instapay_account_holder', 'Lakta Media Production'),
--   ('<studio_id>', 'instapay_mobile',         '010XXXXXXXXX'),
--   ('<studio_id>', 'instapay_qr_storage_path','public/instapay-qr.png');

-- ---------------------------------------------------------------------------
-- Vercel Cron job (documented here; not DDL)
-- Route Handler: GET /api/cron/expire-bookings
-- Authorization: CRON_SECRET header check (env var, never client-exposed)
-- Schedule: */5 * * * * (every 5 minutes)
-- Query run:
--   UPDATE bookings SET status = 'expired', updated_at = now()
--   WHERE status = 'awaiting_payment' AND expires_at + INTERVAL '60 seconds' < now()
--   RETURNING id, studio_id, slot_start_utc, customer_id;
-- Then: insert audit log entries, attempt notification (fire-and-forget).
-- ---------------------------------------------------------------------------
