// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T035: booking and paying from the balance (FR-012 to FR-018, User Story 3). */
import { randomUUID } from 'crypto';
import { DateTime } from 'luxon';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { computeFreeCancellationDeadline } from '@/lib/booking/cancellation-window';
import {
  createArgs, createBookingDb, dayHours, futureDay, futureHours, reserve, submitProof, STUDIO_ID,
  type BookingDb,
} from '../../helpers/booking-db';
import { addMoney, balanceOf, call, ledgerProblems, moneySnapshot, pay, payArgs } from '../../helpers/wallet-db';

let bdb: BookingDb;

beforeAll(async () => {
  bdb = await createBookingDb();
}, 60_000);
beforeEach(async () => {
  await bdb.reset();
  await bdb.db.query('UPDATE studios SET hour_price_egp = 200');
});
afterEach(async () => {
  expect(await ledgerProblems(bdb)).toEqual([]);
});
afterAll(async () => {
  await bdb.db.close();
});

const booking = (id: string) => bdb.row<Record<string, unknown>>('SELECT * FROM bookings WHERE id = $1', [id]);

const bookingCount = async () => (await bdb.row<{ n: number }>('SELECT count(*)::int AS n FROM bookings')).n;

/** A refusal changes nothing. */
async function refused(args: Record<string, unknown>, expected: Record<string, unknown>) {
  const before = await moneySnapshot(bdb);
  expect(await call(bdb, 'booking_pay_with_balance', args)).toEqual({ ok: false, ...expected });
  expect(await moneySnapshot(bdb)).toEqual(before);
}

