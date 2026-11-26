-- Migration 011: Customer wallet
-- Depends on: 009, 010. Rollback: ../rollbacks/011_wallet_rollback.sql
-- AI-authored (Claude Code) under the Principle I exception for feature 009.
-- Rules: specs/009-customer-wallet-balance/data-model.md and contracts/database-functions.md
--
-- A balance is never written directly. "wallet_entries" is an append-only history,
-- and inserting an entry is what changes the balance (research R4). The tables refuse
-- anything that would break this, whatever code does the writing. The application
-- role can read the wallet tables and nothing else: only the functions below write.

BEGIN;

-- ---------------------------------------------------------------------------
-- Price (research R7)
-- ---------------------------------------------------------------------------

ALTER TABLE studios
  ADD COLUMN hour_price_egp integer NOT NULL DEFAULT 200
    CONSTRAINT chk_hour_price CHECK (hour_price_egp >= 100);  -- never below the deposit

-- ---------------------------------------------------------------------------
-- Bookings: how each one was paid
-- For a balance booking, deposit_amount_egp (100 per hour) is the part that a late
-- cancellation keeps.
-- ---------------------------------------------------------------------------

ALTER TABLE bookings
  ADD COLUMN payment_method    text NOT NULL DEFAULT 'receipt',
  ADD COLUMN hour_price_egp    integer,
  ADD COLUMN total_paid_egp    integer,
  ADD COLUMN returned_egp      integer,
  ADD COLUMN kept_egp          integer,
  ADD COLUMN client_request_id uuid;

-- A check passes when its result is unknown, so every nullable value is tested for NULL.
ALTER TABLE bookings
  ADD CONSTRAINT chk_payment_method CHECK (payment_method IN ('receipt', 'balance')),
  ADD CONSTRAINT chk_receipt_has_no_wallet_fields CHECK (
    payment_method <> 'receipt'
    OR num_nonnulls(hour_price_egp, total_paid_egp, returned_egp, kept_egp) = 0
  ),
  ADD CONSTRAINT chk_balance_price CHECK (
    payment_method <> 'balance'
    OR (hour_price_egp IS NOT NULL AND hour_price_egp >= 100
        AND total_paid_egp IS NOT NULL AND total_paid_egp > 0)
  ),
  ADD CONSTRAINT chk_balance_status CHECK (
    payment_method <> 'balance'
    OR status IN ('confirmed', 'cancelled_refundable', 'cancelled_forfeited')
  ),
  ADD CONSTRAINT chk_balance_split CHECK (
    payment_method <> 'balance'
    OR CASE
         WHEN status IN ('cancelled_refundable', 'cancelled_forfeited') THEN
           returned_egp IS NOT NULL AND kept_egp IS NOT NULL
           AND returned_egp >= 0 AND kept_egp >= 0
           AND returned_egp + kept_egp = total_paid_egp
         ELSE returned_egp IS NULL AND kept_egp IS NULL
       END
  ),
  -- Lets a history entry be tied to a booking AND that booking's customer.
  ADD CONSTRAINT bookings_id_customer_key UNIQUE (id, customer_id);

CREATE UNIQUE INDEX idx_bookings_client_request ON bookings (client_request_id)
  WHERE client_request_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Wallets: the total of each customer's history
-- ---------------------------------------------------------------------------

CREATE TABLE wallets (
  customer_id text        PRIMARY KEY,
  balance_egp integer     NOT NULL DEFAULT 0,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_wallet_balance CHECK (balance_egp >= 0)
);

-- ---------------------------------------------------------------------------
-- Top-up requests
-- ---------------------------------------------------------------------------

