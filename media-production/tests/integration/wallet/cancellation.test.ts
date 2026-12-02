// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T035: cancelling a balance booking (FR-018 to FR-022, User Story 4). */
import { randomUUID } from 'crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { computeFreeCancellationDeadline } from '@/lib/booking/cancellation-window';
import { createBookingDb, futureHours, reserve, submitProof, type BookingDb } from '../../helpers/booking-db';
import { addMoney, balanceOf, call, cancelBalance, ledgerProblems, moneySnapshot, pay } from '../../helpers/wallet-db';

let bdb: BookingDb;

beforeAll(async () => {
  bdb = await createBookingDb();
}, 60_000);
beforeEach(async () => {
  await bdb.reset();
  await bdb.db.query('UPDATE studios SET hour_price_egp = 200');
  await addMoney(bdb, 'user_a', 1000);
});
afterEach(async () => {
  expect(await ledgerProblems(bdb)).toEqual([]);
});
afterAll(async () => {
  await bdb.db.close();
});

const booking = (id: string) => bdb.row<Record<string, unknown>>('SELECT * FROM bookings WHERE id = $1', [id]);

const paid = async (hours = 3, price = 200) => {
  const result = await pay(bdb, 'user_a', futureHours(5, 4, hours), { p_expected_total: hours * price });
  expect(result.ok).toBe(true);
  return result.booking_id;
};

const setDeadline = (id: string, sql: string) =>
  bdb.db.query(`UPDATE bookings SET free_cancellation_deadline_utc = ${sql} WHERE id = $1`, [id]);
const windowClosed = (id: string) => setDeadline(id, "clock_timestamp() - interval '1 second'");

async function refused(action: () => Promise<unknown>, expected: Record<string, unknown>) {
  const before = await moneySnapshot(bdb);
  expect(await action()).toEqual({ ok: false, ...expected });
  expect(await moneySnapshot(bdb)).toEqual(before);
}

describe('booking_cancel_balance inside the free window', () => {
  it('returns the full price at once, frees the hours and makes no InstaPay refund', async () => {
    const id = await paid();

    expect(await cancelBalance(bdb, id, 600, 'user_a', '  plans changed  ')).toEqual({
      ok: true, returned_egp: 600, kept_egp: 0, balance_egp: 1000,
    });

    expect(await booking(id)).toMatchObject({
      status: 'cancelled_refundable', returned_egp: 600, kept_egp: 0, cancelled_by: 'user_a',
      cancellation_reason: 'plans changed', cancelled_at: expect.any(Date),
    });
    expect(await bdb.row("SELECT amount_egp, balance_after_egp, actor_type, booking_id FROM wallet_entries WHERE type = 'cancellation_return'"))
      .toEqual({ amount_egp: 600, balance_after_egp: 1000, actor_type: 'customer', booking_id: id });
    expect((await bdb.row<{ n: number }>('SELECT count(*)::int AS n FROM refund_records')).n).toBe(0);
    expect((await bdb.row<{ n: number }>('SELECT count(*)::int AS n FROM booking_sessions WHERE is_active')).n).toBe(0);
    expect(await reserve(bdb, 'user_b', futureHours(5, 4, 3))).toMatchObject({ ok: true });

    const audit = await bdb.row<{ previous_status: string; new_status: string; metadata: Record<string, unknown> }>(
      "SELECT previous_status, new_status, metadata FROM booking_audit_logs WHERE booking_id = $1 AND action = 'cancelled'",
      [id],
    );
    expect(audit).toMatchObject({
      previous_status: 'confirmed', new_status: 'cancelled_refundable',
      metadata: { reason: 'plans changed', returned_egp: 600, kept_egp: 0 },
    });
  });

  it('returns what was paid, whatever the price is now', async () => {
    const id = await paid();
    await bdb.db.query('UPDATE studios SET hour_price_egp = 900');
    expect(await cancelBalance(bdb, id, 600)).toMatchObject({ ok: true, returned_egp: 600 });
  });
});

