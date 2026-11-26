// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T035: the admin records money sent back by hand (FR-023, User Story 6). */
import { randomUUID } from 'crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createBookingDb, type BookingDb } from '../../helpers/booking-db';
import {
  addMoney, approveTopup, balanceOf, call, ledgerProblems, moneySnapshot, payBackArgs, requestTopup,
} from '../../helpers/wallet-db';

let bdb: BookingDb;

beforeAll(async () => {
  bdb = await createBookingDb();
}, 60_000);
beforeEach(async () => {
  await bdb.reset();
  await addMoney(bdb, 'user_a', 700);
});
afterEach(async () => {
  expect(await ledgerProblems(bdb)).toEqual([]);
});
afterAll(async () => {
  await bdb.db.close();
});

const payBack = (args: Record<string, unknown>) => call(bdb, 'wallet_pay_back', args);

async function refused(args: Record<string, unknown>, expected: Record<string, unknown>) {
  const before = await moneySnapshot(bdb);
  expect(await payBack(args)).toEqual({ ok: false, ...expected });
  expect(await moneySnapshot(bdb)).toEqual(before);
}

describe('wallet_pay_back', () => {
  it('takes the amount off the balance and records the transfer and the reason', async () => {
    const request = randomUUID();
    const args = payBackArgs('user_a', 300, { p_reference: ' Out-٩ ', p_reason: ' asked by phone \n', p_request_id: request });

    expect(await payBack(args)).toEqual({ ok: true, balance_egp: 400 });

    expect(await bdb.row("SELECT amount_egp, balance_after_egp, actor_type, actor_id, transfer_reference, reason, request_id FROM wallet_entries WHERE type = 'pay_back'"))
      .toEqual({
        amount_egp: -300, balance_after_egp: 400, actor_type: 'admin', actor_id: 'admin_1',
        transfer_reference: 'Out-9', reason: 'asked by phone', request_id: request,
      });
  });

  it('may return the whole balance', async () => {
    expect(await payBack(payBackArgs('user_a', 700))).toEqual({ ok: true, balance_egp: 0 });
  });

  it('refuses more than the balance', async () => {
    await refused(payBackArgs('user_a', 800), { error: 'INSUFFICIENT_BALANCE', balance_egp: 700 });
  });

  it('refuses a customer with no balance', async () => {
    await refused(payBackArgs('user_new', 1), { error: 'INSUFFICIENT_BALANCE', balance_egp: 0 });
  });

  it.each([0, -50, null])('refuses an amount of %s, so it can never add money', async (amount) => {
    await refused(payBackArgs('user_a', amount), { error: 'INVALID_AMOUNT' });
  });

  it.each([null, '', '  ‏ '])('refuses the reference %j', async (reference) => {
    await refused(payBackArgs('user_a', 10, { p_reference: reference }), { error: 'REFERENCE_REQUIRED' });
  });

  it.each([null, '', ' \n '])('refuses the reason %j', async (reason) => {
    await refused(payBackArgs('user_a', 10, { p_reason: reason }), { error: 'REASON_REQUIRED' });
  });

  it('records one outgoing transfer once, however it is typed', async () => {
    await payBack(payBackArgs('user_a', 10, { p_reference: 'OUT-12' }));
    await refused(payBackArgs('user_a', 10, { p_reference: ' out-١٢ ' }), { error: 'REFERENCE_USED' });
  });

  it('keeps incoming and outgoing references apart', async () => {
    const { topup_id } = await requestTopup(bdb, 'user_b');
    await approveTopup(bdb, topup_id, 100, 'SAME-1');
    expect(await payBack(payBackArgs('user_b', 100, { p_reference: 'SAME-1' }))).toMatchObject({ ok: true });
  });
});

describe('the same pay-back request sent again', () => {
  const request = randomUUID();
  const send = (over: Record<string, unknown> = {}, amount = 700, customer = 'user_a') =>
    payBack(payBackArgs(customer, amount, { p_request_id: request, p_reference: 'OUT-1', ...over }));

  it('returns the first result and takes nothing more, even with an empty balance', async () => {
    const first = await send();
    expect(first).toEqual({ ok: true, balance_egp: 0 });
    await addMoney(bdb, 'user_a', 900);
    const before = await moneySnapshot(bdb);

    expect(await send()).toEqual(first);
    expect(await moneySnapshot(bdb)).toEqual(before);
    expect(await balanceOf(bdb, 'user_a')).toBe(900);
  });

  // A changed form must never look recorded when it was not.
  it.each([
    ['another amount', () => send({}, 100)],
    ['another reference', () => send({ p_reference: 'OUT-2' })],
    ['another customer', () => send({}, 700, 'user_b')],
    ['another admin', () => send({ p_admin_id: 'admin_2' })],
  ])('is refused when it now carries %s', async (_what, again) => {
    await send();
    const before = await moneySnapshot(bdb);
    expect(await again()).toEqual({ ok: false, error: 'REQUEST_ALREADY_USED' });
    expect(await moneySnapshot(bdb)).toEqual(before);
  });

  it('needs a request id', async () => {
    await refused(payBackArgs('user_a', 10, { p_request_id: null }), { error: 'INVALID_REQUEST' });
  });
});
