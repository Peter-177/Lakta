-- Database contract for 001-slot-scheduling-availability
-- All DDL here is authoritative; migrations must implement this exactly.
-- See data-model.md for entity field descriptions.

-- ---------------------------------------------------------------------------
-- Enum
-- ---------------------------------------------------------------------------

CREATE TYPE booking_status AS ENUM (
  'awaiting_payment',
  'proof_uploaded',
  'confirmed',
  'expired',
  'cancelled_refundable',
  'cancelled_forfeited'
);

-- ---------------------------------------------------------------------------
-- studios
-- ---------------------------------------------------------------------------

CREATE TABLE studios (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text        NOT NULL,
  timezone    text        NOT NULL DEFAULT 'Africa/Cairo',
  is_active   boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- studio_schedules
-- ---------------------------------------------------------------------------

CREATE TABLE studio_schedules (
  id                   uuid      PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id            uuid      NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  day_of_week          smallint  NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  is_closed            boolean   NOT NULL DEFAULT false,
  open_time_local      time      NOT NULL DEFAULT '08:00:00',
  last_slot_start_local time     NOT NULL DEFAULT '02:00:00',
  UNIQUE (studio_id, day_of_week)
);

-- ---------------------------------------------------------------------------
-- bookings
-- customer_id is text (NOT uuid) — Clerk user IDs are strings, not UUIDs.
-- Constitution constraint: "Clerk user IDs are strings, not UUIDs."
-- ---------------------------------------------------------------------------

CREATE TABLE bookings (
  id                  uuid           PRIMARY KEY DEFAULT gen_random_uuid(),
  studio_id           uuid           NOT NULL REFERENCES studios(id),
  customer_id         text           NOT NULL, -- Clerk user ID, e.g. "user_2abc..."
  operating_day_date  date           NOT NULL, -- Cairo calendar date of the operating day
  slot_start_utc      timestamptz    NOT NULL,
  slot_end_utc        timestamptz    NOT NULL,
  status              booking_status NOT NULL DEFAULT 'awaiting_payment',
  deposit_amount_egp  numeric(10,2)  NOT NULL DEFAULT 200.00,
  created_at          timestamptz    NOT NULL DEFAULT now(),
  updated_at          timestamptz    NOT NULL DEFAULT now(),

  -- slot_end must be exactly 2 hours after slot_start
  CONSTRAINT chk_slot_duration CHECK (slot_end_utc = slot_start_utc + interval '2 hours')
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

-- Anti-double-booking: at most one active booking per studio slot.
-- Inactive rows (expired, cancelled_*) are excluded so audit history is preserved.
-- Postgres error 23505 on conflict → Server Action returns SLOT_CONFLICT.
-- Satisfies Constitution Principle II and FR-006.
CREATE UNIQUE INDEX idx_unique_active_studio_slot
  ON bookings (studio_id, slot_start_utc)
  WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');

-- Covering index for availability range queries (FR-015, SC-002).
CREATE INDEX idx_bookings_active_range
  ON bookings (studio_id, slot_start_utc)
  WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');

-- Customer booking history
CREATE INDEX idx_bookings_customer
  ON bookings (customer_id, slot_start_utc DESC);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- Uses Clerk third-party auth JWT integration (not deprecated JWT template).
-- Constitution constraint: "RLS policies MUST use Supabase's third-party auth (JWT) integration."
-- ---------------------------------------------------------------------------

ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;

-- Customers can read their own bookings
CREATE POLICY "customers_read_own_bookings"
  ON bookings FOR SELECT
  USING (auth.jwt() ->> 'sub' = customer_id);

-- INSERT is performed by Server Actions using the service-role key (bypasses RLS).
-- Direct client inserts are not permitted.

-- ---------------------------------------------------------------------------
-- Seed data: studio_schedules (7 rows for the single studio)
-- Run after inserting the single studio row.
-- ---------------------------------------------------------------------------

-- INSERT INTO studio_schedules (studio_id, day_of_week, is_closed) VALUES
--   ('<studio_id>', 0, false),  -- Sunday
--   ('<studio_id>', 1, false),  -- Monday
--   ('<studio_id>', 2, false),  -- Tuesday
--   ('<studio_id>', 3, false),  -- Wednesday
--   ('<studio_id>', 4, false),  -- Thursday
--   ('<studio_id>', 5, true),   -- Friday (CLOSED)
--   ('<studio_id>', 6, false);  -- Saturday
