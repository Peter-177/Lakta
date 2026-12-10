// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T067: cancelling a booking paid from the balance, on a real database (US4). */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { cancelBooking } from '@/lib/booking/cancel-booking';
import { getCancellationPreview } from '@/lib/booking/get-cancellation-preview';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { createAppDb, confirmedBooking, futureHours, reserve, type AppDb } from '../../helpers/app-db';
import { addMoney, balanceOf, moneySnapshot, pay } from '../../helpers/wallet-db';

const person = vi.hoisted(() => ({ userId: 'user_a' as string | null }));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@/lib/auth/session', () => ({ auth: async () => ({ userId: person.userId }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/email/notify-booking', () => ({ queueBookingNotification: vi.fn() }));

let app: AppDb;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);
beforeEach(async () => {
  await app.fake.reset();
  vi.mocked(queueBookingNotification).mockReset();
  vi.mocked(revalidatePath).mockReset();
  person.userId = 'user_a';
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const THREE_HOURS = () => futureHours(5, 4, 3);

/** A confirmed 3-hour balance booking: 600 EGP of 1000, so 150 (50 an hour) is kept after the deadline. */
async function balanceBooking(hours = THREE_HOURS()) {
  await addMoney(app, 'user_a', 1000);
  return (await pay(app, 'user_a', hours)).booking_id;
}

const setDeadline = (id: string, sql: string) =>
  app.db.query(`UPDATE bookings SET free_cancellation_deadline_utc = ${sql} WHERE id = $1`, [id]);
const pastDeadline = (id: string) => setDeadline(id, "now() - interval '1 minute'");
const sessionStarted = (id: string) =>
  app.db.query("UPDATE bookings SET slot_start_utc = now() - interval '1 minute' WHERE id = $1", [id]);

const stored = (id: string) =>
  app.row<{ status: string; returned_egp: number | null; kept_egp: number | null }>(
    'SELECT status, returned_egp, kept_egp FROM bookings WHERE id = $1',
    [id],
  );
const counts = () =>
  app.row<{ returns: number; refunds: number }>(
    `SELECT (SELECT count(*)::int FROM wallet_entries WHERE type = 'cancellation_return') AS returns,
            (SELECT count(*)::int FROM refund_records) AS refunds`,
  );
const emails = () => vi.mocked(queueBookingNotification).mock.calls;

describe('the amounts shown before cancelling', () => {
  it('are the full price inside the free window', async () => {
    const id = await balanceBooking();
    const result = await getCancellationPreview({ bookingId: id });

    expect(result).toMatchObject({
      ok: true,
      preview: { outcome: 'refundable', balance: { totalPaidEgp: 600, returnedEgp: 600, keptEgp: 0 } },
    });
    if (!result.ok) return;
    expect(result.preview.freeCancellationDeadlineUtc).not.toBeNull();
    expect(result.preview.sessions).toHaveLength(1);
    // The rule is the database's, not a copy of it.
    expect(app.fake.calls).toContain('rpc:booking_balance_cancellation');
  });

  it.each([
    ['after the deadline', "now() - interval '1 minute'"],
    ['with no free window', 'NULL'],
  ])('keep 50 EGP per hour %s', async (_, deadline) => {
    const id = await balanceBooking();
    await setDeadline(id, deadline);
    expect(await getCancellationPreview({ bookingId: id })).toMatchObject({
      ok: true,
      preview: { outcome: 'forfeited', balance: { totalPaidEgp: 600, returnedEgp: 450, keptEgp: 150 } },
    });
  });

  it('count the deadline moment itself as inside the window', async () => {
    const id = await balanceBooking();
    const deadline = new Date(Date.now() + 3_600_000);
    await app.db.query('UPDATE bookings SET free_cancellation_deadline_utc = $2 WHERE id = $1', [
      id,
      deadline.toISOString(),
    ]);
    vi.useFakeTimers({ toFake: ['Date'] });

    vi.setSystemTime(deadline);
    expect(await getCancellationPreview({ bookingId: id })).toMatchObject({
      preview: { balance: { returnedEgp: 600 } },
    });
    vi.setSystemTime(deadline.getTime() + 1);
    expect(await getCancellationPreview({ bookingId: id })).toMatchObject({
      preview: { balance: { returnedEgp: 450 } },
    });
  });

  it('are not guessed when the database cannot be read', async () => {
    const id = await balanceBooking();
    app.fake.failNext('rpc:booking_balance_cancellation');
    expect(await getCancellationPreview({ bookingId: id })).toEqual({ ok: false, error: 'INTERNAL' });
  });

  it('are hidden from another customer and from a visitor', async () => {
    const id = await balanceBooking();
    person.userId = 'user_b';
    expect(await getCancellationPreview({ bookingId: id })).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
    person.userId = null;
    expect(await getCancellationPreview({ bookingId: id })).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
  });

  it('are not offered once the first session has started', async () => {
    const id = await balanceBooking();
    await sessionStarted(id);
    expect(await getCancellationPreview({ bookingId: id })).toEqual({ ok: false, error: 'SESSION_STARTED' });
  });

  it('are absent for a receipt booking', async () => {
    const { bookingId } = await confirmedBooking(app, 'user_a', futureHours(6));
    expect(await getCancellationPreview({ bookingId })).toMatchObject({
      ok: true,
      preview: { balance: null, depositEgp: 100 },
    });
    expect(app.fake.calls).not.toContain('rpc:booking_balance_cancellation');
  });
});

describe('cancelling a balance booking', () => {
  // Quickstart 7 and 8, with the balances written there.
  it('returns the money at once and creates no InstaPay refund', async () => {
    await addMoney(app, 'user_a', 900);
    const hours = futureHours(5, 4, 2);
    const first = (await pay(app, 'user_a', hours)).booking_id;
    expect(await balanceOf(app, 'user_a')).toBe(500);

    expect(await cancelBooking({ bookingId: first, acceptedReturnEgp: 400 })).toEqual({
      ok: true,
      outcome: 'refundable',
      amounts: { returnedEgp: 400, keptEgp: 0 },
    });
    expect(await balanceOf(app, 'user_a')).toBe(900);
    expect(await counts()).toEqual({ returns: 1, refunds: 0 });

    // The hours are free again.
    const second = await pay(app, 'user_a', hours);
    expect(second.ok).toBe(true);
    await setDeadline(second.booking_id, 'NULL');
    // 2 hours cost 400; the deposit kept is 50 an hour, so 100 is kept and 300 returns.
    expect(await cancelBooking({ bookingId: second.booking_id, acceptedReturnEgp: 300 })).toEqual({
      ok: true,
      outcome: 'forfeited',
      amounts: { returnedEgp: 300, keptEgp: 100 },
    });
    expect(await balanceOf(app, 'user_a')).toBe(800);
    expect(await counts()).toEqual({ returns: 2, refunds: 0 });
    expect(await stored(second.booking_id)).toEqual({
      status: 'cancelled_forfeited',
      returned_egp: 300,
      kept_egp: 100,
    });

    expect(emails()).toEqual([
      [first, 'customer_cancelled_refundable'],
      [second.booking_id, 'customer_cancelled_forfeited'],
    ]);
    for (const path of ['/[locale]/bookings', '/[locale]/wallet', '/[locale]/studio/[studioId]']) {
      expect(revalidatePath).toHaveBeenCalledWith(path, 'page');
    }
  });

  it('cancels nothing when the amounts changed, until the new ones are accepted', async () => {
    const id = await balanceBooking();
    expect(await getCancellationPreview({ bookingId: id })).toMatchObject({
      preview: { balance: { returnedEgp: 600 } },
    });
    await pastDeadline(id);
    const before = await moneySnapshot(app);

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toEqual({
      ok: false,
      error: 'AMOUNTS_CHANGED',
      actualAmounts: { returnedEgp: 450, keptEgp: 150 },
    });
    expect(await moneySnapshot(app)).toEqual(before);
    expect(emails()).toEqual([]);

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 450 })).toMatchObject({ ok: true });
    expect(await balanceOf(app, 'user_a')).toBe(850);
  });

  it('returns the money once, also for two requests together', async () => {
    const id = await balanceBooking();
    const results = await Promise.all([
      cancelBooking({ bookingId: id, acceptedReturnEgp: 600 }),
      cancelBooking({ bookingId: id, acceptedReturnEgp: 600 }),
    ]);
    results.push(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 }));

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.error === 'BOOKING_NOT_CONFIRMED')).toHaveLength(2);
    expect(await balanceOf(app, 'user_a')).toBe(1000);
    expect(await counts()).toEqual({ returns: 1, refunds: 0 });
    expect(emails()).toHaveLength(1);
  });

  it('is refused after the first session started', async () => {
    const id = await balanceBooking();
    await sessionStarted(id);
    const before = await moneySnapshot(app);

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toMatchObject({
      ok: false,
      error: 'SESSION_STARTED',
    });
    expect(await moneySnapshot(app)).toEqual(before);
  });

  it.each([
    ['user_b', 'NOT_AUTHORIZED'],
    [null, 'NOT_AUTHENTICATED'],
  ])('is refused for %s', async (userId, error) => {
    const id = await balanceBooking();
    const before = await moneySnapshot(app);
    person.userId = userId;

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toMatchObject({ ok: false, error });
    expect(await moneySnapshot(app)).toEqual(before);
  });

  it.each([-1, 1.5, Number.NaN, '600', null])('refuses the amount %s before the database', async (amount) => {
    const id = await balanceBooking();
    app.fake.calls.length = 0;

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: amount as number })).toEqual({
      ok: false,
      error: 'INVALID_REQUEST',
    });
    expect(app.fake.calls).toEqual([]);
  });

  // The browser chooses the path, and the database refuses the wrong one.
  it('cannot be used on a receipt booking', async () => {
    const { bookingId } = await confirmedBooking(app, 'user_a', futureHours(6));
    const before = await moneySnapshot(app);

    expect(await cancelBooking({ bookingId, acceptedReturnEgp: 200 })).toMatchObject({
      ok: false,
      error: 'NOT_BALANCE_BOOKING',
    });
    expect(await moneySnapshot(app)).toEqual(before);
  });

  it('ignores an InstaPay account sent with it', async () => {
    const id = await balanceBooking();
    const input = { bookingId: id, acceptedReturnEgp: 600, instapayDestination: '01012345678' };

    expect(await cancelBooking(input)).toMatchObject({ ok: true });
    expect(await counts()).toEqual({ returns: 1, refunds: 0 });
  });

  // It only gives back what was already paid, so closing the wallet must not trap it.
  it('still works while the wallet is closed', async () => {
    const id = await balanceBooking();
    vi.stubEnv('WALLET_ENABLED', '');
    expect(await getCancellationPreview({ bookingId: id })).toMatchObject({ ok: true });
    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toMatchObject({ ok: true });
  });

  it('keeps the cancellation when the email fails', async () => {
    const id = await balanceBooking();
    vi.mocked(queueBookingNotification).mockRejectedValue(new Error('mail down'));
    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toMatchObject({ ok: true });
    expect(await stored(id)).toMatchObject({ status: 'cancelled_refundable' });
  });

  it('keeps the reason the customer gave', async () => {
    const id = await balanceBooking();
    await cancelBooking({ bookingId: id, acceptedReturnEgp: 600, reason: 'Plans changed' });
    expect(
      await app.row('SELECT cancellation_reason AS reason FROM bookings WHERE id = $1', [id]),
    ).toEqual({ reason: 'Plans changed' });
  });
});