CREATE TABLE wallet_topups (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id         text        NOT NULL,
  customer_name       text,
  customer_email      text,
  customer_locale     text        NOT NULL,
  declared_amount_egp integer     NOT NULL,
  storage_path        text        NOT NULL UNIQUE,  -- in the private bucket
  file_name           text        NOT NULL,
  mime_type           text        NOT NULL,
  file_size_bytes     integer     NOT NULL,
  status              text        NOT NULL DEFAULT 'pending',
  received_amount_egp integer,
  transfer_reference  text,
  rejection_reason    text,
  decided_by          text,
  decided_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wallet_topups_id_customer_key UNIQUE (id, customer_id),
  CONSTRAINT chk_topup_customer CHECK (btrim(customer_id) <> ''),
  CONSTRAINT chk_topup_locale CHECK (customer_locale IN ('ar', 'en')),
  CONSTRAINT chk_topup_declared CHECK (declared_amount_egp >= 1),
  -- The same limits as the storage bucket (003).
  CONSTRAINT chk_topup_file CHECK (
    mime_type IN ('image/jpeg', 'image/png', 'image/webp')
    AND file_size_bytes BETWEEN 1 AND 10485760
    AND btrim(storage_path) <> ''
  ),
  CONSTRAINT chk_topup_status CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT chk_topup_approved CHECK (
    CASE WHEN status = 'approved' THEN
      received_amount_egp IS NOT NULL AND received_amount_egp >= 1
      AND COALESCE(btrim(transfer_reference), '') <> ''
    ELSE received_amount_egp IS NULL AND transfer_reference IS NULL END
  ),
  CONSTRAINT chk_topup_rejected CHECK (
    CASE WHEN status = 'rejected' THEN COALESCE(btrim(rejection_reason), '') <> ''
    ELSE rejection_reason IS NULL END
  ),
  CONSTRAINT chk_topup_decided CHECK (
    (status = 'pending') = (decided_by IS NULL) AND (status = 'pending') = (decided_at IS NULL)
  )
);

CREATE UNIQUE INDEX idx_one_pending_topup_per_customer ON wallet_topups (customer_id)
  WHERE status = 'pending';
-- One incoming transfer is credited once (FR-009).
CREATE UNIQUE INDEX idx_topup_reference ON wallet_topups (lower(btrim(transfer_reference)))
  WHERE status = 'approved';
CREATE INDEX idx_topups_waiting ON wallet_topups (created_at) WHERE status = 'pending';
CREATE INDEX idx_topups_customer ON wallet_topups (customer_id, created_at DESC);

CREATE FUNCTION wallet_topup_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' THEN
      RAISE EXCEPTION 'A new top-up request must be pending';
    END IF;
    NEW.created_at := clock_timestamp();
    RETURN NEW;
  END IF;
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'Top-up requests are never removed';
  END IF;
  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'A decided top-up request never changes';
  END IF;
  IF ROW(NEW.id, NEW.customer_id, NEW.customer_name, NEW.customer_email, NEW.customer_locale,
         NEW.declared_amount_egp, NEW.storage_path, NEW.file_name, NEW.mime_type,
         NEW.file_size_bytes, NEW.created_at)
     IS DISTINCT FROM
     ROW(OLD.id, OLD.customer_id, OLD.customer_name, OLD.customer_email, OLD.customer_locale,
         OLD.declared_amount_egp, OLD.storage_path, OLD.file_name, OLD.mime_type,
         OLD.file_size_bytes, OLD.created_at) THEN
    RAISE EXCEPTION 'Top-up request details never change';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER wallet_topups_guard
  BEFORE INSERT OR UPDATE OR DELETE ON wallet_topups
  FOR EACH ROW EXECUTE FUNCTION wallet_topup_guard();
CREATE TRIGGER wallet_topups_keep
  BEFORE TRUNCATE ON wallet_topups
  FOR EACH STATEMENT EXECUTE FUNCTION wallet_topup_guard();

-- ---------------------------------------------------------------------------
-- History: append-only, and the only thing that moves a balance
-- ---------------------------------------------------------------------------

CREATE SEQUENCE wallet_entry_seq AS bigint;

