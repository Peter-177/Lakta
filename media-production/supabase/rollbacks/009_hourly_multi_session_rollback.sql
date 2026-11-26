-- Rollback for 009_hourly_multi_session.sql
-- Only possible while every booking is one 2-hour session: anything else cannot be
-- stored without the sessions table. After real hourly bookings, fix forward.
-- Row level security stays on. The btree_gist extension is left installed.

BEGIN;

DO $guard$
BEGIN
  IF EXISTS (
    SELECT 1 FROM booking_sessions
    GROUP BY booking_id
    HAVING count(*) > 1 OR bool_or(end_utc - start_utc <> interval '2 hours')
  ) THEN
    RAISE EXCEPTION 'Rollback refused: some bookings need the sessions table (more than one session, or not 2 hours long).';
  END IF;
END
$guard$;

DROP FUNCTION booking_create(uuid, text, timestamptz[], text, text, text, text);
DROP TRIGGER bookings_sync_sessions ON bookings;
DROP TABLE booking_sessions;
DROP FUNCTION booking_session_set_active();
DROP FUNCTION booking_sync_sessions();
DROP FUNCTION booking_hour_is_open(timestamptz);
DROP FUNCTION booking_operating_day(timestamptz);
ALTER TABLE bookings DROP CONSTRAINT bookings_id_studio_key;

CREATE UNIQUE INDEX idx_unique_active_studio_slot
  ON bookings (studio_id, slot_start_utc)
  WHERE status IN ('awaiting_payment', 'proof_uploaded', 'confirmed');

-- The 007 version of booking_create, unchanged.
CREATE OR REPLACE FUNCTION booking_create(
  p_studio_id      uuid,
  p_customer_id    text,
  p_operating_day  date,
  p_slot_start     timestamptz,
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
  v_deposit      integer;
  v_hold_minutes integer;
  v_existing     uuid;
  v_booking      bookings%ROWTYPE;
  v_constraint   text;
  v_attempt      integer := 0;
BEGIN
  IF EXTRACT(DOW FROM p_operating_day) = 5 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FRIDAY_CLOSED');
  END IF;

  SELECT deposit_egp INTO v_deposit FROM studios WHERE id = p_studio_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'STUDIO_NOT_FOUND');
  END IF;

  IF EXISTS (
    SELECT 1 FROM studio_schedules
    WHERE studio_id = p_studio_id
      AND day_of_week = EXTRACT(DOW FROM p_operating_day)
      AND NOT is_active
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_SLOT_TIME');
  END IF;

  -- The start must be one of the ten grid times of this operating day, in Cairo.
  -- 00:00 and 02:00 fall on the next calendar date.
  IF NOT EXISTS (
    SELECT 1
    FROM unnest(ARRAY['08:00','10:00','12:00','14:00','16:00',
                      '18:00','20:00','22:00','00:00','02:00']::time[]) AS t
    WHERE ((p_operating_day + CASE WHEN t < time '08:00' THEN 1 ELSE 0 END) + t)
          AT TIME ZONE 'Africa/Cairo' = p_slot_start
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_SLOT_TIME');
  END IF;

  IF p_slot_start <= now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SLOT_IN_PAST');
  END IF;

  -- The calendar offers 30 days ahead.
  IF p_operating_day > (now() AT TIME ZONE 'Africa/Cairo')::date + 30 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_SLOT_TIME');
  END IF;

  IF p_customer_phone IS NULL
     OR p_customer_phone !~ '^\+?[0-9]{8,15}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'MISSING_PHONE');
  END IF;

  -- Release anything already overdue so it does not block this reservation.
  PERFORM booking_expire_overdue();

  -- Serialise reservations by the same customer.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_customer_id, 0));

  SELECT id INTO v_existing FROM bookings
  WHERE customer_id = p_customer_id AND status = 'awaiting_payment'
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'EXISTING_PENDING_BOOKING',
                              'existing_booking_id', v_existing);
  END IF;

  SELECT booking_hold_minutes INTO v_hold_minutes
  FROM studio_settings WHERE studio_id = p_studio_id;
  v_hold_minutes := COALESCE(v_hold_minutes, 720);

  LOOP
    v_attempt := v_attempt + 1;
    BEGIN
      INSERT INTO bookings (
        studio_id, customer_id, operating_day_date, slot_start_utc, slot_end_utc,
        status, deposit_amount_egp, reference_code,
        customer_name, customer_email, customer_phone, customer_locale, expires_at
      ) VALUES (
        p_studio_id, p_customer_id, p_operating_day, p_slot_start,
        p_slot_start + interval '2 hours',
        'awaiting_payment', v_deposit,
        'LK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
        p_customer_name, p_customer_email, p_customer_phone,
        CASE WHEN p_locale = 'en' THEN 'en' ELSE 'ar' END,
        now() + make_interval(mins => v_hold_minutes)
      )
      RETURNING * INTO v_booking;
      EXIT;
    EXCEPTION WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
      IF v_constraint = 'idx_unique_active_studio_slot' THEN
        RETURN jsonb_build_object('ok', false, 'error', 'SLOT_CONFLICT');
      ELSIF v_constraint = 'idx_one_active_booking_per_customer' THEN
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

REVOKE ALL ON FUNCTION booking_create(uuid, text, date, timestamptz, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION booking_create(uuid, text, date, timestamptz, text, text, text, text) TO service_role;

COMMIT;
