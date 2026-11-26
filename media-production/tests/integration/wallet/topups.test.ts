// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T035: top-up requests and the admin's decision (FR-006 to FR-010). */
import { randomUUID } from 'crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingDb, type BookingDb } from '../../helpers/booking-db';
import {
  addMoney, approveTopup, balanceOf, call, ledgerProblems, moneySnapshot, requestTopup,
} from '../../helpers/wallet-db';

let bdb: BookingDb;

beforeAll(async () => {
  bdb = await createBookingDb();
}, 60_000);
beforeEach(async () => {
  await bdb.reset();
});
afterEach(async () => {
  expect(await ledgerProblems(bdb)).toEqual([]);
});
afterAll(async () => {
  await bdb.db.close();
});

const topup = (id: string) => bdb.row<Record<string, unknown>>('SELECT * FROM wallet_topups WHERE id = $1', [id]);

const reject = (id: string, reason: string | null) =>
  call(bdb, 'wallet_topup_reject', { p_topup_id: id, p_admin_id: 'admin_2', p_reason: reason });

/** Runs an action that must be refused, and checks that nothing changed. */
async function refused(action: () => Promise<unknown>, expected: Record<string, unknown>) {
  const before = await moneySnapshot(bdb);
  expect(await action()).toEqual({ ok: false, ...expected });
  expect(await moneySnapshot(bdb)).toEqual(before);
}

describe('wallet_topup_request', () => {
  it('saves a waiting request and does not change the balance', async () => {
    const result = await requestTopup(bdb, 'user_a', { p_declared_amount: 750, p_storage_path: 'topups/a.png' });

    expect(result).toEqual({ ok: true, topup_id: expect.any(String) });
    expect(await topup(result.topup_id)).toMatchObject({
      customer_id: 'user_a', declared_amount_egp: 750, status: 'pending', storage_path: 'topups/a.png',
      customer_locale: 'en', received_amount_egp: null, decided_by: null,
    });
    expect(await balanceOf(bdb, 'user_a')).toBe(0);
    expect((await moneySnapshot(bdb) as { entries: number }).entries).toBe(0);
  });

  it('treats any language other than English as Arabic', async () => {
    const result = await requestTopup(bdb, 'user_a', { p_locale: 'fr' });
    expect((await topup(result.topup_id)).customer_locale).toBe('ar');
  });

  it.each([0, -5, null])('refuses a stated amount of %s', async (amount) => {
    await refused(() => requestTopup(bdb, 'user_a', { p_declared_amount: amount }), { error: 'INVALID_AMOUNT' });
  });

  it('returns the waiting request instead of adding another', async () => {
    const first = await requestTopup(bdb, 'user_a');
    await refused(() => requestTopup(bdb, 'user_a', { p_declared_amount: 5 }), {
      error: 'TOPUP_PENDING', existing_topup_id: first.topup_id,
    });
    expect((await requestTopup(bdb, 'user_b')).ok).toBe(true);
  });

  it('allows a new request after a decision', async () => {
    const first = await requestTopup(bdb, 'user_a');
    await reject(first.topup_id, 'Unclear receipt');
    expect((await requestTopup(bdb, 'user_a')).ok).toBe(true);
  });
});

