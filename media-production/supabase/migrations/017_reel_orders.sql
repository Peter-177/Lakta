-- Migration 017: ordering a reels package on the site
-- Depends on: 016 (the packages table). Rollback: ../rollbacks/017_reel_orders_rollback.sql
-- AI-authored (Claude Code) at the owner's request of 2026-12-18 (a Principle I exception:
-- paying for a reels package). Security review required before release.
--
-- The owner's decision: a customer chooses a reels package and pays its whole price by InstaPay
-- (no deposit, no calendar: the studio edits the reels). One step, like a balance top-up: the
-- order is saved with its receipt, and an admin confirms it or rejects it with a reason. A
-- rejected customer may order again. Nothing else in the database changes.

BEGIN;

CREATE TABLE reel_orders (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id      text        NOT NULL,
  customer_name    text,
  customer_email   text,
  customer_phone   text        NOT NULL CHECK (customer_phone ~ '^\+?[0-9]{8,15}$'),
  customer_locale  text        NOT NULL CHECK (customer_locale IN ('ar', 'en')),
  package_code     text        NOT NULL REFERENCES packages (code),
  -- The price when the order was made: a later price change does not alter it.
  price_egp        integer     NOT NULL CHECK (price_egp > 0),
  notes            text        CHECK (char_length(notes) <= 1000),
  status           text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'rejected')),
  storage_path     text        NOT NULL UNIQUE,
  file_name        text        NOT NULL,
  mime_type        text        NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  file_size        integer     NOT NULL CHECK (file_size > 0 AND file_size <= 10485760),
  rejection_reason text,
  decided_by       text,
  decided_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_reel_decision CHECK (
    (status = 'pending' AND decided_at IS NULL AND decided_by IS NULL AND rejection_reason IS NULL)
    OR (status = 'confirmed' AND decided_at IS NOT NULL AND decided_by IS NOT NULL AND rejection_reason IS NULL)
    OR (status = 'rejected' AND decided_at IS NOT NULL AND decided_by IS NOT NULL
        AND char_length(btrim(rejection_reason)) > 0)
  )
);

-- One order waiting for a decision per customer.
CREATE UNIQUE INDEX idx_one_pending_reel_order ON reel_orders (customer_id) WHERE status = 'pending';
CREATE INDEX idx_reel_orders_customer ON reel_orders (customer_id, created_at DESC);
CREATE INDEX idx_reel_orders_status ON reel_orders (status, created_at);

ALTER TABLE reel_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON reel_orders FROM PUBLIC, anon, authenticated;

-- The customer's order, with its receipt already stored. The price comes from `packages`.
CREATE FUNCTION reel_order_create(
  p_customer_id    text,
  p_customer_name  text,
  p_customer_email text,
  p_customer_phone text,
  p_locale         text,
  p_package_code   text,
  p_notes          text,
  p_storage_path   text,
  p_file_name      text,
  p_mime_type      text,
  p_file_size      integer
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_package packages%ROWTYPE;
  v_id      uuid;
BEGIN
  SELECT * INTO v_package FROM packages WHERE code = p_package_code AND kind = 'reels' AND is_active;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'PACKAGE_NOT_FOUND');
  END IF;
  IF p_customer_phone IS NULL OR p_customer_phone !~ '^\+?[0-9]{8,15}$' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'MISSING_PHONE');
  END IF;
  IF char_length(p_notes) > 1000 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOTES_TOO_LONG');
  END IF;

  BEGIN
    INSERT INTO reel_orders (
      customer_id, customer_name, customer_email, customer_phone, customer_locale,
      package_code, price_egp, notes, storage_path, file_name, mime_type, file_size
    ) VALUES (
      p_customer_id, p_customer_name, p_customer_email, p_customer_phone,
      CASE WHEN p_locale = 'en' THEN 'en' ELSE 'ar' END,
      v_package.code, v_package.price_egp, NULLIF(btrim(p_notes), ''),
      p_storage_path, p_file_name, p_mime_type, p_file_size
    )
    RETURNING id INTO v_id;
  EXCEPTION
    WHEN unique_violation THEN
      RETURN jsonb_build_object('ok', false, 'error', 'ORDER_PENDING');
  END;

  RETURN jsonb_build_object('ok', true, 'order_id', v_id, 'price_egp', v_package.price_egp);
END;
$$;

-- The admin's decision. Once decided, an order never changes again.
CREATE FUNCTION reel_order_decide(
  p_order_id uuid,
  p_admin_id text,
  p_decision text,
  p_reason   text
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_order reel_orders%ROWTYPE;
BEGIN
  IF p_decision NOT IN ('confirmed', 'rejected') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'INVALID_DECISION');
  END IF;
  IF p_decision = 'rejected' AND char_length(btrim(COALESCE(p_reason, ''))) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'REASON_REQUIRED');
  END IF;

  SELECT * INTO v_order FROM reel_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_FOUND');
  END IF;
  IF v_order.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'ALREADY_DECIDED');
  END IF;

  UPDATE reel_orders
  SET status = p_decision,
      rejection_reason = CASE WHEN p_decision = 'rejected' THEN btrim(p_reason) END,
      decided_by = p_admin_id,
      decided_at = now()
  WHERE id = p_order_id;

  RETURN jsonb_build_object('ok', true, 'status', p_decision);
END;
$$;

REVOKE ALL ON FUNCTION reel_order_create(text, text, text, text, text, text, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION reel_order_create(text, text, text, text, text, text, text, text, text, text, integer) TO service_role;
REVOKE ALL ON FUNCTION reel_order_decide(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION reel_order_decide(uuid, text, text, text) TO service_role;

COMMIT;