describe('booking_cancel_balance outside the free window', () => {
  // Since 2026-12-02 (migration 015) the deposit is 50 EGP an hour: 600 paid, 150 kept, 450 returned.
  it('keeps 50 EGP per hour and returns the rest (600 paid: 150 kept and 450 returned)', async () => {
    const id = await paid(3);
    await windowClosed(id);

    expect(await cancelBalance(bdb, id, 450)).toEqual({ ok: true, returned_egp: 450, kept_egp: 150, balance_egp: 850 });
    expect(await booking(id)).toMatchObject({ status: 'cancelled_forfeited', returned_egp: 450, kept_egp: 150 });
    expect((await bdb.row<{ n: number }>('SELECT count(*)::int AS n FROM refund_records')).n).toBe(0);
    expect((await bdb.row<{ n: number }>('SELECT count(*)::int AS n FROM booking_sessions WHERE is_active')).n).toBe(0);
  });

  it('treats a booking with no free window the same way', async () => {
    const id = await paid(2);
    await setDeadline(id, 'NULL');
    expect(await cancelBalance(bdb, id, 300)).toMatchObject({ ok: true, returned_egp: 300, kept_egp: 100 });
  });

  it('writes no history entry when nothing comes back (price equal to the deposit)', async () => {
    await bdb.db.query('UPDATE studios SET hour_price_egp = 100');
    const id = await paid(2, 100);
    // The deposit is now below the lowest price the database allows (100). A booking made
    // before 015, when the deposit was 100 an hour, can still have a deposit equal to its price.
    await bdb.db.query('UPDATE bookings SET deposit_amount_egp = 200 WHERE id = $1', [id]);
    await windowClosed(id);

    expect(await cancelBalance(bdb, id, 0)).toEqual({ ok: true, returned_egp: 0, kept_egp: 200, balance_egp: 800 });
    expect(await booking(id)).toMatchObject({ returned_egp: 0, kept_egp: 200 });
    expect((await bdb.row<{ n: number }>("SELECT count(*)::int AS n FROM wallet_entries WHERE type = 'cancellation_return'")).n).toBe(0);
  });
});

describe('the accepted amount (FR-021)', () => {
  it('cancels nothing when the window closed after the customer saw a full return', async () => {
    const id = await paid(3);
    await windowClosed(id);
    await refused(() => cancelBalance(bdb, id, 600), { error: 'AMOUNTS_CHANGED', returned_egp: 450, kept_egp: 150 });
  });

  it.each([null, 0, 601])('cancels nothing for an accepted amount of %s', async (accepted) => {
    const id = await paid(3);
    await refused(() => cancelBalance(bdb, id, accepted), { error: 'AMOUNTS_CHANGED', returned_egp: 600, kept_egp: 0 });
  });
});

describe('the exact deadline', () => {
  const amounts = (at: string, deadline: string | null = '2030-03-10T12:00:00Z') =>
    call(bdb, 'booking_balance_cancellation', { p_total: 600, p_kept_if_late: 300, p_deadline: deadline, p_at: at });

  it('counts the deadline moment itself as inside the window', async () => {
    expect(await amounts('2030-03-10T12:00:00Z')).toEqual({ outcome: 'refundable', returned_egp: 600, kept_egp: 0 });
    expect(await amounts('2030-03-10T11:59:59.999999Z')).toMatchObject({ outcome: 'refundable' });
  });

  it('closes the window right after it', async () => {
    expect(await amounts('2030-03-10T12:00:00.000001Z')).toEqual({ outcome: 'forfeited', returned_egp: 300, kept_egp: 300 });
  });

  it('has no window without a deadline', async () => {
    expect(await amounts('2030-01-01T00:00:00Z', null)).toMatchObject({ outcome: 'forfeited', kept_egp: 300 });
  });

  // The same rule as computeFreeCancellationDeadline(): the earlier of payment + 24 h
  // and start - 24 h, and no window unless that is after the payment.
  it.each([
    ['a booking far ahead', '2030-03-01T10:00:00Z', '2030-03-09T10:00:00Z'],
    ['a booking in 30 hours', '2030-03-01T10:00:00Z', '2030-03-02T16:00:00Z'],
    ['a booking in 48 hours', '2030-03-01T10:00:00Z', '2030-03-03T10:00:00Z'],
    ['a booking in exactly 24 hours', '2030-03-01T10:00:00Z', '2030-03-02T10:00:00Z'],
    ['a booking in 3 hours', '2030-03-01T10:00:00Z', '2030-03-01T13:00:00Z'],
  ])('calculates it for %s as the app does', async (_what, paidAt, start) => {
    const row = await bdb.row<{ d: Date | null }>(
      'SELECT booking_free_cancellation_deadline($1, $2) AS d', [paidAt, start],
    );
    const expected = computeFreeCancellationDeadline(paidAt, start);
    expect(row.d?.toISOString() ?? null).toBe(expected ? new Date(expected).toISOString() : null);
  });
});

