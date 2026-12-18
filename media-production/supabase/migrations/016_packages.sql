-- Migration 016: packages, and booking an hours package
-- Depends on: 015. Rollback: ../rollbacks/016_packages_rollback.sql
-- AI-authored (Claude Code) at the owner's request of 2026-12-18 (a Principle I exception:
-- booking a package). Security review required before release.
--
-- The owner's decisions of 2026-12-18: packages are a service apart from the hourly booking
-- (100 EGP an hour stays). An hours package (normal or VIP, 1 to 30 hours) is booked like a
-- normal order: the customer picks all its hours on the calendar, then sends the WHOLE package
-- price by InstaPay (no deposit) and uploads the receipt. Sessions of one hour are allowed for
-- a package, and up to 30 hours in one order. Reels packages are listed here for their prices;
-- ordering them is not built yet.
--
-- Adds: the table `packages` (the prices the site shows; the database charges them),
-- `bookings.package_code`, `booking_sessions.is_package` (a package session may be one hour),
-- and the function booking_create_package. booking_create and
-- booking_pay_with_balance stay as 015 made them: a normal booking does not change.
-- The package price is stored in bookings.deposit_amount_egp, the amount sent by InstaPay, so
-- review, confirmation and cancellation work as for any receipt booking: a cancellation inside the
-- free-cancellation window gives the whole price back (as a refund the admin sends), a later one
-- keeps it.
-- The app holds the same list in src/lib/packages.ts: change both together.

BEGIN;

CREATE TABLE packages (
  code      text    PRIMARY KEY CHECK (code ~ '^[a-z0-9-]{1,40}$'),
  kind      text    NOT NULL CHECK (kind IN ('hours', 'reels')),
  tier      text    NOT NULL,
  quantity  integer NOT NULL CHECK (quantity BETWEEN 1 AND 30),
  price_egp integer NOT NULL CHECK (price_egp > 0),
  is_active boolean NOT NULL DEFAULT true
);
ALTER TABLE packages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON packages FROM PUBLIC, anon, authenticated;

INSERT INTO packages (code, kind, tier, quantity, price_egp) VALUES
  ('hours-normal-1', 'hours', 'normal', 1, 200),
  ('hours-normal-5', 'hours', 'normal', 5, 850),
  ('hours-normal-10', 'hours', 'normal', 10, 1500),
  ('hours-normal-20', 'hours', 'normal', 20, 2600),
  ('hours-normal-30', 'hours', 'normal', 30, 3600),
  ('hours-vip-1', 'hours', 'vip', 1, 250),
  ('hours-vip-5', 'hours', 'vip', 5, 1000),
  ('hours-vip-10', 'hours', 'vip', 10, 1800),
  ('hours-vip-20', 'hours', 'vip', 20, 3200),
  ('hours-vip-30', 'hours', 'vip', 30, 4200),
  ('reels-regular-1', 'reels', 'regular', 1, 400),
  ('reels-regular-2', 'reels', 'regular', 2, 700),
  ('reels-regular-5', 'reels', 'regular', 5, 1800),
  ('reels-viral-1', 'reels', 'viral', 1, 700),
  ('reels-viral-2', 'reels', 'viral', 2, 1300),
  ('reels-viral-5', 'reels', 'viral', 5, 2500);

ALTER TABLE bookings ADD COLUMN package_code text REFERENCES packages (code);

-- A package session may be one hour; every other session keeps the 2-hour minimum of 009.
ALTER TABLE booking_sessions ADD COLUMN is_package boolean NOT NULL DEFAULT false;
ALTER TABLE booking_sessions DROP CONSTRAINT chk_session_minimum;
ALTER TABLE booking_sessions ADD CONSTRAINT chk_session_minimum
  CHECK (is_package OR end_utc - start_utc >= interval '2 hours');

CREATE FUNCTION booking_create_package(
  p_studio_id      uuid,
  p_customer_id    text,
  p_hour_starts    timestamptz[],
  p_customer_name  text,
  p_customer_email text,
  p_customer_phone text,
  p_locale         text,
  p_package_code   text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  c_max_hours    constant integer := 30;   -- PACKAGE_MAX_HOURS
  v_package      packages%ROWTYPE;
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

  -- The price comes from this table only, never from the browser.
  SELECT * INTO v_package FROM packages
  WHERE code = p_package_code AND kind = 'hours' AND is_active;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PACKAGE_NOT_FOUND');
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
  IF cardinality(v_hours) <> v_package.quantity THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PACKAGE_HOURS_MISMATCH');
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

  -- A package may hold sessions of one hour: no 2-hour minimum here.

  IF p_customer_phone IS NULL OR p_customer_phone !~ '^\+?[0-9]{8,15}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'MISSING_PHONE');
  END IF;

  -- Serialise by customer, then by studio. Always in this order. The studio lock
  -- avoids deadlocks between orders that hold several sessions; the exclusion
  -- constraint remains the guarantee.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_customer_id, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_studio_id::text, 1));

  -- Release anything already overdue so it does not block this reservation. Only after
  -- the locks: a request that waits for a lock while it holds a changed row can be
  -- waited for by the one that has the lock (a deadlock).
  PERFORM booking_expire_overdue();

  SELECT id INTO v_existing FROM bookings
  WHERE customer_id = p_customer_id
    AND (status = 'awaiting_payment' OR (status = 'proof_uploaded' AND slot_end_utc > now()))
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'EXISTING_PENDING_BOOKING',
                              'existing_booking_id', v_existing);
  END IF;

  SELECT booking_hold_minutes INTO v_hold_minutes FROM studio_settings WHERE studio_id = p_studio_id;
  v_hold_minutes := COALESCE(v_hold_minutes, 720);

  -- The wait for the locks may have crossed the start, and now() stays at the time the
  -- request began. Read the clock again, as paying from the balance does (011).
  IF v_starts[1] <= clock_timestamp() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SLOT_IN_PAST');
  END IF;

  LOOP
    v_attempt := v_attempt + 1;
    -- A failure anywhere in this block saves neither the booking nor any session.
    BEGIN
      INSERT INTO bookings (
        studio_id, customer_id, operating_day_date, slot_start_utc, slot_end_utc,
        status, deposit_amount_egp, package_code, reference_code,
        customer_name, customer_email, customer_phone, customer_locale, expires_at
      ) VALUES (
        p_studio_id, p_customer_id, booking_operating_day(v_starts[1]),
        v_starts[1], v_ends[cardinality(v_ends)],
        'awaiting_payment', v_package.price_egp, v_package.code,
        'LK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
        p_customer_name, p_customer_email, p_customer_phone,
        CASE WHEN p_locale = 'en' THEN 'en' ELSE 'ar' END,
        now() + make_interval(mins => v_hold_minutes)
      )
      RETURNING * INTO v_booking;

      INSERT INTO booking_sessions (booking_id, studio_id, start_utc, end_utc, is_package)
      SELECT v_booking.id, p_studio_id, s.a, s.b, true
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

  INSERT INTO booking_audit_logs (booking_id, actor_type, actor_id, action, new_status, metadata)
  VALUES (v_booking.id, 'customer', p_customer_id, 'created', 'awaiting_payment',
          jsonb_build_object('package_code', v_package.code, 'price_egp', v_package.price_egp));

  RETURN jsonb_build_object(
    'ok', true,
    'booking_id', v_booking.id,
    'reference_code', v_booking.reference_code,
    'expires_at', v_booking.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION booking_create_package(uuid, text, timestamptz[], text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION booking_create_package(uuid, text, timestamptz[], text, text, text, text, text) TO service_role;

COMMIT;
