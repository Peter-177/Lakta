// AI-authored (Claude Code), feature 009.
/** Wallet test data on top of `booking-db.ts`. Works on PGlite. */
import { randomUUID } from 'crypto';
import { STUDIO_ID, type BookingDb } from './booking-db';

async function insert(bdb: BookingDb, table: string, values: Record<string, unknown>): Promise<string> {
  const keys = Object.keys(values);
  const row = await bdb.row<{ id: string }>(
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    keys.map((key) => values[key]),
  );
  return row.id;
}

// ---------------------------------------------------------------------------
// Direct rows, written as the database owner (schema tests only)
// ---------------------------------------------------------------------------

export const addTopup = (bdb: BookingDb, customerId: string, over: Record<string, unknown> = {}) =>
  insert(bdb, 'wallet_topups', {
    customer_id: customerId,
    customer_name: 'Test Customer',
    customer_email: 'customer@example.com',
    customer_locale: 'en',
    declared_amount_egp: 500,
    storage_path: `topups/${randomUUID()}.png`,
    file_name: 'receipt.png',
    mime_type: 'image/png',
    file_size_bytes: 1234,
    ...over,
  });

export const approveRow = (bdb: BookingDb, topupId: string, amount: number, reference: string = randomUUID()) =>
  bdb.db.query(
    `UPDATE wallet_topups SET status = 'approved', received_amount_egp = $2, transfer_reference = $3,
       decided_by = 'admin_1', decided_at = now() WHERE id = $1`,
    [topupId, amount, reference],
  );

export const addEntry = (bdb: BookingDb, values: Record<string, unknown>) =>
  insert(bdb, 'wallet_entries', { actor_id: values.actor_type === 'admin' ? 'admin_1' : values.customer_id, ...values });

// ---------------------------------------------------------------------------
// The wallet functions, called with the application's rights
// ---------------------------------------------------------------------------

export type WalletData = Record<string, unknown> & { ok: boolean; error?: string };

/** Calls a database function as `service_role`, as the app does. */
export async function call<T extends WalletData = WalletData>(
  bdb: BookingDb,
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const keys = Object.keys(args);
  const list = keys.map((key, i) => `${key} => $${i + 1}`).join(', ');
  return bdb.db.transaction(async (tx) => {
    await tx.exec('SET LOCAL ROLE service_role');
    const result = await tx.query<{ result: T }>(
      `SELECT ${name}(${list}) AS result`,
      keys.map((key) => args[key]),
    );
    return result.rows[0]!.result;
  });
}

export const topupArgs = (customerId: string, over: Record<string, unknown> = {}) => ({
  p_customer_id: customerId,
  p_customer_name: 'Test Customer',
  p_customer_email: 'customer@example.com',
  p_locale: 'en',
  p_declared_amount: 1000,
  p_storage_path: `topups/${randomUUID()}.png`,
  p_file_name: 'receipt.png',
  p_mime_type: 'image/png',
  p_file_size: 1234,
  ...over,
});

export const requestTopup = (bdb: BookingDb, customerId: string, over: Record<string, unknown> = {}) =>
  call<WalletData & { topup_id: string }>(bdb, 'wallet_topup_request', topupArgs(customerId, over));

export const approveTopup = (bdb: BookingDb, topupId: string, amount: number | null, reference: string | null = randomUUID()) =>
  call(bdb, 'wallet_topup_approve', {
    p_topup_id: topupId, p_admin_id: 'admin_1', p_received_amount: amount, p_reference: reference,
  });

/** Money in a customer's balance, through a request and its approval. */
export async function addMoney(bdb: BookingDb, customerId: string, amount: number) {
  const request = await requestTopup(bdb, customerId, { p_declared_amount: amount });
  const approved = await approveTopup(bdb, request.topup_id, amount);
  if (!approved.ok) throw new Error(`Could not add money: ${approved.error}`);
}

/** The inputs of booking_pay_with_balance, expecting the starting price of 200 per hour. */
export const payArgs = (customerId: string, hourStarts: (string | null)[], over: Record<string, unknown> = {}) => ({
  p_studio_id: STUDIO_ID,
  p_customer_id: customerId,
  p_hour_starts: hourStarts,
  p_customer_name: 'Test Customer',
  p_customer_email: 'customer@example.com',
  p_customer_phone: '01012345678',
  p_locale: 'en',
  p_expected_total: hourStarts.length * 200,
  p_request_id: randomUUID(),
  ...over,
});

export type PaidData = WalletData & {
  booking_id: string;
  reference_code: string;
  total_paid_egp: number;
  balance_egp: number;
};

export const pay = (bdb: BookingDb, customerId: string, hourStarts: string[], over: Record<string, unknown> = {}) =>
  call<PaidData>(bdb, 'booking_pay_with_balance', payArgs(customerId, hourStarts, over));

export const cancelBalance = (bdb: BookingDb, bookingId: string, accepted: number | null, customerId = 'user_a', reason: string | null = null) =>
  call(bdb, 'booking_cancel_balance', {
    p_booking_id: bookingId, p_customer_id: customerId, p_accepted_return: accepted, p_reason: reason,
  });

export const payBackArgs = (customerId: string, amount: number | null, over: Record<string, unknown> = {}) => ({
  p_customer_id: customerId,
  p_admin_id: 'admin_1',
  p_amount: amount,
  p_reference: `OUT-${randomUUID()}`,
  p_reason: 'The customer asked for the money',
  p_request_id: randomUUID(),
  ...over,
});

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

/** What a refusal must leave untouched. */
export async function moneySnapshot(bdb: BookingDb) {
  return bdb.row(
    `SELECT
       (SELECT json_agg(row_to_json(w) ORDER BY customer_id) FROM wallets w WHERE balance_egp <> 0) AS wallets,
       (SELECT count(*)::int FROM wallet_entries) AS entries,
       (SELECT json_agg(row_to_json(t) ORDER BY id) FROM wallet_topups t) AS topups,
       (SELECT json_agg(row_to_json(b) ORDER BY id) FROM bookings b) AS bookings,
       (SELECT count(*)::int FROM refund_records) AS refunds,
       (SELECT count(*)::int FROM booking_audit_logs) AS audit`,
  );
}

export async function balanceOf(bdb: BookingDb, customerId: string): Promise<number> {
  const row = await bdb.row<{ b: number } | undefined>(
    'SELECT balance_egp AS b FROM wallets WHERE customer_id = $1',
    [customerId],
  );
  return row?.b ?? 0;
}

/** SQL that lists every customer whose history disagrees with the balance. FR-003. */
export const LEDGER_PROBLEMS_SQL = `
  SELECT w.customer_id, 'balance differs from the history' AS problem
  FROM wallets w LEFT JOIN wallet_entries e ON e.customer_id = w.customer_id
  GROUP BY w.customer_id, w.balance_egp
  HAVING w.balance_egp <> COALESCE(sum(e.amount_egp), 0)
  UNION ALL
  SELECT customer_id, 'a resulting balance differs from the history up to it'
  FROM (
    SELECT customer_id, balance_after_egp,
           sum(amount_egp) OVER (PARTITION BY customer_id ORDER BY seq) AS running
    FROM wallet_entries
  ) AS h
  WHERE balance_after_egp <> running`;

export const ledgerProblems = async (bdb: BookingDb) => (await bdb.db.query(LEDGER_PROBLEMS_SQL)).rows;
