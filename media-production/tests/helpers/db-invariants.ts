// AI-authored (Claude Code), feature 009.
/** What must be true of the booking and money data after any race. Returns no row. */
import { LEDGER_PROBLEMS_SQL } from './wallet-db';

export const DATA_PROBLEMS_SQL = `
  SELECT a.booking_id::text AS what, 'two active sessions overlap' AS problem
  FROM booking_sessions a JOIN booking_sessions b
    ON a.id < b.id AND a.studio_id = b.studio_id AND a.is_active AND b.is_active
   AND a.start_utc < b.end_utc AND b.start_utc < a.end_utc
  UNION ALL
  SELECT b.id::text, 'a session does not follow its booking status'
  FROM bookings b JOIN booking_sessions s ON s.booking_id = b.id
  WHERE s.is_active IS DISTINCT FROM (b.status IN ('awaiting_payment', 'proof_uploaded', 'confirmed'))
  UNION ALL
  SELECT b.id::text, 'a booking has no session'
  FROM bookings b WHERE NOT EXISTS (SELECT 1 FROM booking_sessions s WHERE s.booking_id = b.id)
  UNION ALL
  SELECT b.id::text, 'a booking under review has no single current receipt'
  FROM bookings b
  WHERE b.status = 'proof_uploaded'
    AND (SELECT count(*) FROM payment_proofs p WHERE p.booking_id = b.id AND p.is_current) <> 1
  UNION ALL
  SELECT r.booking_id::text, 'a refund that its booking does not allow'
  FROM refund_records r JOIN bookings b ON b.id = r.booking_id
  WHERE b.status <> 'cancelled_refundable' OR b.payment_method <> 'receipt'
  UNION ALL
  SELECT booking_id::text, 'two refunds for one booking'
  FROM refund_records GROUP BY booking_id HAVING count(*) > 1
  UNION ALL
  SELECT customer_id, 'a balance below zero' FROM wallets WHERE balance_egp < 0
  UNION ALL
  SELECT b.id::text, 'a balance booking was not paid exactly once'
  FROM bookings b
  WHERE b.payment_method = 'balance'
    AND (SELECT count(*) FROM wallet_entries e WHERE e.booking_id = b.id AND e.type = 'booking_payment'
           AND e.amount_egp = -b.total_paid_egp) <> 1`;

/** Both checks, as the rows that break a rule. */
export async function dataProblems(query: (sql: string) => Promise<{ rows: unknown[] }>) {
  const data = await query(DATA_PROBLEMS_SQL);
  const ledger = await query(LEDGER_PROBLEMS_SQL);
  return [...data.rows, ...ledger.rows];
}
