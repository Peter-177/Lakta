-- Migration 007: Booking engine
-- Depends on: 001, 002, 003, 005, 006. Rollback: ../rollbacks/007_booking_engine_rollback.sql
--
-- Every booking status change is a single Postgres function. Each one locks the row,
-- checks the expected state, changes it and writes the audit record in one transaction
-- (Constitution Principle II; spec FR-025, 004 FR-018, 005 FR-014).
-- Only the service role may call them. The app checks the Clerk identity first.

-- ---------------------------------------------------------------------------
-- Schema corrections
-- ---------------------------------------------------------------------------

ALTER TABLE studios
  ADD COLUMN IF NOT EXISTS instapay_account_holder text,
  ADD COLUMN IF NOT EXISTS instapay_mobile text;

ALTER TABLE booking_audit_logs
  ADD COLUMN IF NOT EXISTS previous_status booking_status,
  ADD COLUMN IF NOT EXISTS new_status booking_status;

ALTER TABLE refund_records
  ADD COLUMN IF NOT EXISTS completed_by text;

ALTER TABLE notification_logs
  ADD COLUMN IF NOT EXISTS first_attempt_at timestamptz NOT NULL DEFAULT now();

-- 002 limited a customer to one booking across awaiting_payment, proof_uploaded AND
-- confirmed, so nobody could ever book a second session. FR-005 only limits unpaid
-- holds. Rejected bookings are left out of the index so that rejecting one can never
-- fail because the customer has since reserved another slot; booking_create still
-- counts them.
DROP INDEX IF EXISTS idx_one_active_booking_per_customer;
CREATE UNIQUE INDEX idx_one_active_booking_per_customer
  ON bookings (customer_id)
  WHERE status = 'awaiting_payment' AND rejection_count = 0;

-- Hold length is 12 hours (spec FR-004, FR-022).
ALTER TABLE studio_settings ALTER COLUMN booking_hold_minutes SET DEFAULT 720;
UPDATE studio_settings SET booking_hold_minutes = 720;

-- ---------------------------------------------------------------------------
-- Studio reference data (seed.sql only runs on a local reset, so seed here too)
-- ---------------------------------------------------------------------------

