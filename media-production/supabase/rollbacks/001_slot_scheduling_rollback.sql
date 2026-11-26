-- Rollback for migration 001
DROP TRIGGER IF EXISTS bookings_set_updated_at ON bookings;
DROP FUNCTION IF EXISTS set_updated_at();
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS studio_schedules;
DROP TABLE IF EXISTS studios;
DROP TYPE  IF EXISTS booking_status;