CREATE TABLE wallet_entries (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                bigint      NOT NULL UNIQUE,  -- set by the database: history order
  customer_id        text        NOT NULL REFERENCES wallets (customer_id),
  type               text        NOT NULL,
  amount_egp         integer     NOT NULL,
  balance_after_egp  integer     NOT NULL,         -- set by the database
  actor_type         text        NOT NULL,
  actor_id           text        NOT NULL,
  topup_id           uuid,
  booking_id         uuid,
  transfer_reference text,
  reason             text,
  request_id         uuid,
  created_at         timestamptz NOT NULL,         -- set by the database
  CONSTRAINT wallet_entries_topup_fkey FOREIGN KEY (topup_id, customer_id)
    REFERENCES wallet_topups (id, customer_id),
  CONSTRAINT wallet_entries_booking_fkey FOREIGN KEY (booking_id, customer_id)
    REFERENCES bookings (id, customer_id),
  CONSTRAINT chk_entry_type CHECK (
    type IN ('top_up', 'booking_payment', 'cancellation_return', 'pay_back')
  ),
  CONSTRAINT chk_entry_sign CHECK (
    CASE WHEN type IN ('top_up', 'cancellation_return') THEN amount_egp > 0 ELSE amount_egp < 0 END
  ),
  CONSTRAINT chk_entry_balance CHECK (balance_after_egp >= 0),
  -- Only an admin adds a top-up or pays back; the rest is the customer's own action.
  CONSTRAINT chk_entry_actor CHECK (
    actor_type = CASE WHEN type IN ('top_up', 'pay_back') THEN 'admin' ELSE 'customer' END
    AND btrim(actor_id) <> ''
  ),
  CONSTRAINT chk_entry_topup_link CHECK ((type = 'top_up') = (topup_id IS NOT NULL)),
  CONSTRAINT chk_entry_booking_link CHECK (
    (type IN ('booking_payment', 'cancellation_return')) = (booking_id IS NOT NULL)
  ),
  CONSTRAINT chk_entry_pay_back_details CHECK (
    CASE WHEN type = 'pay_back' THEN
      COALESCE(btrim(transfer_reference), '') <> '' AND COALESCE(btrim(reason), '') <> ''
      AND request_id IS NOT NULL
    ELSE num_nonnulls(transfer_reference, reason, request_id) = 0 END
  )
);

CREATE INDEX idx_wallet_entries_history ON wallet_entries (customer_id, seq DESC);
CREATE UNIQUE INDEX idx_one_entry_per_topup ON wallet_entries (topup_id)
  WHERE topup_id IS NOT NULL;
-- At most one payment and one return for each booking.
CREATE UNIQUE INDEX idx_one_entry_per_booking_and_type ON wallet_entries (booking_id, type)
  WHERE booking_id IS NOT NULL;
CREATE UNIQUE INDEX idx_entry_request_id ON wallet_entries (request_id)
  WHERE request_id IS NOT NULL;
CREATE UNIQUE INDEX idx_pay_back_reference ON wallet_entries (lower(btrim(transfer_reference)))
  WHERE type = 'pay_back';

-- Before the row is saved: lock the wallet, then stamp order, time and result. Taking
-- the number after the lock makes history order the order the balance changed in.
CREATE FUNCTION wallet_entry_prepare()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_balance integer;
BEGIN
  INSERT INTO wallets (customer_id) VALUES (NEW.customer_id)
  ON CONFLICT (customer_id) DO NOTHING;
  SELECT balance_egp INTO v_balance FROM wallets WHERE customer_id = NEW.customer_id FOR UPDATE;
  NEW.seq := nextval('wallet_entry_seq');
  NEW.created_at := clock_timestamp();
  NEW.balance_after_egp := v_balance + NEW.amount_egp;
  RETURN NEW;
END;
$$;

-- After the row is saved: move the balance. A row that was skipped never gets here.
CREATE FUNCTION wallet_entry_apply()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_balance integer;
BEGIN
  UPDATE wallets
  SET balance_egp = balance_egp + NEW.amount_egp, updated_at = NEW.created_at
  WHERE customer_id = NEW.customer_id
  RETURNING balance_egp INTO v_balance;
  -- One statement with two entries of a customer would stamp both from the same start.
  IF v_balance IS DISTINCT FROM NEW.balance_after_egp THEN
    RAISE EXCEPTION 'Write one wallet entry at a time for a customer';
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION wallet_entry_keep()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'wallet_entries is append-only';
END;
$$;

CREATE TRIGGER wallet_entries_prepare
  BEFORE INSERT ON wallet_entries
  FOR EACH ROW EXECUTE FUNCTION wallet_entry_prepare();
CREATE TRIGGER wallet_entries_apply
  AFTER INSERT ON wallet_entries
  FOR EACH ROW EXECUTE FUNCTION wallet_entry_apply();
CREATE TRIGGER wallet_entries_append_only
  BEFORE UPDATE OR DELETE ON wallet_entries
  FOR EACH ROW EXECUTE FUNCTION wallet_entry_keep();