INSERT INTO studios (id, name, timezone, deposit_egp, instapay_destination, instapay_account_holder)
VALUES (
  '00000000-0000-0000-0000-000000000001',
  'Lakta Media Production', 'Africa/Cairo', 200,
  '@lakta.studio', 'Lakta Media Production'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO studio_schedules (studio_id, day_of_week, open_time_cairo, close_time_cairo, is_active)
SELECT '00000000-0000-0000-0000-000000000001', d, '08:00', '04:00', d <> 5
FROM generate_series(0, 6) AS d
ON CONFLICT (studio_id, day_of_week) DO NOTHING;

INSERT INTO studio_settings (studio_id, booking_hold_minutes)
SELECT id, 720 FROM studios
ON CONFLICT (studio_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Lock down direct API access
-- Without RLS the public browser key could read and change every row.
-- No policies are defined: only the server (service role) reads or writes.
-- ---------------------------------------------------------------------------

ALTER TABLE studios            ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_schedules   ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_settings    ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings           ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_proofs     ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE refund_records     ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_logs  ENABLE ROW LEVEL SECURITY;

-- Audit records cannot be edited or deleted through the application (004 FR-019).
REVOKE UPDATE, DELETE, TRUNCATE ON booking_audit_logs FROM anon, authenticated, service_role;

-- 003's policies use auth.uid(), which fails for Clerk's text user IDs, and the
-- browser must get no storage access at all (003 FR-009). Uploads go through the server.
DROP POLICY IF EXISTS "customers_upload_own_proofs" ON storage.objects;
DROP POLICY IF EXISTS "customers_read_own_proofs" ON storage.objects;

-- Storage enforces privacy, size and type as a second line of defence.
UPDATE storage.buckets
SET public = false,
    file_size_limit = 10485760,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id = 'payment-proofs';

-- ---------------------------------------------------------------------------
-- Expire unpaid holds (spec FR-024, 003 FR-003 60-second grace)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION booking_expire_overdue()
RETURNS integer
LANGUAGE sql
SET search_path = public
AS $$
  WITH due AS (
    SELECT id FROM bookings
    WHERE status = 'awaiting_payment'
      AND expires_at IS NOT NULL
      AND expires_at < now() - interval '60 seconds'
    FOR UPDATE SKIP LOCKED
  ),
  expired AS (
    UPDATE bookings b SET status = 'expired'
    FROM due
    WHERE b.id = due.id AND b.status = 'awaiting_payment'
    RETURNING b.id
  ),
  logged AS (
    INSERT INTO booking_audit_logs (booking_id, actor_type, action, previous_status, new_status)
    SELECT id, 'system', 'expired', 'awaiting_payment', 'expired' FROM expired
    RETURNING 1
  )
  SELECT count(*)::integer FROM logged;
$$;

-- ---------------------------------------------------------------------------
-- Reserve a slot
-- ---------------------------------------------------------------------------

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

-- ---------------------------------------------------------------------------
-- Record an uploaded payment proof (the file is already in private storage)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION booking_submit_proof(
  p_booking_id   uuid,
  p_customer_id  text,
  p_storage_path text,
  p_file_name    text,
  p_mime_type    text,
  p_file_size    integer
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_booking  bookings%ROWTYPE;
  v_proof_id uuid;
BEGIN
  SELECT * INTO v_booking FROM bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BOOKING_NOT_FOUND');
  END IF;
  IF v_booking.customer_id <> p_customer_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHORIZED');
  END IF;
  IF v_booking.status = 'expired' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'HOLD_EXPIRED');
  END IF;
  IF v_booking.status <> 'awaiting_payment' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BOOKING_NOT_AWAITING_PAYMENT');
  END IF;
  -- clock_timestamp(): judge the deadline after any wait for the row lock.
  IF v_booking.expires_at IS NOT NULL
     AND clock_timestamp() > v_booking.expires_at + interval '60 seconds' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'HOLD_EXPIRED');
  END IF;

  UPDATE payment_proofs SET is_current = false WHERE booking_id = p_booking_id;

  INSERT INTO payment_proofs (
    booking_id, storage_path, file_name, mime_type, file_size_bytes, uploaded_by, is_current
  ) VALUES (
    p_booking_id, p_storage_path, p_file_name, p_mime_type, p_file_size, p_customer_id, true
  )
  RETURNING id INTO v_proof_id;

  UPDATE bookings SET status = 'proof_uploaded', current_proof_id = v_proof_id
  WHERE id = p_booking_id;

  INSERT INTO booking_audit_logs
    (booking_id, actor_type, actor_id, action, previous_status, new_status)
  VALUES
    (p_booking_id, 'customer', p_customer_id, 'proof_uploaded', 'awaiting_payment', 'proof_uploaded');

  RETURN jsonb_build_object('ok', true, 'proof_id', v_proof_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- Admin: confirm
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION booking_confirm(
  p_booking_id uuid,
  p_admin_id   text,
  p_proof_id   uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_booking  bookings%ROWTYPE;
  v_now      timestamptz := now();
  v_deadline timestamptz;
BEGIN
  SELECT * INTO v_booking FROM bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BOOKING_NOT_FOUND');
  END IF;
  IF v_booking.status = 'confirmed' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED');
  END IF;
  IF v_booking.status <> 'proof_uploaded'
     OR v_booking.current_proof_id IS DISTINCT FROM p_proof_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'STALE_STATE');
  END IF;

  -- Same rule as computeFreeCancellationDeadline():
  -- MIN(confirmed + 24h, start - 24h), or no window if that is not after confirmation.
  v_deadline := LEAST(v_now + interval '24 hours',
                      v_booking.slot_start_utc - interval '24 hours');
  IF v_deadline <= v_now THEN
    v_deadline := NULL;
  END IF;

  UPDATE bookings
  SET status = 'confirmed',
      confirmed_at = v_now,
      confirmed_by = p_admin_id,
      expires_at = NULL,
      free_cancellation_deadline_utc = v_deadline
  WHERE id = p_booking_id;

  INSERT INTO booking_audit_logs
    (booking_id, actor_type, actor_id, action, previous_status, new_status)
  VALUES
    (p_booking_id, 'admin', p_admin_id, 'confirmed', 'proof_uploaded', 'confirmed');

  RETURN jsonb_build_object('ok', true, 'free_cancellation_deadline_utc', v_deadline);
END;
$$;

-- ---------------------------------------------------------------------------
-- Admin: reject (customer gets a fresh hold to upload again)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION booking_reject(
  p_booking_id uuid,
  p_admin_id   text,
  p_proof_id   uuid,
  p_reason     text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_booking      bookings%ROWTYPE;
  v_reason       text := btrim(COALESCE(p_reason, ''), E' \t\r\n');
  v_hold_minutes integer;
  v_expires      timestamptz;
BEGIN
  IF v_reason = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REASON_REQUIRED');
  END IF;

  SELECT * INTO v_booking FROM bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BOOKING_NOT_FOUND');
  END IF;
  IF v_booking.status = 'confirmed' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED');
  END IF;
  IF v_booking.status <> 'proof_uploaded'
     OR v_booking.current_proof_id IS DISTINCT FROM p_proof_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'STALE_STATE');
  END IF;
  IF v_booking.slot_start_utc <= now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SESSION_ALREADY_STARTED');
  END IF;

  SELECT booking_hold_minutes INTO v_hold_minutes
  FROM studio_settings WHERE studio_id = v_booking.studio_id;
  v_expires := now() + make_interval(mins => COALESCE(v_hold_minutes, 720));

  UPDATE payment_proofs SET is_current = false WHERE booking_id = p_booking_id;

  UPDATE bookings
  SET status = 'awaiting_payment',
      current_proof_id = NULL,
      rejection_count = rejection_count + 1,
      last_rejection_reason = v_reason,
      last_rejection_at = now(),
      expires_at = v_expires
  WHERE id = p_booking_id;

  INSERT INTO booking_audit_logs
    (booking_id, actor_type, actor_id, action, previous_status, new_status, metadata)
  VALUES
    (p_booking_id, 'admin', p_admin_id, 'rejected', 'proof_uploaded', 'awaiting_payment',
     jsonb_build_object('reason', v_reason));

  RETURN jsonb_build_object('ok', true, 'expires_at', v_expires);
END;
$$;

-- ---------------------------------------------------------------------------
-- Customer: cancel
-- The outcome is decided here from the database clock, never by the client.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION booking_cancel(
  p_booking_id      uuid,
  p_customer_id     text,
  p_accepted_outcome text,
  p_destination     text,
  p_reason          text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_booking     bookings%ROWTYPE;
  v_now         timestamptz;
  v_outcome     text;
  v_status      booking_status;
  v_destination text := NULLIF(btrim(COALESCE(p_destination, '')), '');
  v_reason      text := NULLIF(left(btrim(COALESCE(p_reason, '')), 500), '');
  v_refund_id   uuid;
BEGIN
  SELECT * INTO v_booking FROM bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BOOKING_NOT_FOUND');
  END IF;
  IF v_booking.customer_id <> p_customer_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHORIZED');
  END IF;
  IF v_booking.status <> 'confirmed' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BOOKING_NOT_CONFIRMED');
  END IF;

  v_now := clock_timestamp();
  IF v_booking.slot_start_utc <= v_now THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SESSION_STARTED');
  END IF;

  v_outcome := CASE
    WHEN v_booking.free_cancellation_deadline_utc IS NOT NULL
     AND v_now <= v_booking.free_cancellation_deadline_utc THEN 'refundable'
    ELSE 'forfeited'
  END;

  IF p_accepted_outcome IS DISTINCT FROM v_outcome THEN
    RETURN jsonb_build_object('ok', false, 'error', 'OUTCOME_CHANGED',
                              'actual_outcome', v_outcome);
  END IF;

  IF v_outcome = 'refundable' THEN
    IF v_destination IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'error', 'INSTAPAY_DESTINATION_REQUIRED');
    END IF;
    -- Egyptian mobile number, or an InstaPay handle (005 FR-008).
    IF v_destination !~ '^(01[0125][0-9]{8}|[A-Za-z0-9_]{3,20})$' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'INVALID_INSTAPAY_DESTINATION');
    END IF;
  END IF;

  v_status := CASE v_outcome
    WHEN 'refundable' THEN 'cancelled_refundable'::booking_status
    ELSE 'cancelled_forfeited'::booking_status
  END;

  UPDATE bookings
  SET status = v_status,
      cancelled_at = v_now,
      cancelled_by = p_customer_id,
      cancellation_reason = v_reason
  WHERE id = p_booking_id;

  IF v_outcome = 'refundable' THEN
    INSERT INTO refund_records (booking_id, amount_egp, status, instapay_destination)
    VALUES (p_booking_id, v_booking.deposit_amount_egp::integer, 'pending', v_destination)
    RETURNING id INTO v_refund_id;
  END IF;

  -- The refund destination is deliberately not copied into the audit record.
  INSERT INTO booking_audit_logs
    (booking_id, actor_type, actor_id, action, previous_status, new_status, metadata)
  VALUES
    (p_booking_id, 'customer', p_customer_id, 'cancelled', 'confirmed', v_status,
     jsonb_build_object('reason', v_reason,
                        'free_cancellation_deadline_utc', v_booking.free_cancellation_deadline_utc));

  RETURN jsonb_build_object('ok', true, 'outcome', v_outcome, 'refund_id', v_refund_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- Admin: record a refund the admin has sent manually (no automated transfers)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION refund_complete(
  p_refund_id uuid,
  p_admin_id  text,
  p_reference text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_reference text := btrim(COALESCE(p_reference, ''));
  v_refund    refund_records%ROWTYPE;
BEGIN
  IF v_reference = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REFERENCE_REQUIRED');
  END IF;

  SELECT * INTO v_refund FROM refund_records WHERE id = p_refund_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REFUND_NOT_FOUND');
  END IF;
  IF v_refund.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_COMPLETED');
  END IF;

  UPDATE refund_records
  SET status = 'completed',
      admin_reference = v_reference,
      completed_by = p_admin_id,
      completed_at = now()
  WHERE id = p_refund_id;

  -- The transfer reference stays in refund_records only, never in the audit log.
  INSERT INTO booking_audit_logs
    (booking_id, actor_type, actor_id, action, previous_status, new_status)
  SELECT id, 'admin', p_admin_id, 'refund_completed', status, status
  FROM bookings WHERE id = v_refund.booking_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ---------------------------------------------------------------------------
-- Functions are callable over the REST API by default. Allow the server only.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION booking_expire_overdue() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_create(uuid, text, date, timestamptz, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_submit_proof(uuid, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_confirm(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_reject(uuid, text, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_cancel(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION refund_complete(uuid, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION booking_expire_overdue() TO service_role;
GRANT EXECUTE ON FUNCTION booking_create(uuid, text, date, timestamptz, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION booking_submit_proof(uuid, text, text, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION booking_confirm(uuid, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION booking_reject(uuid, text, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION booking_cancel(uuid, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION refund_complete(uuid, text, text) TO service_role;
