-- Clear ALL booking and money data from the Supabase project. IRREVERSIBLE.
-- Run by the owner in the SQL Editor, only before real customers. Written 2026-12-02.
--
-- Removes: bookings, sessions, audit logs, payment receipts rows, refund records,
-- email logs, wallets, wallet entries and top-up requests.
-- Keeps: studios, schedules, settings (the studio itself) and every sign-in account.
--
-- The wallet tables refuse delete and truncate by design. session_replication_role =
-- replica switches those guards off for this one transaction only (SET LOCAL).
-- If the SQL Editor refuses that setting, stop and send the message.
--
-- Receipt FILES are not removed by SQL: delete them in the dashboard,
-- Storage > payment-proofs (select all, delete). Do that after this script.
--
-- 1. Run the counts first and check them. 2. Run the block from BEGIN to COMMIT.

SELECT 'bookings' AS t, count(*) FROM bookings
UNION ALL SELECT 'wallet_entries', count(*) FROM wallet_entries
UNION ALL SELECT 'wallet_topups', count(*) FROM wallet_topups
UNION ALL SELECT 'wallets', count(*) FROM wallets
UNION ALL SELECT 'files in payment-proofs', count(*) FROM storage.objects WHERE bucket_id = 'payment-proofs';

BEGIN;
SET LOCAL session_replication_role = replica;
TRUNCATE wallet_entries, wallets, wallet_topups, notification_logs, refund_records,
         booking_audit_logs, payment_proofs, booking_sessions, bookings;
COMMIT;

-- Every count here must be 0 (studios must still be 1 or more).
SELECT 'bookings' AS t, count(*) FROM bookings
UNION ALL SELECT 'booking_sessions', count(*) FROM booking_sessions
UNION ALL SELECT 'wallet_entries', count(*) FROM wallet_entries
UNION ALL SELECT 'wallets', count(*) FROM wallets
UNION ALL SELECT 'wallet_topups', count(*) FROM wallet_topups
UNION ALL SELECT 'notification_logs', count(*) FROM notification_logs
UNION ALL SELECT 'studios (kept)', count(*) FROM studios;