describe('a lost answer while cancelling a balance booking', () => {
  it('finds the saved cancellation, reports it and sends the email', async () => {
    const id = await balanceBooking();
    await pastDeadline(id);
    app.fake.failNext('rpc:booking_cancel_balance', { after: true });

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 450 })).toEqual({
      ok: true,
      outcome: 'forfeited',
      amounts: { returnedEgp: 450, keptEgp: 150 },
    });
    expect(emails()).toEqual([[id, 'customer_cancelled_forfeited']]);
    expect(await counts()).toEqual({ returns: 1, refunds: 0 });
  });

  /** What sending an email leaves behind. */
  const recordEmail = (bookingId: string, type: string) =>
    app.db.query(
      `INSERT INTO notification_logs (booking_id, notification_type, recipient_email, subject, customer_locale,
         status, attempt_number, first_attempt_at, is_retry_eligible)
       VALUES ($1, $2, 'customer@example.com', 'Subject', 'en', 'sent', 1, now(), false)`,
      [bookingId, type],
    );

  // The answer lost here belongs to a second request: the first one already wrote the email.
  it('sends no second email when this cancellation already has one', async () => {
    const id = await balanceBooking();
    await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 });
    await recordEmail(id, 'customer_cancelled_refundable');
    vi.mocked(queueBookingNotification).mockReset();
    app.fake.failNext('rpc:booking_cancel_balance');

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toMatchObject({ ok: true });
    expect(emails()).toEqual([]);
  });

  it('is not misled by another email about the booking', async () => {
    const id = await balanceBooking();
    await recordEmail(id, 'customer_confirmed');
    app.fake.failNext('rpc:booking_cancel_balance', { after: true });

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toMatchObject({ ok: true });
    expect(emails()).toEqual([[id, 'customer_cancelled_refundable']]);
  });

  // A second copy is better than none.
  it('sends the email when the email records cannot be read', async () => {
    const id = await balanceBooking();
    await recordEmail(id, 'customer_cancelled_refundable');
    app.fake.failNext('rpc:booking_cancel_balance', { after: true });
    app.fake.failNext('select:notification_logs');

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toMatchObject({ ok: true });
    expect(emails()).toEqual([[id, 'customer_cancelled_refundable']]);
  });

  it('stays unknown when nothing was saved', async () => {
    const id = await balanceBooking();
    app.fake.failNext('rpc:booking_cancel_balance');

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toEqual({
      ok: false,
      error: 'INTERNAL',
    });
    expect(await stored(id)).toMatchObject({ status: 'confirmed' });
    expect(emails()).toEqual([]);
  });

  it('stays unknown when the booking cannot be read', async () => {
    const id = await balanceBooking();
    app.fake.failNext('rpc:booking_cancel_balance', { after: true });
    app.fake.failNext('select:bookings');

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toEqual({
      ok: false,
      error: 'INTERNAL',
    });
    expect(emails()).toEqual([]);
  });

  it('says nothing about another customer’s cancelled booking', async () => {
    const id = await balanceBooking();
    await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 });
    vi.mocked(queueBookingNotification).mockReset();
    person.userId = 'user_b';
    app.fake.failNext('rpc:booking_cancel_balance');

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 })).toEqual({
      ok: false,
      error: 'INTERNAL',
    });
    expect(emails()).toEqual([]);
  });

  it('does not claim a cancellation that returned another amount', async () => {
    const id = await balanceBooking();
    await cancelBooking({ bookingId: id, acceptedReturnEgp: 600 });
    app.fake.failNext('rpc:booking_cancel_balance');

    expect(await cancelBooking({ bookingId: id, acceptedReturnEgp: 300 })).toEqual({
      ok: false,
      error: 'INTERNAL',
    });
  });

  it('does not claim a booking that is not cancelled', async () => {
    const held = await reserve(app, 'user_a', futureHours(6));
    app.fake.failNext('rpc:booking_cancel_balance');
    expect(await cancelBooking({ bookingId: held.booking_id, acceptedReturnEgp: 200 })).toEqual({
      ok: false,
      error: 'INTERNAL',
    });
  });
});