describe('wallet_topup_approve', () => {
  it('adds the amount the admin entered, not the amount the customer stated', async () => {
    const { topup_id } = await requestTopup(bdb, 'user_a', { p_declared_amount: 1000 });

    expect(await approveTopup(bdb, topup_id, 900, '  Ab-123 ')).toEqual({ ok: true, balance_egp: 900 });

    expect(await topup(topup_id)).toMatchObject({
      status: 'approved', declared_amount_egp: 1000, received_amount_egp: 900,
      transfer_reference: 'Ab-123', decided_by: 'admin_1', decided_at: expect.any(Date),
    });
    const entries = await bdb.db.query('SELECT type, amount_egp, balance_after_egp, actor_type, actor_id, topup_id FROM wallet_entries');
    expect(entries.rows).toEqual([
      { type: 'top_up', amount_egp: 900, balance_after_egp: 900, actor_type: 'admin', actor_id: 'admin_1', topup_id },
    ]);
  });

  it('adds to what is already there', async () => {
    await addMoney(bdb, 'user_a', 300);
    await addMoney(bdb, 'user_a', 200);
    expect(await balanceOf(bdb, 'user_a')).toBe(500);
  });

  it('adds a request only once', async () => {
    const { topup_id } = await requestTopup(bdb, 'user_a');
    await approveTopup(bdb, topup_id, 500);
    await refused(() => approveTopup(bdb, topup_id, 500), { error: 'ALREADY_DECIDED' });
  });

  it('never approves a rejected request', async () => {
    const { topup_id } = await requestTopup(bdb, 'user_a');
    await reject(topup_id, 'No transfer arrived');
    await refused(() => approveTopup(bdb, topup_id, 500), { error: 'ALREADY_DECIDED' });
  });

  it('refuses an unknown request', async () => {
    await refused(() => approveTopup(bdb, randomUUID(), 500), { error: 'NOT_FOUND' });
  });

  it.each([0, -1, null])('refuses a received amount of %s', async (amount) => {
    const { topup_id } = await requestTopup(bdb, 'user_a');
    await refused(() => approveTopup(bdb, topup_id, amount), { error: 'INVALID_AMOUNT' });
  });

  it.each([null, '', '   ', '‏‎ \t'])('refuses the reference %j', async (reference) => {
    const { topup_id } = await requestTopup(bdb, 'user_a');
    await refused(() => approveTopup(bdb, topup_id, 500, reference), { error: 'REFERENCE_REQUIRED' });
  });

  // The same transfer, typed or pasted differently, is still the same transfer.
  it.each([
    ['letter case and spaces', '  trx-4567 '],
    ['Arabic digits', 'TRX-٤٥٦٧'],
    ['Persian digits', 'TRX-۴۵۶۷'],
    ['hidden direction marks', '‏TRX-4567‎'],
    ['direction isolates and a new line', '⁦TRX-4567⁩\n'],
  ])('refuses a used reference written with different %s', async (_what, again) => {
    const first = await requestTopup(bdb, 'user_a');
    await approveTopup(bdb, first.topup_id, 500, 'TRX-4567');
    const second = await requestTopup(bdb, 'user_b');
    await refused(() => approveTopup(bdb, second.topup_id, 500, again), { error: 'REFERENCE_USED' });
  });

  it('keeps no more than 100 characters of a reference', async () => {
    const { topup_id } = await requestTopup(bdb, 'user_a');
    await approveTopup(bdb, topup_id, 1, 'R'.repeat(150));
    expect((await topup(topup_id)).transfer_reference).toBe('R'.repeat(100));
  });
});

describe('wallet_topup_reject', () => {
  it('saves the reason and adds nothing', async () => {
    const { topup_id } = await requestTopup(bdb, 'user_a');

    expect(await reject(topup_id, '  The amount is not clear\n')).toEqual({ ok: true });

    expect(await topup(topup_id)).toMatchObject({
      status: 'rejected', rejection_reason: 'The amount is not clear', decided_by: 'admin_2',
    });
    expect(await balanceOf(bdb, 'user_a')).toBe(0);
  });

  it.each([null, '', ' \n\t '])('refuses the reason %j', async (reason) => {
    const { topup_id } = await requestTopup(bdb, 'user_a');
    await refused(() => reject(topup_id, reason), { error: 'REASON_REQUIRED' });
  });

  it('decides once', async () => {
    const { topup_id } = await requestTopup(bdb, 'user_a');
    await approveTopup(bdb, topup_id, 500);
    await refused(() => reject(topup_id, 'late'), { error: 'ALREADY_DECIDED' });
  });

  it('refuses an unknown request', async () => {
    await refused(() => reject(randomUUID(), 'x'), { error: 'NOT_FOUND' });
  });
});
