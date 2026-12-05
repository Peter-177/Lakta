-- Run by the owner in the Supabase SQL Editor: the whole file, in one paste. Written 2026-12-05.
--
-- It makes the database charge what the site will say: 100 EGP an hour, deposit 50.
-- Part 1 is migration 015 as it is. Part 2 sets the price of an hour. Both are in one
-- transaction: both happen, or neither. If anything is refused, send the message.
--
-- Checked read only on 2026-12-05: 013 and 014 are applied (their fingerprints), the
-- price is 200 and the deposit 100.
--
-- Taking it back, in this order (a price of 100 with a deposit of 100 would give nothing
-- back on a late cancellation): first
--   UPDATE studios SET hour_price_egp = 200 WHERE hour_price_egp = 100;
-- then run ../rollbacks/015_deposit_50_rollback.sql.

-- Migration 015: the deposit is 50 EGP for every hour (it was 100)
-- Depends on: 011, 013 and 014. Rollback: ../rollbacks/015_deposit_50_rollback.sql
-- AI-authored (Claude Code) under the Principle I exception the owner approved on
-- 2026-12-02 for this one number. Security review required before release.
--
-- The owner's decision of 2026-12-02: the deposit is 50 EGP for every hour booked, by
-- both ways of booking. booking_create (receipt) and booking_pay_with_balance (balance)
-- each hold the number as c_deposit_per_hour. This file replaces both as 014 made them,
-- changing those two lines and nothing else. The app holds the same number as
-- HOURLY_DEPOSIT_EGP in src/lib/booking/sessions.ts.
--
-- No row changes. A booking already made keeps the deposit stored on it (100 an hour),
-- so a late cancellation of one of them keeps what it was made with. The deposit is
-- also the part a late cancellation of a balance booking keeps (009 FR-020), so that
-- part is now 50 an hour as well.
-- Left as they are: studios.deposit_egp (an old column that nothing reads) and the
-- checks of 011 that an hour price is at least 100.
--
-- Run 013 and 014 first. This file stops, changing nothing, unless both functions are
-- exactly those of 014 (spacing aside), so it cannot overwrite a change made only on
-- this database, and cannot run twice by mistake.
--
-- BEFORE running it, save both functions. This is the backup.
--   SELECT pg_get_functiondef('booking_create(uuid,text,timestamptz[],text,text,text,text)'::regprocedure);
--   SELECT pg_get_functiondef('booking_pay_with_balance(uuid,text,timestamptz[],text,text,text,text,integer,uuid)'::regprocedure);
--
-- To take 014 or 013 back later, run the rollback of THIS file first: the rollback of
-- 014 puts back the functions of 013 and 011, with the old deposit, and would undo
-- this file without saying so.

BEGIN;

DO $guard$
DECLARE
  -- The two functions this file replaces, as 014 makes them.
  c_expected constant text[] := ARRAY[
    'booking_create(uuid,text,timestamptz[],text,text,text,text)', '3bca8a8f6581d609933e88c8ae38c40d',
    'booking_pay_with_balance(uuid,text,timestamptz[],text,text,text,text,integer,uuid)', '821b0b033af6aa5f03e07e300fd99a56'];
  v_found text;
BEGIN
  FOR i IN 1..2 LOOP
    SELECT md5(regexp_replace(prosrc, '\s+', '', 'g')) INTO v_found
    FROM pg_proc WHERE oid = to_regprocedure(c_expected[2 * i - 1]);
    IF v_found IS DISTINCT FROM c_expected[2 * i] THEN
      RAISE EXCEPTION 'Stopped, nothing changed: % is not the function this migration replaces. Run 013 and 014 first. If they are applied, either 015 already is, or the database differs from the files (T014).',
        c_expected[2 * i - 1];
    END IF;
  END LOOP;
END
$guard$;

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
  c_deposit_per_hour constant integer := 50;   -- HOURLY_DEPOSIT_EGP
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

