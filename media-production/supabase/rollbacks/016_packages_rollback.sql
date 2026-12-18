-- Rollback of migration 016: removes booking_create_package, bookings.package_code,
-- booking_sessions.is_package (the 2-hour minimum applies to every session again) and the
-- table packages. It stops, changing nothing, while any booking was made with a package:
-- their price would lose its name. Normal bookings are not touched. Run the rollback of 017
-- (reels orders) first: its table names the packages.

BEGIN;

DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM bookings WHERE package_code IS NOT NULL) THEN
    RAISE EXCEPTION 'Stopped, nothing changed: some bookings were made with a package.';
  END IF;
END
$guard$;

DROP FUNCTION booking_create_package(uuid, text, timestamptz[], text, text, text, text, text);
ALTER TABLE booking_sessions DROP CONSTRAINT chk_session_minimum;
ALTER TABLE booking_sessions DROP COLUMN is_package;
ALTER TABLE booking_sessions ADD CONSTRAINT chk_session_minimum CHECK (end_utc - start_utc >= interval '2 hours');
ALTER TABLE bookings DROP COLUMN package_code;
DROP TABLE packages;

COMMIT;
