// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T040: migration 011 can be taken back only while the wallet holds nothing. */
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBookingDb, futureHours, reserve, submitProof, type BookingDb } from '../../helpers/booking-db';
import { addMoney, pay, requestTopup } from '../../helpers/wallet-db';

const sql = (folder: string, file: string) =>
  readFileSync(join(process.cwd(), 'supabase', folder, file), 'utf-8').replace(/\r\n/g, '\n');
const migration = () => sql('migrations', '011_wallet.sql');
const rollback = () => sql('rollbacks', '011_wallet_rollback.sql');
/** 012 builds on 011, so it comes off first and goes on last. */
const later = {
  off: () => sql('rollbacks', '012_wallet_notifications_rollback.sql'),
  on: () => sql('migrations', '012_wallet_notifications.sql'),
};

let bdb: BookingDb;

beforeEach(async () => {
  bdb = await createBookingDb();
}, 60_000);
afterEach(async () => {
  await bdb.db.close();
});

const exists = async (kind: 'table' | 'function', name: string) =>
  (
    await bdb.row<{ found: boolean }>(
      kind === 'table'
        ? 'SELECT to_regclass($1) IS NOT NULL AS found'
        : 'SELECT EXISTS (SELECT 1 FROM pg_proc WHERE proname = $1) AS found',
      [name],
    )
  ).found;

const columns = async (table: string) =>
  (
    await bdb.db.query<{ column_name: string }>(
      'SELECT column_name FROM information_schema.columns WHERE table_name = $1',
      [table],
    )
  ).rows.map((r) => r.column_name);

async function cancelReceiptBooking(customer: string) {
  const created = await reserve(bdb, customer, futureHours(8));
  const proof = await submitProof(bdb, created.booking_id, customer);
  await bdb.rpc('booking_confirm', { p_booking_id: created.booking_id, p_admin_id: 'admin_1', p_proof_id: proof.proof_id });
  return bdb.rpc('booking_cancel', {
    p_booking_id: created.booking_id, p_customer_id: customer, p_accepted_outcome: 'refundable',
    p_destination: '01012345678', p_reason: null,
  });
}

/** The text of one function in a SQL file, from its name to the closing $$. */
function body(file: string, name: string): string {
  const start = file.indexOf(`FUNCTION ${name}(`);
  const open = file.indexOf('$$', start);
  return file.slice(start, file.indexOf('$$;', open + 2));
}

describe('booking_cancel in migration 011', () => {
  const added = `  IF v_booking.payment_method <> 'receipt' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'NOT_RECEIPT_BOOKING');
  END IF;
`;
  const original = () => body(sql('migrations', '007_booking_engine.sql'), 'booking_cancel');

  it('is the 007 function with one new refusal and nothing else changed', () => {
    const changed = body(migration(), 'booking_cancel');
    expect(changed).toContain(added);
    expect(changed.replace(added, '')).toBe(original());
  });

  it('is put back exactly by the rollback', () => {
    expect(body(rollback(), 'booking_cancel')).toBe(original());
  });
});

describe('rollback of migration 011', () => {
  it('applies, rolls back and applies again', async () => {
    await bdb.db.exec(later.off());
    await bdb.db.exec(rollback());

    for (const table of ['wallets', 'wallet_entries', 'wallet_topups']) {
      expect(await exists('table', table), table).toBe(false);
    }
    for (const name of ['booking_pay_with_balance', 'wallet_pay_back', 'wallet_entry_apply', 'wallet_payment_repeat']) {
      expect(await exists('function', name), name).toBe(false);
    }
    expect(await columns('bookings')).not.toContain('payment_method');
    expect(await columns('studios')).not.toContain('hour_price_egp');
    // The receipt flow works as before.
    expect((await cancelReceiptBooking('user_a')).data).toMatchObject({ ok: true, outcome: 'refundable' });

    await bdb.db.exec(migration());
    await bdb.db.exec(later.on());

    await addMoney(bdb, 'user_a', 400);
    expect(await pay(bdb, 'user_a', futureHours(6))).toMatchObject({ ok: true, balance_egp: 0 });
    expect((await cancelReceiptBooking('user_b')).data).toMatchObject({ ok: true });
  });

  async function refusedRollback(message: RegExp) {
    await expect(bdb.db.exec(rollback())).rejects.toThrow(message);
    await bdb.db.exec('ROLLBACK');
    expect(await exists('table', 'wallet_entries')).toBe(true);
    expect(await exists('function', 'booking_pay_with_balance')).toBe(true);
    expect(await columns('bookings')).toContain('payment_method');
  }

  it('refuses while migration 012 is still applied', async () => {
    await refusedRollback(/roll back 012 first/i);
  });

  it('refuses once a customer has sent a top-up request', async () => {
    await bdb.db.exec(later.off());
    await requestTopup(bdb, 'user_a');
    await refusedRollback(/wallet tables are not empty/i);
  });

  it('refuses once money is in a wallet', async () => {
    await bdb.db.exec(later.off());
    await addMoney(bdb, 'user_a', 500);
    await refusedRollback(/wallet tables are not empty/i);
  });
});