CREATE TRIGGER wallet_entries_keep
  BEFORE TRUNCATE ON wallet_entries
  FOR EACH STATEMENT EXECUTE FUNCTION wallet_entry_keep();

CREATE FUNCTION wallet_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.balance_egp = 0 THEN
      RETURN NEW;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    -- Depth 2 means the update comes from inside another trigger: the entry trigger.
    IF pg_trigger_depth() > 1 AND NEW.customer_id = OLD.customer_id THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'Wallet balances change only through wallet entries';
END;
$$;

CREATE TRIGGER wallets_guard
  BEFORE INSERT OR UPDATE OR DELETE ON wallets
  FOR EACH ROW EXECUTE FUNCTION wallet_guard();
CREATE TRIGGER wallets_keep
  BEFORE TRUNCATE ON wallets
  FOR EACH STATEMENT EXECUTE FUNCTION wallet_guard();

-- ---------------------------------------------------------------------------
-- Access: no policies, and the application role may only read
-- ---------------------------------------------------------------------------

ALTER TABLE wallets        ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallet_topups  ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallet_entries ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON wallets, wallet_topups, wallet_entries FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON wallets, wallet_topups, wallet_entries TO service_role;
REVOKE ALL ON SEQUENCE wallet_entry_seq FROM PUBLIC, anon, authenticated, service_role;

-- Triggers run without these rights.
REVOKE ALL ON FUNCTION wallet_topup_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION wallet_entry_prepare() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION wallet_entry_apply() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION wallet_entry_keep() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION wallet_guard() FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Shared rules
-- ---------------------------------------------------------------------------

-- One transfer reference, however it was typed or pasted: Arabic and Persian digits
-- become 0-9, hidden direction marks go, outer spaces go. At most 100 characters.
-- Letter case is kept; the unique indexes ignore it.
CREATE FUNCTION wallet_clean_reference(p_reference text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT NULLIF(btrim(left(btrim(
    translate(
      regexp_replace(COALESCE(p_reference, ''), '[​-‏‪-‮⁠-⁩﻿]', '', 'g'),
      E'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹',
      '01234567890123456789'
    ), E' \t\r\n '), 100), E' \t\r\n '), '');
$$;

-- Same rule as computeFreeCancellationDeadline() and booking_confirm:
-- MIN(paid + 24h, start - 24h), or no window if that is not after the payment.
CREATE FUNCTION booking_free_cancellation_deadline(p_confirmed_at timestamptz, p_start timestamptz)
RETURNS timestamptz
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT CASE WHEN deadline > p_confirmed_at THEN deadline END
  FROM (SELECT LEAST(p_confirmed_at + interval '24 hours', p_start - interval '24 hours') AS deadline) AS d;
$$;

-- What cancelling a balance booking returns at the moment p_at. The deadline itself is
-- inside the window. Used by the cancellation, and by the screen that shows the amounts.
CREATE FUNCTION booking_balance_cancellation(
  p_total        integer,
  p_kept_if_late integer,
  p_deadline     timestamptz,
  p_at           timestamptz
)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'outcome',      CASE WHEN in_window THEN 'refundable' ELSE 'forfeited' END,
    'returned_egp', CASE WHEN in_window THEN p_total ELSE p_total - p_kept_if_late END,
    'kept_egp',     CASE WHEN in_window THEN 0 ELSE p_kept_if_late END
  )
  FROM (SELECT p_deadline IS NOT NULL AND p_at <= p_deadline AS in_window) AS w;
$$;

-- ---------------------------------------------------------------------------
-- The money functions run with their owner's rights, because the application role
-- cannot write the wallet tables. Each one is a single transaction, and the app
-- checks the Clerk identity or admin role before calling it.
-- ---------------------------------------------------------------------------

