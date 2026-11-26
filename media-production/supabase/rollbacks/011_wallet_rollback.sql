-- Rollback for 011_wallet.sql
-- Allowed only while the wallet holds nothing: removing the tables removes money
-- records. After real use, fix forward. Roll back 012 first.
-- The wallet columns of bookings and studios go too; btree_gist and 009 stay.

BEGIN;

DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'notification_logs'
               AND column_name = 'topup_id') THEN
    RAISE EXCEPTION 'Rollback refused: roll back 012 first.';
  END IF;

  -- Locked until the end, so nothing can arrive between this check and the removal.
  LOCK TABLE bookings, wallets, wallet_topups, wallet_entries IN ACCESS EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM wallet_entries)
     OR EXISTS (SELECT 1 FROM wallets)
     OR EXISTS (SELECT 1 FROM wallet_topups)
     OR EXISTS (SELECT 1 FROM bookings WHERE payment_method = 'balance') THEN
    RAISE EXCEPTION 'Rollback refused: the wallet tables are not empty. Fix forward instead.';
  END IF;
END
$guard$;

-- The 007 version of booking_cancel, unchanged. Its rights are kept.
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

DROP FUNCTION wallet_pay_back(text, text, integer, text, text, uuid);
DROP FUNCTION booking_cancel_balance(uuid, text, integer, text);
DROP FUNCTION booking_pay_with_balance(uuid, text, timestamptz[], text, text, text, text, integer, uuid);
DROP FUNCTION wallet_payment_repeat(uuid, text, timestamptz[], integer);
DROP FUNCTION wallet_topup_reject(uuid, text, text);
DROP FUNCTION wallet_topup_approve(uuid, text, integer, text);
DROP FUNCTION wallet_topup_request(text, text, text, text, integer, text, text, text, integer);
DROP FUNCTION booking_balance_cancellation(integer, integer, timestamptz, timestamptz);
DROP FUNCTION booking_free_cancellation_deadline(timestamptz, timestamptz);
DROP FUNCTION wallet_clean_reference(text);

-- Their triggers and indexes go with the tables.
DROP TABLE wallet_entries;
DROP TABLE wallet_topups;
DROP TABLE wallets;
DROP SEQUENCE wallet_entry_seq;
DROP FUNCTION wallet_entry_prepare();
DROP FUNCTION wallet_entry_apply();
DROP FUNCTION wallet_entry_keep();
DROP FUNCTION wallet_topup_guard();
DROP FUNCTION wallet_guard();

-- Each constraint is named, so nothing else can be removed by accident.
ALTER TABLE bookings
  DROP CONSTRAINT chk_payment_method,
  DROP CONSTRAINT chk_receipt_has_no_wallet_fields,
  DROP CONSTRAINT chk_balance_price,
  DROP CONSTRAINT chk_balance_status,
  DROP CONSTRAINT chk_balance_split,
  DROP CONSTRAINT bookings_id_customer_key;

-- The index on client_request_id goes with its column.
ALTER TABLE bookings
  DROP COLUMN payment_method,
  DROP COLUMN hour_price_egp,
  DROP COLUMN total_paid_egp,
  DROP COLUMN returned_egp,
  DROP COLUMN kept_egp,
  DROP COLUMN client_request_id;

ALTER TABLE studios DROP COLUMN hour_price_egp;

COMMIT;