describe('paying for a booking', () => {
  beforeEach(() => addMoney(bdb, 'user_a', 1000));

  it('confirms at once, takes the full price and records both', async () => {
    const request = randomUUID();
    const hours = futureHours(5, 4, 2);

    const result = await pay(bdb, 'user_a', hours, { p_request_id: request });

    expect(result).toEqual({
      ok: true, booking_id: expect.any(String), reference_code: expect.stringMatching(/^LK-[0-9A-F]{6}$/),
      total_paid_egp: 400, balance_egp: 600,
    });
    const row = await booking(result.booking_id);
    expect(row).toMatchObject({
      status: 'confirmed', payment_method: 'balance', hour_price_egp: 200, total_paid_egp: 400,
      returned_egp: null, kept_egp: null, client_request_id: request, expires_at: null,
      confirmed_at: expect.any(Date), confirmed_by: null, current_proof_id: null, customer_locale: 'en',
    });
    expect(Number(row.deposit_amount_egp)).toBe(100);
    expect(await balanceOf(bdb, 'user_a')).toBe(600);

    const entry = await bdb.row(
      "SELECT amount_egp, balance_after_egp, actor_type, actor_id, booking_id FROM wallet_entries WHERE type = 'booking_payment'",
    );
    expect(entry).toEqual({
      amount_egp: -400, balance_after_egp: 600, actor_type: 'customer', actor_id: 'user_a', booking_id: result.booking_id,
    });
    const audit = await bdb.db.query(
      'SELECT actor_type, actor_id, action, previous_status, new_status, metadata FROM booking_audit_logs WHERE booking_id = $1',
      [result.booking_id],
    );
    expect(audit.rows).toEqual([{
      actor_type: 'customer', actor_id: 'user_a', action: 'paid_from_balance', previous_status: null,
      new_status: 'confirmed', metadata: { hour_price_egp: 200, total_paid_egp: 400 },
    }]);
  });

  it('prices every hour of every session in the order', async () => {
    const hours = [...futureHours(5, 0, 2), ...futureHours(5, 8, 3)];
    const result = await pay(bdb, 'user_a', hours);

    expect(result).toMatchObject({ total_paid_egp: 1000, balance_egp: 0 });
    expect(Number((await booking(result.booking_id)).deposit_amount_egp)).toBe(250);
    const sessions = await bdb.db.query('SELECT is_active FROM booking_sessions WHERE booking_id = $1', [result.booking_id]);
    expect(sessions.rows).toEqual([{ is_active: true }, { is_active: true }]);
  });

  it('takes the hours from everyone else', async () => {
    await pay(bdb, 'user_a', futureHours(5, 4, 2));
    expect(await reserve(bdb, 'user_b', futureHours(5, 5, 2))).toMatchObject({ error: 'SLOT_CONFLICT' });
  });

  it('sets the free-cancellation deadline from the payment time (005)', async () => {
    const result = await pay(bdb, 'user_a', futureHours(5));
    const row = await booking(result.booking_id);
    const expected = computeFreeCancellationDeadline(
      (row.confirmed_at as Date).toISOString(), (row.slot_start_utc as Date).toISOString(),
    );
    expect((row.free_cancellation_deadline_utc as Date).toISOString()).toBe(new Date(expected!).toISOString());
  });

  it('refuses hours another customer holds, and keeps the money', async () => {
    await reserve(bdb, 'user_b', futureHours(5, 4, 3));
    await refused(payArgs('user_a', futureHours(5, 6, 2)), { error: 'SLOT_CONFLICT' });
  });

  it('frees an overdue hold first', async () => {
    const hold = await reserve(bdb, 'user_b', futureHours(5, 4, 2));
    await bdb.db.query(
      "UPDATE bookings SET created_at = now() - interval '13 hours', expires_at = now() - interval '5 minutes' WHERE id = $1",
      [hold.booking_id],
    );
    expect(await pay(bdb, 'user_a', futureHours(5, 4, 2))).toMatchObject({ ok: true });
    expect((await booking(hold.booking_id)).status).toBe('expired');
  });

  it('is not stopped by an unpaid receipt order, and does not use its unpaid-order place', async () => {
    await reserve(bdb, 'user_a', futureHours(5, 0, 2));
    await refused(payArgs('user_a', futureHours(5, 1, 2)), { error: 'SLOT_CONFLICT' });
    expect(await pay(bdb, 'user_a', futureHours(5, 4, 2))).toMatchObject({ ok: true });
    // And a balance booking does not count as an unpaid order afterwards.
    expect(await reserve(bdb, 'user_a', futureHours(6))).toMatchObject({ error: 'EXISTING_PENDING_BOOKING' });
    await bdb.db.query("UPDATE bookings SET status = 'expired' WHERE payment_method = 'receipt'");
    expect(await reserve(bdb, 'user_a', futureHours(6))).toMatchObject({ ok: true });
  });

  it('leaves the receipt flow nothing to do on a balance booking', async () => {
    const { booking_id } = await pay(bdb, 'user_a', futureHours());
    const decision = { p_booking_id: booking_id, p_admin_id: 'admin_1', p_proof_id: randomUUID() };

    await expect(submitProof(bdb, booking_id, 'user_a')).resolves.toMatchObject({ error: 'BOOKING_NOT_AWAITING_PAYMENT' });
    expect((await bdb.rpc('booking_confirm', decision)).data).toMatchObject({ error: 'ALREADY_DECIDED' });
    expect((await bdb.rpc('booking_reject', { ...decision, p_reason: 'x' })).data).toMatchObject({ error: 'ALREADY_DECIDED' });
    await bdb.rpc('booking_expire_overdue');
    expect((await booking(booking_id)).status).toBe('confirmed');
  });
});

