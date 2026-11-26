-- Migration 001: Slot Scheduling & Availability
-- Apply via: npx supabase db push  (or run in Supabase Studio SQL editor)
-- Rollback: 001_slot_scheduling_rollback.sql

-- ============================================================
-- booking_status enum
-- ============================================================
CREATE TYPE booking_status AS ENUM (
  'awaiting_payment',
  'proof_uploaded',
  'confirmed',
  'expired',
  'cancelled_refundable',
  'cancelled_forfeited'
);

-- ============================================================
-- studios
-- ============================================================
CREATE TABLE studios (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text        NOT NULL,
  timezone        text        NOT NULL DEFAULT 'Africa/Cairo',
  deposit_egp     integer     NOT NULL DEFAULT 200,
  instapay_destination text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- studio_schedules (operating days)
-- day_of_week: 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri (CLOSED), 6=Sat
-- open_time_cairo / close_time_cairo are Cairo wall-clock times
-- close_time_cairo '04:00' means the last slot ends at 04:00 the next day
-- ============================================================
CREATE TABLE studio_schedules (
  id               uuid    PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id        uuid    NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  day_of_week      integer NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  open_time_cairo  time    NOT NULL DEFAULT '08:00',
  close_time_cairo time    NOT NULL DEFAULT '04:00',
  is_active        boolean NOT NULL DEFAULT true,
  UNIQUE (studio_id, day_of_week)
);

-- ============================================================
-- bookings
-- customer_id is a Clerk user ID (text, NOT uuid — Constitution constraint)
-- ============================================================
CREATE TABLE bookings (
  id                 uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id          uuid           NOT NULL REFERENCES studios(id),
  customer_id        text           NOT NULL,
  operating_day_date date           NOT NULL,
  slot_start_utc     timestamptz    NOT NULL,
  slot_end_utc       timestamptz    NOT NULL,
  status             booking_status NOT NULL DEFAULT 'awaiting_payment',
  deposit_amount_egp numeric(10,2)  NOT NULL DEFAULT 200.00,
  created_at         timestamptz    NOT NULL DEFAULT now(),
  updated_at         timestamptz    NOT NULL DEFAULT now()
);

-- ============================================================
-- Indexes
-- ============================================================

-- Anti-double-booking: only one active booking per studio+slot (Principle II)
CREATE UNIQUE INDEX idx_unique_active_studio_slot
  ON bookings (studio_id, slot_start_utc)
  WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');

-- Query: active bookings in a time range (used by getAvailability)
CREATE INDEX idx_bookings_active_range
  ON bookings (studio_id, slot_start_utc)
  WHERE status NOT IN ('expired', 'cancelled_refundable', 'cancelled_forfeited');

-- Query: customer's bookings
CREATE INDEX idx_bookings_customer
  ON bookings (customer_id, created_at DESC);

-- Query: bookings by operating day
CREATE INDEX idx_bookings_operating_day
  ON bookings (studio_id, operating_day_date);

-- ============================================================
-- updated_at trigger
-- ============================================================
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER bookings_set_updated_at
  BEFORE UPDATE ON bookings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
