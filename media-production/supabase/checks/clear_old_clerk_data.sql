-- Delete the data made before the move to Google sign-in. IRREVERSIBLE.
-- Run by the owner in the SQL Editor. Written 2026-12-10.
--
-- Removes only rows whose customer is an old Clerk id (it starts with "user_"): their
-- bookings, times, receipt rows, history, refunds, email logs, balance and top-ups.
-- Keeps every booking made with a Google account, the studio and the sign-in accounts.
--
-- The wallet tables refuse delete by design. session_replication_role = replica switches
-- the guards off for this one transaction only. It also switches off cascades, so every
-- table is cleared by name below. If the SQL Editor refuses the setting, stop.

BEGIN;
SET LOCAL session_replication_role = replica;

DELETE FROM notification_logs
 WHERE booking_id IN (SELECT id FROM bookings WHERE starts_with(customer_id, 'user_'))
    OR topup_id IN (SELECT id FROM wallet_topups WHERE starts_with(customer_id, 'user_'));
DELETE FROM booking_audit_logs
 WHERE booking_id IN (SELECT id FROM bookings WHERE starts_with(customer_id, 'user_'));
DELETE FROM refund_records
 WHERE booking_id IN (SELECT id FROM bookings WHERE starts_with(customer_id, 'user_'));
DELETE FROM payment_proofs
 WHERE booking_id IN (SELECT id FROM bookings WHERE starts_with(customer_id, 'user_'));
DELETE FROM booking_sessions
 WHERE booking_id IN (SELECT id FROM bookings WHERE starts_with(customer_id, 'user_'));

DELETE FROM wallet_entries WHERE starts_with(customer_id, 'user_');
DELETE FROM wallet_topups  WHERE starts_with(customer_id, 'user_');
DELETE FROM wallets        WHERE starts_with(customer_id, 'user_');

DELETE FROM bookings WHERE starts_with(customer_id, 'user_');

COMMIT;

-- Check: what is left. On 2026-12-10 this should show 1 booking (made with Google).
SELECT customer_name, status, created_at FROM bookings ORDER BY created_at;
