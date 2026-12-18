-- Puts back the session of every booking that has none (found 2026-12-18: the table was
-- emptied at 16:08:59 UTC, the bookings were kept). Run by the owner in the SQL Editor.
--
-- Each of those bookings held one continuous session (slot_start_utc to slot_end_utc), as
-- migration 009 assumed for older bookings; a package booking may be one hour (is_package).
-- is_active is set by the table's own trigger from the booking status, so an expired
-- booking's session holds no time and a confirmed one blocks the calendar again.
--
-- 1. Run the first SELECT and check the list. 2. Run the block from BEGIN to COMMIT.

SELECT b.id, b.status, b.package_code, b.slot_start_utc, b.slot_end_utc
FROM bookings b
WHERE NOT EXISTS (SELECT 1 FROM booking_sessions s WHERE s.booking_id = b.id);

BEGIN;
INSERT INTO booking_sessions (booking_id, studio_id, start_utc, end_utc, is_package)
SELECT b.id, b.studio_id, b.slot_start_utc, b.slot_end_utc, b.package_code IS NOT NULL
FROM bookings b
WHERE NOT EXISTS (SELECT 1 FROM booking_sessions s WHERE s.booking_id = b.id);
COMMIT;

-- Must return no rows.
SELECT b.id FROM bookings b
WHERE NOT EXISTS (SELECT 1 FROM booking_sessions s WHERE s.booking_id = b.id);
