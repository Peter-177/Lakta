-- Migration 013: one open order for each customer
-- Depends on: 009. Rollback: ../rollbacks/013_one_open_order_rollback.sql
-- AI-authored (Claude Code) under the Principle I exception for feature 009.
--
-- Security review T077, finding H1; the owner approved the rule on 2026-11-30.
-- A new order is refused while the customer has one waiting for payment, or one waiting
-- for review that still has a time ahead. An order under review whose times are all over
-- stops counting: after a session starts it cannot be rejected, and it never expires, so
-- counting it for ever could lock the customer out for good.
-- Before, uploading any picture moved the order to review, where it never expires, and
-- let the same customer take more hours at once.
--
-- booking_create is the function of 009 with that one condition changed. Paying from
-- the balance (011) takes the full price and is not limited by this.
--
-- No row changes. BEFORE running it:
--   1. Save the present function. This is the backup.
--      SELECT pg_get_functiondef('booking_create(uuid,text,timestamptz[],text,text,text,text)'::regprocedure);
--   2. Compare the BODY with booking_create in 009_hourly_multi_session.sql: in the saved
--      text, what is between the two $function$ marks; in 009, what is between the two
--      dollar-quote marks of that function. The lines above the body are always printed
--      in another form. If the bodies differ in anything but spacing, STOP and do not
--      run this file: the remote history does not match the files (T014), and running
--      it would overwrite a change made only there.

BEGIN;

CREATE OR REPLACE FUNCTION booking_create(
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
  WHERE customer_id = p_customer_id
    AND (status = 'awaiting_payment' OR (status = 'proof_uploaded' AND slot_end_utc > now()))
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

REVOKE ALL ON FUNCTION booking_create(uuid, text, timestamptz[], text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION booking_create(uuid, text, timestamptz[], text, text, text, text) TO service_role;

COMMIT;