describe('the price', () => {
  beforeEach(() => addMoney(bdb, 'user_a', 1000));

  it('refuses when the total the customer saw is out of date, and says the new one', async () => {
    await bdb.db.query('UPDATE studios SET hour_price_egp = 250');
    await refused(payArgs('user_a', futureHours()), { error: 'PRICE_CHANGED', total_egp: 500 });
  });

  it.each([null, 0, 399, 401])('never takes the total from the browser (%s)', async (total) => {
    await refused(payArgs('user_a', futureHours(), { p_expected_total: total }), { error: 'PRICE_CHANGED', total_egp: 400 });
  });

  it('counts a repeated hour once', async () => {
    const [a, b] = futureHours();
    const args = payArgs('user_a', [a!, b!, a!], { p_expected_total: 400 });
    expect(await call(bdb, 'booking_pay_with_balance', args)).toMatchObject({ ok: true, total_paid_egp: 400 });
  });

  it('stays on the booking when the studio price changes later (FR-013)', async () => {
    const result = await pay(bdb, 'user_a', futureHours());
    await bdb.db.query('UPDATE studios SET hour_price_egp = 900');
    expect(await booking(result.booking_id)).toMatchObject({ hour_price_egp: 200, total_paid_egp: 400 });
  });
});

describe('the balance', () => {
  it('refuses without enough money: there is no partial payment', async () => {
    await addMoney(bdb, 'user_a', 500);
    await refused(payArgs('user_a', futureHours(5, 4, 3)), {
      error: 'INSUFFICIENT_BALANCE', balance_egp: 500, total_egp: 600,
    });
  });

  it('refuses a customer who never added money', async () => {
    await refused(payArgs('user_new', futureHours()), {
      error: 'INSUFFICIENT_BALANCE', balance_egp: 0, total_egp: 400,
    });
  });

  it('may be spent to the last pound', async () => {
    await addMoney(bdb, 'user_a', 400);
    expect(await pay(bdb, 'user_a', futureHours())).toMatchObject({ ok: true, balance_egp: 0 });
  });

  it('is never another customer’s', async () => {
    await addMoney(bdb, 'user_b', 5000);
    await refused(payArgs('user_a', futureHours()), {
      error: 'INSUFFICIENT_BALANCE', balance_egp: 0, total_egp: 400,
    });
  });
});

describe('booking rules are the same as for a receipt order (FR-016)', () => {
  beforeEach(() => addMoney(bdb, 'user_a', 100_000));

  const friday = () => {
    let day = DateTime.now().setZone('Africa/Cairo').plus({ days: 3 });
    while (day.weekday !== 5) day = day.plus({ days: 1 });
    return dayHours(day.toISODate()!).slice(4, 6);
  };

  const cases: [string, string, () => Record<string, unknown>][] = [
    ['an unknown studio', 'STUDIO_NOT_FOUND', () => ({ p_studio_id: randomUUID() })],
    ['a missing hour', 'INVALID_SLOT_TIME', () => ({ p_hour_starts: [null, ...futureHours()] })],
    ['no hours', 'INVALID_SLOT_TIME', () => ({ p_hour_starts: [] })],
    ['no list of hours', 'INVALID_SLOT_TIME', () => ({ p_hour_starts: null })],
    ['more than 20 hours', 'TOO_MANY_HOURS', () => ({ p_hour_starts: [...dayHours(futureDay(5)).slice(0, 19), ...futureHours(6, 0, 2)] })],
    ['a Friday', 'FRIDAY_CLOSED', () => ({ p_hour_starts: friday() })],
    ['a half hour', 'INVALID_SLOT_TIME', () => ({ p_hour_starts: futureHours().map((h) => new Date(Date.parse(h) + 1_800_000).toISOString()) })],
    ['an hour before opening', 'INVALID_SLOT_TIME', () => ({ p_hour_starts: [new Date(Date.parse(dayHours(futureDay(5))[0]!) - 3_600_000).toISOString()] })],
    ['a day beyond the calendar', 'INVALID_SLOT_TIME', () => ({ p_hour_starts: futureHours(40) })],
    ['a time in the past', 'SLOT_IN_PAST', () => ({ p_hour_starts: futureHours(-7) })],
    ['one hour', 'SESSION_TOO_SHORT', () => ({ p_hour_starts: futureHours(5, 4, 1) })],
    ['a second session of one hour', 'SESSION_TOO_SHORT', () => ({ p_hour_starts: [...futureHours(5, 0, 2), ...futureHours(5, 8, 1)] })],
    ['no phone', 'MISSING_PHONE', () => ({ p_customer_phone: null })],
    ['a bad phone', 'MISSING_PHONE', () => ({ p_customer_phone: '12ab' })],
  ];

  it.each(cases)('refuses %s with %s in both functions', async (_what, error, over) => {
    const changes = over();
    await refused(payArgs('user_a', futureHours(), changes), { error });
    const receipt = await bdb.rpc('booking_create', { ...createArgs('user_c'), ...changes });
    expect(receipt.data).toMatchObject({ ok: false, error });
  });

  it('refuses a day the studio has closed', async () => {
    const hours = futureHours(5);
    const weekday = DateTime.fromISO(futureDay(5)).weekday % 7;
    await bdb.db.query('UPDATE studio_schedules SET is_active = false WHERE day_of_week = $1', [weekday]);
    try {
      await refused(payArgs('user_a', hours), { error: 'INVALID_SLOT_TIME' });
    } finally {
      await bdb.db.query('UPDATE studio_schedules SET is_active = true WHERE day_of_week = $1', [weekday]);
    }
  });
});

