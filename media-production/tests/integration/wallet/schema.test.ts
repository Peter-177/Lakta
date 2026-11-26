// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/**
 * T031: the wallet tables keep money rules themselves (FR-001 to FR-003, FR-029).
 * Rows are written here as the database owner, so each rule is tested without the
 * functions that normally write them. Constraint names say which rule refused.
 */
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingDb, futureHours, reserve, STUDIO_ID, type BookingDb } from '../../helpers/booking-db';
import { addEntry, addTopup, approveRow, balanceOf, ledgerProblems } from '../../helpers/wallet-db';

let bdb: BookingDb;

beforeAll(async () => {
  bdb = await createBookingDb();
}, 60_000);
beforeEach(async () => {
  await bdb.reset();
});
afterAll(async () => {
  await bdb.db.close();
});

const query = (sql: string, params: unknown[] = []) => bdb.db.query(sql, params);

/** Runs one statement as a database role, then rolls everything back. */
async function asRole(role: string, sql: string) {
  await bdb.db.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE ${role}`);
    await tx.query(sql);
    await tx.rollback();
  });
}

/** Money in the wallet, made the only way the tables allow. */
async function funded(customer: string, amount = 1000) {
  const topup = await addTopup(bdb, customer);
  await approveRow(bdb, topup, amount);
  await addEntry(bdb, { customer_id: customer, type: 'top_up', amount_egp: amount, topup_id: topup, actor_type: 'admin' });
  return topup;
}

const payBack = (customer: string, amount: number, over: Record<string, unknown> = {}) =>
  addEntry(bdb, {
    customer_id: customer, type: 'pay_back', amount_egp: -amount, actor_type: 'admin',
    transfer_reference: `OUT-${randomUUID()}`, reason: 'asked', request_id: randomUUID(), ...over,
  });

describe('hourly price', () => {
  it('starts at 200 EGP', async () => {
    const studio = await bdb.row<{ p: number }>('SELECT hour_price_egp AS p FROM studios WHERE id = $1', [STUDIO_ID]);
    expect(studio.p).toBe(200);
  });

  it('is never below the 100 EGP deposit and never missing', async () => {
    await expect(query('UPDATE studios SET hour_price_egp = 99')).rejects.toThrow(/chk_hour_price/);
    await expect(query('UPDATE studios SET hour_price_egp = NULL')).rejects.toThrow(/null value/);
    await query('UPDATE studios SET hour_price_egp = 100');
    await query('UPDATE studios SET hour_price_egp = 200');
  });
});

describe('payment columns of bookings', () => {
  let id: string;
  beforeEach(async () => {
    id = (await reserve(bdb, 'user_a')).booking_id;
  });

  const set = (assignments: string) => query(`UPDATE bookings SET ${assignments} WHERE id = $1`, [id]);
  const asBalance = "payment_method = 'balance', status = 'confirmed', expires_at = NULL, hour_price_egp = 200, total_paid_egp = 400";

  it('treats every earlier booking as paid by receipt', async () => {
    const row = await bdb.row('SELECT payment_method, hour_price_egp, total_paid_egp FROM bookings WHERE id = $1', [id]);
    expect(row).toEqual({ payment_method: 'receipt', hour_price_egp: null, total_paid_egp: null });
  });

  it('knows two payment methods only', async () => {
    await expect(set("payment_method = 'card'")).rejects.toThrow(/chk_payment_method/);
  });

  it('keeps wallet amounts off receipt bookings', async () => {
    await expect(set('total_paid_egp = 400')).rejects.toThrow(/chk_receipt_has_no_wallet_fields/);
    await expect(set('hour_price_egp = 200')).rejects.toThrow(/chk_receipt_has_no_wallet_fields/);
    await expect(set('returned_egp = 0, kept_egp = 0')).rejects.toThrow(/chk_receipt_has_no_wallet_fields/);
  });

  it('needs the price and the total on a balance booking', async () => {
    await set(asBalance);
    await expect(set('hour_price_egp = NULL')).rejects.toThrow(/chk_balance_price/);
    await expect(set('total_paid_egp = NULL')).rejects.toThrow(/chk_balance_price/);
    await expect(set('hour_price_egp = 99')).rejects.toThrow(/chk_balance_price/);
    await expect(set('total_paid_egp = 0')).rejects.toThrow(/chk_balance_price/);
  });

  it('never leaves a balance booking waiting for a receipt', async () => {
    await set(asBalance);
    for (const status of ['awaiting_payment', 'proof_uploaded', 'expired']) {
      await expect(set(`status = '${status}'`), status).rejects.toThrow(/chk_balance_status/);
    }
  });

  it('splits a cancelled balance booking into returned and kept amounts that add up', async () => {
    await set(asBalance);
    await expect(set('returned_egp = 400, kept_egp = 0')).rejects.toThrow(/chk_balance_split/);
    await expect(set("status = 'cancelled_refundable'")).rejects.toThrow(/chk_balance_split/);
    await expect(set("status = 'cancelled_refundable', returned_egp = 300, kept_egp = 0")).rejects.toThrow(/chk_balance_split/);
    await expect(set("status = 'cancelled_refundable', returned_egp = 400")).rejects.toThrow(/chk_balance_split/);
    await expect(set("status = 'cancelled_forfeited', returned_egp = -100, kept_egp = 500")).rejects.toThrow(/chk_balance_split/);
    await set("status = 'cancelled_forfeited', returned_egp = 200, kept_egp = 200");
  });

  it('uses a request id once', async () => {
    const other = (await reserve(bdb, 'user_b', futureHours(6))).booking_id;
    const request = randomUUID();
    await query('UPDATE bookings SET client_request_id = $2 WHERE id = $1', [id, request]);
    await expect(
      query('UPDATE bookings SET client_request_id = $2 WHERE id = $1', [other, request]),
    ).rejects.toThrow(/idx_bookings_client_request/);
  });
});

describe('top-up requests', () => {
  it('needs a whole amount of at least 1 and a known language and image type', async () => {
    await expect(addTopup(bdb, 'user_a', { declared_amount_egp: 0 })).rejects.toThrow(/chk_topup_declared/);
    await expect(addTopup(bdb, 'user_a', { customer_locale: 'fr' })).rejects.toThrow(/chk_topup_locale/);
    await expect(addTopup(bdb, 'user_a', { mime_type: 'application/pdf' })).rejects.toThrow(/chk_topup_file/);
    await expect(addTopup(bdb, 'user_a', { file_size_bytes: 10 * 1024 * 1024 + 1 })).rejects.toThrow(/chk_topup_file/);
    await expect(addTopup(bdb, '   ')).rejects.toThrow(/chk_topup_customer/);
  });

  it('keeps one waiting request per customer', async () => {
    const first = await addTopup(bdb, 'user_a');
    await expect(addTopup(bdb, 'user_a')).rejects.toThrow(/idx_one_pending_topup_per_customer/);
    await addTopup(bdb, 'user_b');
    await approveRow(bdb, first, 500);
    await addTopup(bdb, 'user_a');
  });

  it('starts every request as pending', async () => {
    await expect(
      addTopup(bdb, 'user_a', { status: 'rejected', rejection_reason: 'x', decided_by: 'admin_1', decided_at: new Date() }),
    ).rejects.toThrow(/must be pending/);
  });

  const decide = (id: string, assignments: string) => query(`UPDATE wallet_topups SET ${assignments} WHERE id = $1`, [id]);

  it('approves only with an amount, a reference and who decided', async () => {
    const id = await addTopup(bdb, 'user_a');
    const who = "decided_by = 'admin_1', decided_at = now()";
    await expect(decide(id, `status = 'approved', transfer_reference = 'R1', ${who}`)).rejects.toThrow(/chk_topup_approved/);
    await expect(decide(id, `status = 'approved', received_amount_egp = 100, ${who}`)).rejects.toThrow(/chk_topup_approved/);
    await expect(decide(id, `status = 'approved', received_amount_egp = 100, transfer_reference = ' ', ${who}`)).rejects.toThrow(/chk_topup_approved/);
    await expect(decide(id, `status = 'approved', received_amount_egp = 0, transfer_reference = 'R1', ${who}`)).rejects.toThrow(/chk_topup_approved/);
    await expect(decide(id, "status = 'approved', received_amount_egp = 100, transfer_reference = 'R1'")).rejects.toThrow(/chk_topup_decided/);
    await expect(decide(id, 'received_amount_egp = 100')).rejects.toThrow(/chk_topup_approved/);
  });

  it('rejects only with a reason', async () => {
    const id = await addTopup(bdb, 'user_a');
    const who = "decided_by = 'admin_1', decided_at = now()";
    await expect(decide(id, `status = 'rejected', ${who}`)).rejects.toThrow(/chk_topup_rejected/);
    await expect(decide(id, `status = 'rejected', rejection_reason = '  ', ${who}`)).rejects.toThrow(/chk_topup_rejected/);
    await expect(decide(id, `status = 'cancelled', ${who}`)).rejects.toThrow(/chk_topup_status/);
    await expect(decide(id, "decided_by = 'admin_1'")).rejects.toThrow(/chk_topup_decided/);
  });

  it('credits one transfer reference once, ignoring spaces and letter case', async () => {
    await approveRow(bdb, await addTopup(bdb, 'user_a'), 100, 'ab-123');
    await expect(approveRow(bdb, await addTopup(bdb, 'user_b'), 100, '  AB-123 ')).rejects.toThrow(/idx_topup_reference/);
  });

  it('never changes or removes a decided request', async () => {
    const id = await addTopup(bdb, 'user_a');
    await approveRow(bdb, id, 500);
    await expect(decide(id, 'received_amount_egp = 900')).rejects.toThrow(/never changes/);
    await expect(decide(id, "status = 'pending'")).rejects.toThrow(/never changes/);
    await expect(query('DELETE FROM wallet_topups WHERE id = $1', [id])).rejects.toThrow(/never/);
    await expect(query('TRUNCATE wallet_topups CASCADE')).rejects.toThrow(/never|append-only/);
  });

  it('never changes what the customer sent while it waits', async () => {
    const id = await addTopup(bdb, 'user_a');
    for (const change of ["customer_id = 'user_b'", 'declared_amount_egp = 5000', "storage_path = 'topups/other.png'", "created_at = now() - interval '1 day'"]) {
      await expect(decide(id, change), change).rejects.toThrow(/details never change/);
    }
  });

  it('never stores one receipt file twice', async () => {
    await addTopup(bdb, 'user_a', { storage_path: 'topups/same.png' });
    await expect(addTopup(bdb, 'user_b', { storage_path: 'topups/same.png' })).rejects.toThrow(/storage_path/);
  });
});

describe('wallet history', () => {
  it('sets the balance and stamps each entry with the result', async () => {
    await funded('user_a', 1000);
    await payBack('user_a', 300);

    expect(await balanceOf(bdb, 'user_a')).toBe(700);
    const entries = await query(
      "SELECT amount_egp, balance_after_egp FROM wallet_entries WHERE customer_id = 'user_a' ORDER BY seq",
    );
    expect(entries.rows).toEqual([
      { amount_egp: 1000, balance_after_egp: 1000 },
      { amount_egp: -300, balance_after_egp: 700 },
    ]);
    expect(await ledgerProblems(bdb)).toEqual([]);
  });

  it('ignores a resulting balance, order or time chosen by the writer', async () => {
    await funded('user_a', 500);
    await payBack('user_a', 100, { balance_after_egp: 99999, seq: -5, created_at: new Date('2000-01-01') });
    const last = await bdb.row<{ balance_after_egp: number; newest: boolean; recent: boolean }>(
      `SELECT balance_after_egp, seq = (SELECT max(seq) FROM wallet_entries) AS newest,
              created_at > now() - interval '1 minute' AS recent
       FROM wallet_entries WHERE type = 'pay_back'`,
    );
    expect(last).toEqual({ balance_after_egp: 400, newest: true, recent: true });
  });

  it('never goes below zero, and a refused entry changes nothing', async () => {
    await funded('user_a', 100);
    await expect(payBack('user_a', 101)).rejects.toThrow(/chk_entry_balance/);
    await expect(payBack('user_new', 1)).rejects.toThrow(/chk_entry_balance/);
    expect(await balanceOf(bdb, 'user_a')).toBe(100);
    expect(await ledgerProblems(bdb)).toEqual([]);
    await payBack('user_a', 100);
    expect(await balanceOf(bdb, 'user_a')).toBe(0);
  });

  it('does not move the balance for a row that is skipped', async () => {
    await funded('user_a', 500);
    const request = randomUUID();
    await payBack('user_a', 100, { request_id: request });
    await query(
      `INSERT INTO wallet_entries (customer_id, type, amount_egp, actor_type, actor_id, transfer_reference, reason, request_id)
       VALUES ('user_a', 'pay_back', -100, 'admin', 'admin_1', 'OTHER', 'again', $1) ON CONFLICT DO NOTHING`,
      [request],
    );
    expect(await balanceOf(bdb, 'user_a')).toBe(400);
    expect(await ledgerProblems(bdb)).toEqual([]);
  });

  it('refuses a statement that would stamp a wrong resulting balance', async () => {
    await funded('user_a', 500);
    await expect(
      query(
        `INSERT INTO wallet_entries (customer_id, type, amount_egp, actor_type, actor_id, transfer_reference, reason, request_id)
         VALUES ('user_a', 'pay_back', -100, 'admin', 'admin_1', 'X1', 'r', gen_random_uuid()),
                ('user_a', 'pay_back', -100, 'admin', 'admin_1', 'X2', 'r', gen_random_uuid())`,
      ),
    ).rejects.toThrow(/one wallet entry at a time/i);
    expect(await balanceOf(bdb, 'user_a')).toBe(500);
  });

  it('is append-only, even for the database owner', async () => {
    await funded('user_a', 500);
    await expect(query('UPDATE wallet_entries SET amount_egp = 900')).rejects.toThrow(/append-only/);
    await expect(query('DELETE FROM wallet_entries')).rejects.toThrow(/append-only/);
    await expect(query('TRUNCATE wallet_entries')).rejects.toThrow(/append-only/);
  });

  it('lets nothing but an entry change a balance', async () => {
    await funded('user_a', 500);
    await expect(query('UPDATE wallets SET balance_egp = 9999')).rejects.toThrow(/only through wallet entries/);
    await expect(query("INSERT INTO wallets (customer_id, balance_egp) VALUES ('user_z', 50)")).rejects.toThrow(/only through wallet entries/);
    await expect(query("DELETE FROM wallets WHERE customer_id = 'user_a'")).rejects.toThrow(/only through wallet entries|never removed/);
    await expect(query('TRUNCATE wallets CASCADE')).rejects.toThrow(/only through wallet entries|never|append-only/);
    expect(await balanceOf(bdb, 'user_a')).toBe(500);
  });

  it('accepts only the four kinds of change, each with its own sign and actor', async () => {
    await funded('user_a', 500);
    await expect(payBack('user_a', 10, { type: 'gift' })).rejects.toThrow(/chk_entry_(type|sign|actor)/);
    await expect(payBack('user_a', 0)).rejects.toThrow(/chk_entry_sign/);
    await expect(payBack('user_a', -10)).rejects.toThrow(/chk_entry_sign/);
    await expect(payBack('user_a', 10, { actor_type: 'customer' })).rejects.toThrow(/chk_entry_actor/);
    await expect(payBack('user_a', 10, { actor_id: ' ' })).rejects.toThrow(/chk_entry_actor/);
  });

  it('needs a reference, a reason and a request id to pay money back', async () => {
    await funded('user_a', 500);
    for (const missing of ['transfer_reference', 'reason', 'request_id']) {
      await expect(payBack('user_a', 10, { [missing]: null }), missing).rejects.toThrow(/chk_entry_pay_back_details/);
    }
    await expect(payBack('user_a', 10, { reason: '   ' })).rejects.toThrow(/chk_entry_pay_back_details/);
  });

  it('pays one outgoing reference and one request once', async () => {
    await funded('user_a', 500);
    const request = randomUUID();
    await payBack('user_a', 10, { transfer_reference: 'out-1', request_id: request });
    await expect(payBack('user_a', 10, { transfer_reference: ' OUT-1 ' })).rejects.toThrow(/idx_pay_back_reference/);
    await expect(payBack('user_a', 10, { request_id: request })).rejects.toThrow(/idx_entry_request_id/);
  });

  it('ties each kind of change to its own record, once, for the same customer', async () => {
    const topup = await funded('user_a', 500);
    const again = {
      customer_id: 'user_a', type: 'top_up', amount_egp: 500, actor_type: 'admin', topup_id: topup,
    };
    await expect(addEntry(bdb, again)).rejects.toThrow(/idx_one_entry_per_topup/);
    await expect(addEntry(bdb, { ...again, topup_id: null })).rejects.toThrow(/chk_entry_topup_link/);
    const unused = await addTopup(bdb, 'user_a');
    await expect(addEntry(bdb, { ...again, customer_id: 'user_b', topup_id: unused })).rejects.toThrow(/wallet_entries_topup_fkey/);
    await expect(payBack('user_a', 10, { topup_id: unused })).rejects.toThrow(/chk_entry_topup_link/);

    const booking = (await reserve(bdb, 'user_a')).booking_id;
    const payment = {
      customer_id: 'user_a', type: 'booking_payment', amount_egp: -200, actor_type: 'customer', booking_id: booking,
    };
    await expect(addEntry(bdb, { ...payment, booking_id: null })).rejects.toThrow(/chk_entry_booking_link/);
    await expect(payBack('user_a', 10, { booking_id: booking })).rejects.toThrow(/chk_entry_booking_link/);
    await funded('user_b', 500);
    await expect(addEntry(bdb, { ...payment, customer_id: 'user_b' })).rejects.toThrow(/wallet_entries_booking_fkey/);
    await addEntry(bdb, payment);
    await expect(addEntry(bdb, payment)).rejects.toThrow(/idx_one_entry_per_booking_and_type/);
    await addEntry(bdb, { ...payment, type: 'cancellation_return', amount_egp: 200 });
    await expect(addEntry(bdb, { ...payment, type: 'cancellation_return', amount_egp: 200 })).rejects.toThrow(/idx_one_entry_per_booking_and_type/);
    expect(await ledgerProblems(bdb)).toEqual([]);
  });

  it('keeps a booking that has money records', async () => {
    await funded('user_a', 500);
    const booking = (await reserve(bdb, 'user_a')).booking_id;
    await addEntry(bdb, { customer_id: 'user_a', type: 'booking_payment', amount_egp: -200, actor_type: 'customer', booking_id: booking });
    await query('DELETE FROM booking_audit_logs WHERE booking_id = $1', [booking]);
    await expect(query('DELETE FROM bookings WHERE id = $1', [booking])).rejects.toThrow(/wallet_entries_booking_fkey/);
  });
});

describe('who can reach the wallet', () => {
  const tables = ['wallets', 'wallet_entries', 'wallet_topups'];

  it.each(tables)('turns row level security on for %s, with no policy', async (table) => {
    const row = await bdb.row<{ rls: boolean; policies: number }>(
      `SELECT relrowsecurity AS rls, (SELECT count(*)::int FROM pg_policies WHERE tablename = $1) AS policies
       FROM pg_class WHERE oid = $1::regclass`,
      [table],
    );
    expect(row).toEqual({ rls: true, policies: 0 });
  });

  it.each(tables)('gives the server read access only to %s', async (table) => {
    await asRole('service_role', `SELECT * FROM ${table}`);
    for (const statement of [
      `INSERT INTO ${table} DEFAULT VALUES`,
      `UPDATE ${table} SET customer_id = customer_id`,
      `DELETE FROM ${table}`,
      `TRUNCATE ${table}`,
    ]) {
      await expect(asRole('service_role', statement), statement).rejects.toThrow(/permission denied/);
    }
  });

  it.each(tables)('gives the browser keys nothing in %s', async (table) => {
    for (const role of ['anon', 'authenticated']) {
      await expect(asRole(role, `SELECT * FROM ${table}`), role).rejects.toThrow(/permission denied/);
    }
  });

  const serverFunctions = [
    'booking_balance_cancellation', 'booking_cancel', 'booking_cancel_balance',
    'booking_free_cancellation_deadline', 'booking_pay_with_balance', 'wallet_clean_reference',
    'wallet_pay_back', 'wallet_topup_approve', 'wallet_topup_reject', 'wallet_topup_request',
  ];

  it('lets only the server run the wallet functions', async () => {
    const rows = await bdb.db.query<{ name: string; anon: boolean; signed_in: boolean; server: boolean }>(
      `SELECT proname AS name,
              has_function_privilege('anon', oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', oid, 'EXECUTE') AS signed_in,
              has_function_privilege('service_role', oid, 'EXECUTE') AS server
       FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = ANY($1) ORDER BY proname`,
      [serverFunctions],
    );
    expect(rows.rows).toEqual(serverFunctions.map((name) => ({ name, anon: false, signed_in: false, server: true })));
  });

  // A function that runs with its owner's rights is a door into the wallet.
  it('fixes the search path of every function that runs with its owner’s rights', async () => {
    const rows = await bdb.db.query<{ name: string; config: string[] | null; open: boolean }>(
      `SELECT proname AS name, proconfig AS config,
              has_function_privilege('anon', oid, 'EXECUTE')
              OR has_function_privilege('authenticated', oid, 'EXECUTE') AS open
       FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosecdef ORDER BY proname`,
    );
    expect(rows.rows.map((r) => r.name)).toEqual([
      'booking_cancel_balance', 'booking_pay_with_balance', 'wallet_pay_back',
      'wallet_topup_approve', 'wallet_topup_reject', 'wallet_topup_request',
    ]);
    for (const row of rows.rows) {
      expect(row.config, row.name).toContain('search_path=public, pg_temp');
      expect(row.open, row.name).toBe(false);
    }
  });

  it('keeps the entry order counter away from the application roles', async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      await expect(asRole(role, "SELECT nextval('wallet_entry_seq')"), role).rejects.toThrow(/permission denied/);
    }
  });
});