CREATE FUNCTION wallet_topup_request(
  p_customer_id     text,
  p_customer_name   text,
  p_customer_email  text,
  p_locale          text,
  p_declared_amount integer,
  p_storage_path    text,
  p_file_name       text,
  p_mime_type       text,
  p_file_size       integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing uuid;
  v_id       uuid;
BEGIN
  IF p_declared_amount IS NULL OR p_declared_amount < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_customer_id, 2));

  SELECT id INTO v_existing FROM wallet_topups
  WHERE customer_id = p_customer_id AND status = 'pending';
  IF FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'TOPUP_PENDING', 'existing_topup_id', v_existing);
  END IF;

  INSERT INTO wallet_topups (
    customer_id, customer_name, customer_email, customer_locale, declared_amount_egp,
    storage_path, file_name, mime_type, file_size_bytes
  ) VALUES (
    p_customer_id, p_customer_name, p_customer_email,
    CASE WHEN p_locale = 'en' THEN 'en' ELSE 'ar' END,
    p_declared_amount, p_storage_path, p_file_name, p_mime_type, p_file_size
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('ok', true, 'topup_id', v_id);
END;
$$;

CREATE FUNCTION wallet_topup_approve(
  p_topup_id        uuid,
  p_admin_id        text,
  p_received_amount integer,
  p_reference       text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reference  text := wallet_clean_reference(p_reference);
  v_topup      wallet_topups%ROWTYPE;
  v_constraint text;
  v_balance    integer;
BEGIN
  IF p_received_amount IS NULL OR p_received_amount < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT');
  END IF;
  IF v_reference IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REFERENCE_REQUIRED');
  END IF;

  SELECT * INTO v_topup FROM wallet_topups WHERE id = p_topup_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  END IF;
  IF v_topup.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED');
  END IF;

  BEGIN
    UPDATE wallet_topups
    SET status = 'approved', received_amount_egp = p_received_amount,
        transfer_reference = v_reference, decided_by = p_admin_id, decided_at = clock_timestamp()
    WHERE id = p_topup_id;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint = 'idx_topup_reference' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'REFERENCE_USED');
    END IF;
    RAISE;
  END;

  INSERT INTO wallet_entries (customer_id, type, amount_egp, actor_type, actor_id, topup_id)
  VALUES (v_topup.customer_id, 'top_up', p_received_amount, 'admin', p_admin_id, p_topup_id)
  RETURNING balance_after_egp INTO v_balance;

  RETURN jsonb_build_object('ok', true, 'balance_egp', v_balance);
END;
$$;

CREATE FUNCTION wallet_topup_reject(p_topup_id uuid, p_admin_id text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reason text := NULLIF(left(btrim(COALESCE(p_reason, ''), E' \t\r\n'), 500), '');
  v_status text;
BEGIN
  IF v_reason IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REASON_REQUIRED');
  END IF;

  SELECT status INTO v_status FROM wallet_topups WHERE id = p_topup_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  END IF;
  IF v_status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED');
  END IF;

  UPDATE wallet_topups
  SET status = 'rejected', rejection_reason = v_reason,
      decided_by = p_admin_id, decided_at = clock_timestamp()
  WHERE id = p_topup_id;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ---------------------------------------------------------------------------
-- Pay for a booking from the balance: confirmed at once, no hold, no review
-- The booking rules are those of booking_create (009), except that an unpaid receipt
-- order does not stop this. A test refuses the same inputs through both functions.
-- ---------------------------------------------------------------------------

-- The answer to a payment request that already has a booking, or NULL if it has none.
CREATE FUNCTION wallet_payment_repeat(
  p_request_id     uuid,
  p_customer_id    text,
  p_hours          timestamptz[],
  p_expected_total integer
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking bookings%ROWTYPE;
  v_booked  timestamptz[];
  v_balance integer;
BEGIN
  SELECT * INTO v_booking FROM bookings WHERE client_request_id = p_request_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF v_booking.customer_id <> p_customer_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REQUEST_ALREADY_USED');
  END IF;

  SELECT array_agg(h ORDER BY h) INTO v_booked
  FROM booking_sessions s,
       generate_series(s.start_utc, s.end_utc - interval '1 hour', interval '1 hour') AS h
  WHERE s.booking_id = v_booking.id;
  -- A changed order must not be answered as if it had been paid.
  IF v_booked IS DISTINCT FROM p_hours
     OR v_booking.total_paid_egp IS DISTINCT FROM p_expected_total THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REQUEST_ALREADY_USED',
                              'booking_id', v_booking.id);
  END IF;

  SELECT balance_after_egp INTO v_balance FROM wallet_entries
  WHERE booking_id = v_booking.id AND type = 'booking_payment';

  RETURN jsonb_build_object(
    'ok', true, 'booking_id', v_booking.id, 'reference_code', v_booking.reference_code,
    'total_paid_egp', v_booking.total_paid_egp, 'balance_egp', v_balance
  );
END;
$$;

CREATE FUNCTION booking_pay_with_balance(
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
  c_deposit_per_hour constant integer := 100;  -- HOURLY_DEPOSIT_EGP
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

  -- Release anything already overdue so it does not block this booking.
  PERFORM booking_expire_overdue();

  -- Same locks and order as booking_create: customer, then studio. The wallet is last.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_customer_id, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended(p_studio_id::text, 1));

  -- A second copy of the request that waited here finds the first one's booking.
  v_repeat := wallet_payment_repeat(p_request_id, p_customer_id, v_hours, p_expected_total);
  IF v_repeat IS NOT NULL THEN
    RETURN v_repeat;
  END IF;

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

-- ---------------------------------------------------------------------------
-- Cancel a balance booking: the money returns at once, once
-- ---------------------------------------------------------------------------

CREATE FUNCTION booking_cancel_balance(
  p_booking_id      uuid,
  p_customer_id     text,
  p_accepted_return integer,
  p_reason          text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking  bookings%ROWTYPE;
  v_reason   text := NULLIF(left(btrim(COALESCE(p_reason, '')), 500), '');
  v_balance  integer;
  v_now      timestamptz;
  v_amounts  jsonb;
  v_returned integer;
  v_kept     integer;
  v_status   booking_status;
BEGIN
  SELECT * INTO v_booking FROM bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BOOKING_NOT_FOUND');
  END IF;
  IF v_booking.customer_id IS DISTINCT FROM p_customer_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_AUTHORIZED');
  END IF;
  IF v_booking.payment_method <> 'balance' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_BALANCE_BOOKING');
  END IF;
  IF v_booking.status <> 'confirmed' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BOOKING_NOT_CONFIRMED');
  END IF;

  -- Lock the wallet BEFORE the status changes. Changing it first frees the hours in an
  -- unfinished transaction: a payment holding the wallet would then wait for those
  -- hours while this waits for the wallet, and neither could continue.
  SELECT balance_egp INTO v_balance FROM wallets WHERE customer_id = p_customer_id FOR UPDATE;

  v_now := clock_timestamp();
  IF v_booking.slot_start_utc <= v_now THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SESSION_STARTED');
  END IF;

  v_amounts := booking_balance_cancellation(
    v_booking.total_paid_egp, v_booking.deposit_amount_egp::integer,
    v_booking.free_cancellation_deadline_utc, v_now);
  v_returned := (v_amounts ->> 'returned_egp')::integer;
  v_kept := (v_amounts ->> 'kept_egp')::integer;

  IF p_accepted_return IS DISTINCT FROM v_returned THEN
    RETURN jsonb_build_object('ok', false, 'error', 'AMOUNTS_CHANGED',
                              'returned_egp', v_returned, 'kept_egp', v_kept);
  END IF;

  v_status := CASE v_amounts ->> 'outcome'
    WHEN 'refundable' THEN 'cancelled_refundable'::booking_status
    ELSE 'cancelled_forfeited'::booking_status
  END;

  UPDATE bookings
  SET status = v_status,
      cancelled_at = v_now,
      cancelled_by = p_customer_id,
      cancellation_reason = v_reason,
      returned_egp = v_returned,
      kept_egp = v_kept
  WHERE id = p_booking_id;

  IF v_returned > 0 THEN
    INSERT INTO wallet_entries (customer_id, type, amount_egp, actor_type, actor_id, booking_id)
    VALUES (p_customer_id, 'cancellation_return', v_returned, 'customer', p_customer_id, p_booking_id)
    RETURNING balance_after_egp INTO v_balance;
  END IF;

  INSERT INTO booking_audit_logs
    (booking_id, actor_type, actor_id, action, previous_status, new_status, metadata)
  VALUES
    (p_booking_id, 'customer', p_customer_id, 'cancelled', 'confirmed', v_status,
     jsonb_build_object('reason', v_reason, 'returned_egp', v_returned, 'kept_egp', v_kept,
                        'free_cancellation_deadline_utc', v_booking.free_cancellation_deadline_utc));

  RETURN jsonb_build_object('ok', true, 'returned_egp', v_returned, 'kept_egp', v_kept,
                            'balance_egp', v_balance);
END;
$$;

-- ---------------------------------------------------------------------------
-- The receipt cancellation of 007, with one new refusal: a balance booking must never
-- create an InstaPay refund. The rest is unchanged.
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
  IF v_booking.payment_method <> 'receipt' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_RECEIPT_BOOKING');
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
-- Admin: record money sent back by hand. Sends no money.
-- ---------------------------------------------------------------------------

CREATE FUNCTION wallet_pay_back(
  p_customer_id text,
  p_admin_id    text,
  p_amount      integer,
  p_reference   text,
  p_reason      text,
  p_request_id  uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reference  text := wallet_clean_reference(p_reference);
  v_reason     text := NULLIF(left(btrim(COALESCE(p_reason, ''), E' \t\r\n'), 500), '');
  v_entry      wallet_entries%ROWTYPE;
  v_balance    integer;
  v_constraint text;
BEGIN
  IF p_request_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_REQUEST');
  END IF;

  -- Locked first, so a second copy of the request waits and then finds the first.
  SELECT balance_egp INTO v_balance FROM wallets WHERE customer_id = p_customer_id FOR UPDATE;
  v_balance := COALESCE(v_balance, 0);

  SELECT * INTO v_entry FROM wallet_entries WHERE request_id = p_request_id;
  IF FOUND THEN
    -- A changed form must not be answered as if it had been recorded.
    IF (v_entry.customer_id = p_customer_id AND v_entry.actor_id = p_admin_id
        AND v_entry.amount_egp = -p_amount
        AND lower(v_entry.transfer_reference) = lower(v_reference)) IS TRUE THEN
      RETURN jsonb_build_object('ok', true, 'balance_egp', v_entry.balance_after_egp);
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'REQUEST_ALREADY_USED');
  END IF;

  IF p_amount IS NULL OR p_amount < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_AMOUNT');
  END IF;
  IF v_reference IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REFERENCE_REQUIRED');
  END IF;
  IF v_reason IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REASON_REQUIRED');
  END IF;
  IF p_amount > v_balance THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INSUFFICIENT_BALANCE', 'balance_egp', v_balance);
  END IF;

  BEGIN
    INSERT INTO wallet_entries
      (customer_id, type, amount_egp, actor_type, actor_id, transfer_reference, reason, request_id)
    VALUES
      (p_customer_id, 'pay_back', -p_amount, 'admin', p_admin_id, v_reference, v_reason, p_request_id)
    RETURNING balance_after_egp INTO v_balance;
  EXCEPTION WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint = 'idx_pay_back_reference' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'REFERENCE_USED');
    ELSIF v_constraint = 'idx_entry_request_id' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'REQUEST_ALREADY_USED');
    END IF;
    RAISE;
  END;

  RETURN jsonb_build_object('ok', true, 'balance_egp', v_balance);
END;
$$;

-- ---------------------------------------------------------------------------
-- Functions are callable over the REST API by default. Allow the server only.
-- booking_cancel keeps the rights it was given in 007.
-- ---------------------------------------------------------------------------

REVOKE ALL ON FUNCTION wallet_payment_repeat(uuid, text, timestamptz[], integer) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION wallet_clean_reference(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_free_cancellation_deadline(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_balance_cancellation(integer, integer, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION wallet_topup_request(text, text, text, text, integer, text, text, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION wallet_topup_approve(uuid, text, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION wallet_topup_reject(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_pay_with_balance(uuid, text, timestamptz[], text, text, text, text, integer, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION booking_cancel_balance(uuid, text, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION wallet_pay_back(text, text, integer, text, text, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION wallet_clean_reference(text) TO service_role;
GRANT EXECUTE ON FUNCTION booking_free_cancellation_deadline(timestamptz, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION booking_balance_cancellation(integer, integer, timestamptz, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION wallet_topup_request(text, text, text, text, integer, text, text, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION wallet_topup_approve(uuid, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION wallet_topup_reject(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION booking_pay_with_balance(uuid, text, timestamptz[], text, text, text, text, integer, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION booking_cancel_balance(uuid, text, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION wallet_pay_back(text, text, integer, text, text, uuid) TO service_role;

COMMIT;