CREATE OR REPLACE FUNCTION booking_pay_with_balance(
  p_studio_id      uuid,
  p_customer_id    text,
  p_hour_starts    timestamptz[],
  p_customer_name  text,
  p_customer_email text,
  p_customer_phone text,
  p_locale         text,
  p_expected_total integer,
  p_request_id     uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c_deposit_per_hour constant integer := 50;   -- HOURLY_DEPOSIT_EGP
  c_max_hours        constant integer := 20;   -- MAX_ORDER_HOURS
  v_hours      timestamptz[];
  v_hour       timestamptz;
  v_day        date;
  v_starts     timestamptz[];
  v_ends       timestamptz[];
  v_repeat     jsonb;
  v_price      integer;
  v_total      integer;
  v_balance    integer;
  v_now        timestamptz;
  v_booking    bookings%ROWTYPE;
  v_constraint text;
  v_attempt    integer := 0;
BEGIN
  IF p_request_id IS NULL OR COALESCE(btrim(p_customer_id), '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_REQUEST');
  END IF;

  SELECT array_agg(DISTINCT h ORDER BY h) INTO v_hours
  FROM unnest(p_hour_starts) AS h WHERE h IS NOT NULL;

  -- First, because by now the paid hours are taken and may even have passed.
  v_repeat := wallet_payment_repeat(p_request_id, p_customer_id, v_hours, p_expected_total);
  IF v_repeat IS NOT NULL THEN
    RETURN v_repeat;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM studios WHERE id = p_studio_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'STUDIO_NOT_FOUND');
  END IF;
  IF array_position(p_hour_starts, NULL) IS NOT NULL OR v_hours IS NULL THEN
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

  -- Same locks and order as booking_create: customer, then studio. The wallet is last.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_customer_id, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_studio_id::text, 1));

  -- A second copy of the request that waited here finds the first one's booking.
  v_repeat := wallet_payment_repeat(p_request_id, p_customer_id, v_hours, p_expected_total);
  IF v_repeat IS NOT NULL THEN
    RETURN v_repeat;
  END IF;

  -- Release anything already overdue so it does not block this booking. Only after
  -- the locks: a request that waits for a lock while it holds a changed row can be
  -- waited for by the one that has the lock (a deadlock).
  PERFORM booking_expire_overdue();

  -- The price is the database's. The customer's total is only compared with it.
  SELECT hour_price_egp INTO v_price FROM studios WHERE id = p_studio_id FOR SHARE;
  v_total := cardinality(v_hours) * v_price;
  IF p_expected_total IS DISTINCT FROM v_total THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PRICE_CHANGED', 'total_egp', v_total);
  END IF;

  SELECT balance_egp INTO v_balance FROM wallets WHERE customer_id = p_customer_id FOR UPDATE;
  v_balance := COALESCE(v_balance, 0);
  IF v_balance < v_total THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INSUFFICIENT_BALANCE',
                              'balance_egp', v_balance, 'total_egp', v_total);
  END IF;

  -- The payment time, read after any wait for a lock.
  v_now := clock_timestamp();
  IF v_starts[1] <= v_now THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SLOT_IN_PAST');
  END IF;

  LOOP
    v_attempt := v_attempt + 1;
    -- A failure anywhere in this block saves neither the booking nor any session.
    BEGIN
      INSERT INTO bookings (
        studio_id, customer_id, operating_day_date, slot_start_utc, slot_end_utc,
        status, deposit_amount_egp, reference_code,
        customer_name, customer_email, customer_phone, customer_locale,
        confirmed_at, free_cancellation_deadline_utc,
        payment_method, hour_price_egp, total_paid_egp, client_request_id
      ) VALUES (
        p_studio_id, p_customer_id, booking_operating_day(v_starts[1]),
        v_starts[1], v_ends[cardinality(v_ends)],
        'confirmed', cardinality(v_hours) * c_deposit_per_hour,
        'LK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
        p_customer_name, p_customer_email, p_customer_phone,
        CASE WHEN p_locale = 'en' THEN 'en' ELSE 'ar' END,
        v_now, booking_free_cancellation_deadline(v_now, v_starts[1]),
        'balance', v_price, v_total, p_request_id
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
        IF v_constraint = 'idx_bookings_client_request' THEN
          RETURN jsonb_build_object('ok', false, 'error', 'REQUEST_ALREADY_USED');
        END IF;
        -- Reference code collision: generate another.
        IF v_attempt >= 5 THEN RAISE; END IF;
    END;
  END LOOP;

  INSERT INTO wallet_entries (customer_id, type, amount_egp, actor_type, actor_id, booking_id)
  VALUES (p_customer_id, 'booking_payment', -v_total, 'customer', p_customer_id, v_booking.id)
  RETURNING balance_after_egp INTO v_balance;

  INSERT INTO booking_audit_logs
    (booking_id, actor_type, actor_id, action, new_status, metadata)
  VALUES
    (v_booking.id, 'customer', p_customer_id, 'paid_from_balance', 'confirmed',
     jsonb_build_object('hour_price_egp', v_price, 'total_paid_egp', v_total));

  RETURN jsonb_build_object(
    'ok', true,
    'booking_id', v_booking.id,
    'reference_code', v_booking.reference_code,
    'total_paid_egp', v_total,
    'balance_egp', v_balance
  );
END;
$$;

REVOKE ALL ON FUNCTION booking_create(uuid, text, timestamptz[], text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION booking_create(uuid, text, timestamptz[], text, text, text, text) TO service_role;
REVOKE ALL ON FUNCTION booking_pay_with_balance(uuid, text, timestamptz[], text, text, text, text, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION booking_pay_with_balance(uuid, text, timestamptz[], text, text, text, text, integer, uuid) TO service_role;

-- Part 2: the price of an hour from the balance (owner, 2026-12-05). It was 200.
UPDATE studios SET hour_price_egp = 100 WHERE hour_price_egp <> 100;

COMMIT;

-- The result. Expected on both lines: hour_price 100, deposit 50.
SELECT p.proname,
       (SELECT min(hour_price_egp) FROM studios) AS hour_price,
       (regexp_match(p.prosrc, 'c_deposit_per_hour constant integer := (\d+)'))[1] AS deposit
FROM pg_proc p
WHERE p.proname IN ('booking_create', 'booking_pay_with_balance')
  AND p.pronamespace = 'public'::regnamespace
ORDER BY 1;