describe('who and when', () => {
  it('refuses once the first session has started', async () => {
    const id = await paid();
    await bdb.db.query("UPDATE bookings SET slot_start_utc = now() - interval '1 minute' WHERE id = $1", [id]);
    await refused(() => cancelBalance(bdb, id, 600), { error: 'SESSION_STARTED' });
  });

  it('refuses another customer', async () => {
    const id = await paid();
    await refused(() => cancelBalance(bdb, id, 600, 'user_b'), { error: 'NOT_AUTHORIZED' });
  });

  it('refuses an unknown booking', async () => {
    await refused(() => cancelBalance(bdb, randomUUID(), 600), { error: 'BOOKING_NOT_FOUND' });
  });

  it('returns the money once', async () => {
    const id = await paid();
    await cancelBalance(bdb, id, 600);
    await refused(() => cancelBalance(bdb, id, 600), { error: 'BOOKING_NOT_CONFIRMED' });
    expect(await balanceOf(bdb, 'user_a')).toBe(1000);
  });
});

describe('the two ways to cancel never cross', () => {
  async function confirmedReceiptBooking() {
    const created = await reserve(bdb, 'user_a', futureHours(8));
    const proof = await submitProof(bdb, created.booking_id, 'user_a');
    await bdb.rpc('booking_confirm', { p_booking_id: created.booking_id, p_admin_id: 'admin_1', p_proof_id: proof.proof_id });
    return created.booking_id;
  }

  const receiptCancel = (id: string, outcome: string) =>
    call(bdb, 'booking_cancel', {
      p_booking_id: id, p_customer_id: 'user_a', p_accepted_outcome: outcome,
      p_destination: '01012345678', p_reason: null,
    });

  it.each(['refundable', 'forfeited'])(
    'never owes an InstaPay refund for balance money (booking_cancel, %s)',
    async (outcome) => {
      const id = await paid();
      if (outcome === 'forfeited') await windowClosed(id);
      await refused(() => receiptCancel(id, outcome), { error: 'NOT_RECEIPT_BOOKING' });
    },
  );

  it('tells another customer nothing about how a booking was paid', async () => {
    const id = await paid();
    await refused(
      () => call(bdb, 'booking_cancel', {
        p_booking_id: id, p_customer_id: 'user_b', p_accepted_outcome: 'refundable',
        p_destination: '01012345678', p_reason: null,
      }),
      { error: 'NOT_AUTHORIZED' },
    );
  });

  it('never adds balance for a receipt booking', async () => {
    const id = await confirmedReceiptBooking();
    await refused(() => cancelBalance(bdb, id, 200), { error: 'NOT_BALANCE_BOOKING' });
  });

  it('still cancels a receipt booking with an InstaPay refund', async () => {
    const id = await confirmedReceiptBooking();
    expect(await receiptCancel(id, 'refundable')).toMatchObject({ ok: true, outcome: 'refundable' });
    expect((await bdb.row<{ n: number }>('SELECT count(*)::int AS n FROM refund_records')).n).toBe(1);
    expect(await balanceOf(bdb, 'user_a')).toBe(1000);
  });
});
