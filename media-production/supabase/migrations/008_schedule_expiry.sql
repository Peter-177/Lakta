-- Migration 008: run unpaid-hold expiry inside Supabase with pg_cron.
-- No web server or external scheduler is needed (spec FR-024: at least every 5 minutes).
-- Rollback: SELECT cron.unschedule('expire-overdue-bookings');

CREATE EXTENSION IF NOT EXISTS pg_cron;

-- cron.schedule replaces an existing job with the same name, so this is re-runnable.
SELECT cron.schedule(
  'expire-overdue-bookings',
  '* * * * *',
  'SELECT public.booking_expire_overdue();'
);