describe('the same request sent again', () => {
  const request = randomUUID();
  const hours = () => futureHours(5, 4, 2);
  const send = (over: Record<string, unknown> = {}, customer = 'user_a', at = hours()) =>
    call(bdb, 'booking_pay_with_balance', payArgs(customer, at, { p_request_id: request, ...over }));

  beforeEach(() => addMoney(bdb, 'user_a', 400));

  it('returns the first result and changes nothing', async () => {
    const first = await send();
    const before = await moneySnapshot(bdb);

    // The money is spent, the hours are taken and the price has moved: still the same answer.
    await bdb.db.query('UPDATE studios SET hour_price_egp = 900');
    expect(await send()).toEqual(first);
    expect(await moneySnapshot(bdb)).toEqual(before);
    expect(await bookingCount()).toBe(1);
  });

  it('gives the same answer after the booking was cancelled', async () => {
    const first = await send();
    await bdb.db.query("UPDATE studios SET hour_price_egp = 200");
    await call(bdb, 'booking_cancel_balance', {
      p_booking_id: first.booking_id, p_customer_id: 'user_a', p_accepted_return: 400, p_reason: null,
    });
    expect(await send()).toEqual(first);
    expect(await bookingCount()).toBe(1);
  });

  it.each([
    ['other hours', () => send({}, 'user_a', futureHours(5, 8, 2))],
    ['another total', () => send({ p_expected_total: 500 })],
  ])('is refused when it now asks for %s', async (_what, again) => {
    const first = await send();
    const before = await moneySnapshot(bdb);
    expect(await again()).toEqual({ ok: false, error: 'REQUEST_ALREADY_USED', booking_id: first.booking_id });
    expect(await moneySnapshot(bdb)).toEqual(before);
  });

  it('tells another customer nothing about the first booking', async () => {
    await send();
    await addMoney(bdb, 'user_b', 400);
    expect(await send({}, 'user_b', futureHours(6))).toEqual({ ok: false, error: 'REQUEST_ALREADY_USED' });
    expect(await balanceOf(bdb, 'user_b')).toBe(400);
  });

  it('needs a request id', async () => {
    await refused(payArgs('user_a', hours(), { p_request_id: null }), { error: 'INVALID_REQUEST' });
  });
});

describe('the studio and the hours of a balance booking', () => {
  it('belong to the studio that was paid', async () => {
    await addMoney(bdb, 'user_a', 400);
    const result = await pay(bdb, 'user_a', futureHours());
    expect((await booking(result.booking_id)).studio_id).toBe(STUDIO_ID);
  });
});
