-- Migration 009: Hourly, multi-session orders (002 amendment of 2026-11-26)
-- Depends on: 007. Rollback: ../rollbacks/009_hourly_multi_session_rollback.sql
-- AI-authored (Claude Code) under the Principle I exception for feature 009.
--
-- Time is held by "booking_sessions": one row per continuous session. An exclusion
-- constraint refuses two active sessions of a studio that overlap, so double booking
-- is impossible whatever code writes the rows (Constitution Principle II).

BEGIN;

-- Supabase keeps extensions in the "extensions" schema; a plain server has none.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
    CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
  ELSE
    CREATE EXTENSION IF NOT EXISTS btree_gist;
  END IF;
END$$;

-- ---------------------------------------------------------------------------
-- The calendar: operating days run from 08:00 to 04:00 the next morning, Cairo
-- ---------------------------------------------------------------------------

-- Hours before 04:00 Cairo belong to the previous day (same rule as operatingDayOf()).
CREATE OR REPLACE FUNCTION booking_operating_day(p_start timestamptz)
RETURNS date
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT ((p_start AT TIME ZONE 'Africa/Cairo') - interval '4 hours')::date;
$$;

-- True when a one-hour slot starting at p_start is inside its operating day. Counting
-- real hours from opening time keeps the nights when the clocks change correct
-- (same result as generateHourSlots()).
CREATE OR REPLACE FUNCTION booking_hour_is_open(p_start timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT p_start >= opens
     AND p_start < closes
     AND mod(extract(epoch FROM p_start - opens), 3600) = 0
  FROM (
    SELECT (booking_operating_day(p_start) + time '08:00') AT TIME ZONE 'Africa/Cairo' AS opens,
           ((booking_operating_day(p_start) + 1) + time '04:00') AT TIME ZONE 'Africa/Cairo' AS closes
  ) AS day;
$$;

-- ---------------------------------------------------------------------------
-- Sessions
-- ---------------------------------------------------------------------------

-- Lets a session be tied to its booking AND that booking's studio.
ALTER TABLE bookings ADD CONSTRAINT bookings_id_studio_key UNIQUE (id, studio_id);

CREATE TABLE booking_sessions (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid        NOT NULL,
  studio_id  uuid        NOT NULL REFERENCES studios(id),
  start_utc  timestamptz NOT NULL,
  end_utc    timestamptz NOT NULL,
  is_active  boolean     NOT NULL DEFAULT true,
  CONSTRAINT booking_sessions_booking_fkey FOREIGN KEY (booking_id, studio_id)
    REFERENCES bookings (id, studio_id) ON DELETE CASCADE,
  CONSTRAINT chk_session_order CHECK (end_utc > start_utc),
  -- Cairo is a whole number of hours from UTC, so every session starts on a UTC hour.
  CONSTRAINT chk_session_whole_hours CHECK (
    mod(extract(epoch FROM start_utc), 3600) = 0
    AND mod(extract(epoch FROM end_utc), 3600) = 0
  ),
  CONSTRAINT chk_session_minimum CHECK (end_utc - start_utc >= interval '2 hours'),
  -- Start included, end excluded: back-to-back sessions are allowed.
  CONSTRAINT booking_sessions_no_overlap EXCLUDE USING gist (
    studio_id WITH =,
    tstzrange(start_utc, end_utc, '[)') WITH &&
  ) WHERE (is_active)
);

CREATE INDEX idx_booking_sessions_booking ON booking_sessions (booking_id);
CREATE INDEX idx_booking_sessions_studio_start ON booking_sessions (studio_id, start_utc)
  WHERE is_active;

ALTER TABLE booking_sessions ENABLE ROW LEVEL SECURITY;

-- is_active is never chosen by the caller: it always follows the booking status.
CREATE OR REPLACE FUNCTION booking_session_set_active()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.is_active := COALESCE(
    (SELECT status IN ('awaiting_payment', 'proof_uploaded', 'confirmed')
     FROM bookings WHERE id = NEW.booking_id),
    true);
  RETURN NEW;
END;
$$;

CREATE TRIGGER booking_sessions_set_active
  BEFORE INSERT OR UPDATE ON booking_sessions
  FOR EACH ROW EXECUTE FUNCTION booking_session_set_active();

CREATE OR REPLACE FUNCTION booking_sync_sessions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- The trigger above recalculates is_active from the new status.
  UPDATE booking_sessions SET is_active = is_active WHERE booking_id = NEW.id;
  RETURN NULL;
END;
$$;

CREATE TRIGGER bookings_sync_sessions
  AFTER UPDATE OF status ON bookings
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION booking_sync_sessions();

-- Every earlier booking held one continuous session.
INSERT INTO booking_sessions (booking_id, studio_id, start_utc, end_utc)
SELECT id, studio_id, slot_start_utc, slot_end_utc FROM bookings;

-- Replaced by booking_sessions_no_overlap, which compares whole ranges.
DROP INDEX idx_unique_active_studio_slot;

-- ---------------------------------------------------------------------------
-- Reserve one or more sessions as one unpaid order
-- slot_start_utc = first start, slot_end_utc = last end, deposit = 100 EGP per hour.
-- ---------------------------------------------------------------------------

DROP FUNCTION booking_create(uuid, text, date, timestamptz, text, text, text, text);

CREATE FUNCTION booking_create(
  p_studio_id      uuid,
  p_customer_id    text,
  p_hour_starts    timestamptz[],
  p_customer_name  text,
  p_customer_email text,
  p_customer_phone text,
  p_locale         text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  c_deposit_per_hour constant integer := 100;  -- HOURLY_DEPOSIT_EGP
  c_max_hours        constant integer := 20;   -- MAX_ORDER_HOURS
  v_hours        timestamptz[];
  v_hour         timestamptz;
  v_day          date;
  v_starts       timestamptz[];
  v_ends         timestamptz[];
  v_hold_minutes integer;
  v_existing     uuid;
  v_booking      bookings%ROWTYPE;
  v_constraint   text;
  v_attempt      integer := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM studios WHERE id = p_studio_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'STUDIO_NOT_FOUND');
  END IF;

  IF array_position(p_hour_starts, NULL) IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_SLOT_TIME');
  END IF;
  SELECT array_agg(DISTINCT h ORDER BY h) INTO v_hours FROM unnest(p_hour_starts) AS h;
  IF v_hours IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_SLOT_TIME');
  END IF;
  IF cardinality(v_hours) > c_max_hours THEN
    RETURN jsonb_build_object('ok', false, 'error', 'TOO_MANY_HOURS');
  END IF;

  FOREACH v_hour IN ARRAY v_hours LOOP
    v_day := booking_operating_day(v_hour);
    IF extract(dow FROM v_day) = 5 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'FRIDAY_CLOSED');
    END IF;
    -- The calendar offers 30 days ahead.
    IF NOT booking_hour_is_open(v_hour)
       OR v_day > (now() AT TIME ZONE 'Africa/Cairo')::date + 30
       OR EXISTS (
         SELECT 1 FROM studio_schedules
         WHERE studio_id = p_studio_id AND day_of_week = extract(dow FROM v_day) AND NOT is_active
       ) THEN
      RETURN jsonb_build_object('ok', false, 'error', 'INVALID_SLOT_TIME');
    END IF;
    IF v_hour <= now() THEN
      RETURN jsonb_build_object('ok', false, 'error', 'SLOT_IN_PAST');
    END IF;
  END LOOP;

  -- Join back-to-back hours into sessions: they share (hour - position).
  SELECT array_agg(first_hour ORDER BY first_hour), array_agg(last_hour + interval '1 hour' ORDER BY first_hour)
  INTO v_starts, v_ends
  FROM (
    SELECT min(h) AS first_hour, max(h) AS last_hour
    FROM (
      SELECT h, h - (row_number() OVER (ORDER BY h)) * interval '1 hour' AS run
      FROM unnest(v_hours) AS h
    ) AS numbered
    GROUP BY run
  ) AS sessions;

  IF EXISTS (SELECT 1 FROM unnest(v_starts, v_ends) AS s(a, b) WHERE b - a < interval '2 hours') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SESSION_TOO_SHORT');
  END IF;

  IF p_customer_phone IS NULL OR p_customer_phone !~ '^\+?[0-9]{8,15}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'MISSING_PHONE');
  END IF;

  -- Release anything already overdue so it does not block this reservation.
  PERFORM booking_expire_overdue();

  -- Serialise by customer, then by studio. Always in this order. The studio lock
  -- avoids deadlocks between orders that hold several sessions; the exclusion
  -- constraint remains the guarantee.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_customer_id, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_studio_id::text, 1));

  SELECT id INTO v_existing FROM bookings
  WHERE customer_id = p_customer_id AND status = 'awaiting_payment'
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'EXISTING_PENDING_BOOKING',
                              'existing_booking_id', v_existing);
  END IF;

  SELECT booking_hold_minutes INTO v_hold_minutes FROM studio_settings WHERE studio_id = p_studio_id;
  v_hold_minutes := COALESCE(v_hold_minutes, 720);

  LOOP
    v_attempt := v_attempt + 1;
    -- A failure anywhere in this block saves neither the booking nor any session.
    BEGIN
      INSERT INTO bookings (
        studio_id, customer_id, operating_day_date, slot_start_utc, slot_end_utc,
        status, deposit_amount_egp, reference_code,
        customer_name, customer_email, customer_phone, customer_locale, expires_at
      ) VALUES (
        p_studio_id, p_customer_id, booking_operating_day(v_starts[1]),
        v_starts[1], v_ends[cardinality(v_ends)],
        'awaiting_payment', cardinality(v_hours) * c_deposit_per_hour,
        'LK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
        p_customer_name, p_customer_email, p_customer_phone,
        CASE WHEN p_locale = 'en' THEN 'en' ELSE 'ar' END,
        now() + make_interval(mins => v_hold_minutes)
      )
      RETURNING * INTO v_booking;

      INSERT INTO booking_sessions (booking_id, studio_id, start_utc, end_utc)
      SELECT v_booking.id, p_studio_id, s.a, s.b
      FROM unnest(v_starts, v_ends) AS s(a, b)
      ORDER BY s.a;
      EXIT;
    EXCEPTION
      WHEN exclusion_violation THEN
        RETURN jsonb_build_object('ok', false, 'error', 'SLOT_CONFLICT');
      WHEN unique_violation THEN
        GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
        IF v_constraint = 'idx_one_active_booking_per_customer' THEN
          RETURN jsonb_build_object('ok', false, 'error', 'EXISTING_PENDING_BOOKING');
        END IF;
        -- Reference code collision: generate another.
        IF v_attempt >= 5 THEN RAISE; END IF;
    END;
  END LOOP;

  INSERT INTO booking_audit_logs (booking_id, actor_type, actor_id, action, new_status)
  VALUES (v_booking.id, 'customer', p_customer_id, 'created', 'awaiting_payment');

  RETURN jsonb_build_object(
    'ok', true,
    'booking_id', v_booking.id,
    'reference_code', v_booking.reference_code,
    'expires_at', v_booking.expires_at
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- Server only
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION booking_create(uuid, text, timestamptz[], text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_operating_day(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_hour_is_open(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_session_set_active() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_sync_sessions() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION booking_create(uuid, text, timestamptz[], text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION booking_operating_day(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION booking_hour_is_open(timestamptz) TO service_role;

COMMIT;
