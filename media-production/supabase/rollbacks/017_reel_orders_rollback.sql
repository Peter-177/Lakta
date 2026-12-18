-- Rollback of migration 017: removes the reels orders. It stops, changing nothing, while any
-- order exists: each one is money a customer sent. Their receipt files stay in storage.

BEGIN;

DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM reel_orders) THEN
    RAISE EXCEPTION 'Stopped, nothing changed: reels orders exist.';
  END IF;
END
$guard$;

DROP FUNCTION reel_order_decide(uuid, text, text, text);
DROP FUNCTION reel_order_create(text, text, text, text, text, text, text, text, text, text, integer);
DROP TABLE reel_orders;

COMMIT;
