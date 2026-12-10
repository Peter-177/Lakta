// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** T058: what a booking would cost from the balance, and paying for it (User Story 3). */
import { randomUUID } from 'crypto';
import { revalidatePath } from 'next/cache';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBalanceQuote } from '@/lib/wallet/get-balance-quote';
import { payWithBalance } from '@/lib/wallet/pay-with-balance';
import { computeFreeCancellationDeadline } from '@/lib/booking/cancellation-window';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { STUDIO_ID, dayHours, futureDay } from '../../helpers/booking-db';
import { createAppDb, futureHours, reserve, type AppDb } from '../../helpers/app-db';
import { addMoney, balanceOf, ledgerProblems, moneySnapshot, requestTopup } from '../../helpers/wallet-db';

const CUSTOMER = 'user_clerk_customer';
const person = vi.hoisted(() => ({
  userId: null as string | null,
  phone: '+201012345678' as string | null,
}));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@/lib/auth/session', () => ({
  auth: async () => ({ userId: person.userId }),
  currentUser: async () =>
    person.userId && {
      id: person.userId,
      firstName: 'Mona',
      lastName: 'Adel',
      primaryEmailAddress: { emailAddress: 'mona@example.com' },
      emailAddresses: [{ emailAddress: 'mona@example.com' }],
      primaryPhoneNumber: person.phone ? { phoneNumber: person.phone } : null,
    },
}));
vi.mock('@/lib/email/notify-booking', () => ({ queueBookingNotification: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

let app: AppDb;

const quote = (hourStartsUtc: string[] = futureHours()) =>
  getBalanceQuote({ studioId: STUDIO_ID, hourStartsUtc });

const pay = (over: Partial<Parameters<typeof payWithBalance>[0]> = {}) =>
  payWithBalance({
    studioId: STUDIO_ID,
    hourStartsUtc: futureHours(),
    expectedTotalEgp: 400,
    requestId: randomUUID(),
    phoneNumber: '01012345678',
    locale: 'en',
    ...over,
  });

const bookings = async () =>
  (await app.db.query<Record<string, unknown>>('SELECT * FROM bookings ORDER BY created_at')).rows;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await app.fake.reset();
  await app.db.query('UPDATE studios SET hour_price_egp = 200');
  person.userId = CUSTOMER;
  person.phone = '+201012345678';
  vi.stubEnv('WALLET_ENABLED', 'true');
});

describe('getBalanceQuote', () => {
  it('states the price, the balance, what is left and what a late cancellation costs', async () => {
    await addMoney(app, CUSTOMER, 1000);

    const result = await quote(futureHours(5, 4, 3));

    expect(result).toEqual({
      ok: true,
      quote: {
        hourPriceEgp: 200, hours: 3, totalEgp: 600, balanceEgp: 1000, balanceAfterEgp: 400, missingEgp: 0,
        freeCancellationDeadlineUtc: expect.any(String), keptIfLateEgp: 150, returnedIfLateEgp: 450,
        topUpPending: false,
      },
    });
    // The same deadline rule as the database uses (005).
    const deadline = (result as { quote: { freeCancellationDeadlineUtc: string } }).quote.freeCancellationDeadlineUtc;
    const expected = computeFreeCancellationDeadline(new Date().toISOString(), futureHours(5, 4, 3)[0]!)!;
    expect(Math.abs(Date.parse(deadline) - Date.parse(expected))).toBeLessThan(5_000);
  });

  it('says how much is missing, and that nothing would be left to show', async () => {
    await addMoney(app, CUSTOMER, 500);

    expect(await quote(futureHours(5, 4, 3))).toMatchObject({
      quote: { totalEgp: 600, balanceEgp: 500, balanceAfterEgp: null, missingEgp: 100 },
    });
  });

  it('offers a balance of exactly the total', async () => {
    await addMoney(app, CUSTOMER, 400);
    expect(await quote()).toMatchObject({ quote: { balanceAfterEgp: 0, missingEgp: 0 } });
  });

  it('follows the studio price, and counts a repeated hour once', async () => {
    await app.db.query('UPDATE studios SET hour_price_egp = 250');
    const [a, b] = futureHours();
    expect(await quote([a!, b!, a!])).toMatchObject({
      quote: { hourPriceEgp: 250, hours: 2, totalEgp: 500, keptIfLateEgp: 100, returnedIfLateEgp: 400 },
    });
  });

  it('has no free window for hours that start within a day', async () => {
    const soon = new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000 + 3_600_000);
    const hours = [soon.toISOString(), new Date(soon.getTime() + 3_600_000).toISOString()];
    expect(await quote(hours)).toMatchObject({ quote: { freeCancellationDeadlineUtc: null } });
  });

  it('says when a top-up is still waiting', async () => {
    await requestTopup(app, CUSTOMER);
    expect(await quote()).toMatchObject({ quote: { topUpPending: true, balanceEgp: 0 } });
  });

  it('is only ever the signed-in customer’s', async () => {
    await addMoney(app, 'user_other', 5000);
    expect(await quote()).toMatchObject({ quote: { balanceEgp: 0, missingEgp: 400 } });
  });

  it('refuses a signed-out visitor', async () => {
    person.userId = null;
    expect(await quote()).toEqual({ ok: false, error: 'NOT_AUTHENTICATED' });
  });

  it('is not offered while the wallet is closed', async () => {
    vi.stubEnv('WALLET_ENABLED', '');
    expect(await quote()).toEqual({ ok: false, error: 'NOT_AVAILABLE' });
  });

  it.each([
    ['no hours', []],
    ['more than 20 hours', [...dayHours(futureDay(5)), ...futureHours(6, 0, 1)]],
    ['a text that is not a time', ['soon', 'later']],
  ])('refuses %s', async (_what, hours) => {
    expect(await quote(hours)).toEqual({ ok: false, error: 'INVALID_HOURS' });
  });

  it('refuses an unknown studio', async () => {
    expect(await getBalanceQuote({ studioId: randomUUID(), hourStartsUtc: futureHours() }))
      .toEqual({ ok: false, error: 'INVALID_HOURS' });
  });

  it.each(['select:wallets', 'select:studios', 'select:wallet_topups'])(
    'fails, and shows no balance, when %s fails',
    async (operation) => {
      app.fake.failNext(operation);
      expect(await quote()).toEqual({ ok: false, error: 'INTERNAL' });
    },
  );
});

describe('payWithBalance', () => {
  beforeEach(() => addMoney(app, CUSTOMER, 1000));

  async function refused(over: Parameters<typeof pay>[0], expected: Record<string, unknown>) {
    const before = await moneySnapshot(app);
    expect(await pay(over)).toEqual({ ok: false, ...expected });
    expect(await moneySnapshot(app)).toEqual(before);
    expect(queueBookingNotification).not.toHaveBeenCalled();
  }

  it('books at once with the signed-in customer’s own details, and emails the confirmation', async () => {
    const result = await pay({ phoneNumber: '٠١٠١٢٣٤٥٦٧٨' });

    const [row] = await bookings();
    expect(result).toEqual({ ok: true, bookingId: row!.id });
    expect(row).toMatchObject({
      customer_id: CUSTOMER, customer_name: 'Mona', customer_email: 'mona@example.com',
      customer_phone: '01012345678', customer_locale: 'en', status: 'confirmed',
      payment_method: 'balance', total_paid_egp: 400,
    });
    expect(await balanceOf(app, CUSTOMER)).toBe(600);
    expect(queueBookingNotification).toHaveBeenCalledExactlyOnceWith(row!.id, 'customer_confirmed');
    expect(revalidatePath).toHaveBeenCalledWith('/[locale]/bookings', 'page');
    expect(revalidatePath).toHaveBeenCalledWith('/[locale]/studio/[studioId]', 'page');
    expect(await ledgerProblems(app)).toEqual([]);
  });

  it('uses the account’s phone when none is typed', async () => {
    await pay({ phoneNumber: undefined });
    expect((await bookings())[0]!.customer_phone).toBe('+201012345678');
  });

  it('needs a phone number', async () => {
    person.phone = null;
    await refused({ phoneNumber: '' }, { error: 'MISSING_PHONE' });
  });

  it('gives a second tap the same answer, with one booking and one deduction', async () => {
    const requestId = randomUUID();

    const [first, second] = [await pay({ requestId }), await pay({ requestId })];

    expect(second).toEqual(first);
    expect(await bookings()).toHaveLength(1);
    expect(await balanceOf(app, CUSTOMER)).toBe(600);
  });

  it('refuses a signed-out visitor', async () => {
    person.userId = null;
    await refused({}, { error: 'NOT_AUTHENTICATED' });
  });

  it('is refused while the wallet is closed', async () => {
    vi.stubEnv('WALLET_ENABLED', '');
    await refused({}, { error: 'NOT_AVAILABLE' });
  });

  it.each([
    ['no request id', { requestId: '' }],
    ['a request id that is not one', { requestId: 'abc' }],
    ['a total with fractions', { expectedTotalEgp: 400.5 }],
    ['a total that is not a number', { expectedTotalEgp: Number.NaN }],
  ])('refuses %s', async (_what, over) => {
    await refused(over, { error: 'INVALID_REQUEST' });
  });

  it('refuses bad hours before asking the database', async () => {
    await refused({ hourStartsUtc: ['nonsense'] }, { error: 'INVALID_SLOT_TIME' });
  });

  it('reports a changed price with the new total, and takes nothing', async () => {
    await app.db.query('UPDATE studios SET hour_price_egp = 300');
    await refused({}, { error: 'PRICE_CHANGED', totalEgp: 600 });
  });

  it('reports a balance that is too low, with both figures', async () => {
    await refused({ hourStartsUtc: futureHours(5, 4, 6), expectedTotalEgp: 1200 }, {
      error: 'INSUFFICIENT_BALANCE', balanceEgp: 1000, totalEgp: 1200,
    });
  });

  it('reports hours someone else took, and keeps the money', async () => {
    await reserve(app, 'user_other', futureHours());
    await refused({}, { error: 'SLOT_CONFLICT' });
  });

  it('reports a used request id with changed hours', async () => {
    const requestId = randomUUID();
    const first = await pay({ requestId });
    vi.clearAllMocks();
    await refused(
      { requestId, hourStartsUtc: futureHours(6) },
      { error: 'REQUEST_ALREADY_USED', bookingId: (first as { bookingId: string }).bookingId },
    );
  });

  it('succeeds when only the answer was lost, and still emails the confirmation', async () => {
    app.fake.failNext('rpc:booking_pay_with_balance', { after: true });

    const result = await pay();

    expect(result).toEqual({ ok: true, bookingId: (await bookings())[0]!.id });
    expect(queueBookingNotification).toHaveBeenCalledOnce();
    expect(await balanceOf(app, CUSTOMER)).toBe(600);
  });

  it('says it does not know when nothing was saved, and the same request can be sent again', async () => {
    const requestId = randomUUID();
    app.fake.failNext('rpc:booking_pay_with_balance');

    expect(await pay({ requestId })).toEqual({ ok: false, error: 'INTERNAL' });
    expect(await pay({ requestId })).toMatchObject({ ok: true });
    expect(await balanceOf(app, CUSTOMER)).toBe(600);
  });

  it('says it does not know when it cannot check, and sending again never pays twice', async () => {
    const requestId = randomUUID();
    app.fake.failNext('rpc:booking_pay_with_balance', { after: true });
    app.fake.failNext('select:bookings');

    expect(await pay({ requestId })).toEqual({ ok: false, error: 'INTERNAL' });
    expect(await pay({ requestId })).toMatchObject({ ok: true });

    expect(await bookings()).toHaveLength(1);
    expect(await balanceOf(app, CUSTOMER)).toBe(600);
  });

  // After a lost answer, an older booking under the same id must match what was asked.
  it('does not claim a booking of other hours', async () => {
    const requestId = randomUUID();
    await pay({ requestId });
    vi.clearAllMocks();
    app.fake.failNext('rpc:booking_pay_with_balance');

    expect(await pay({ requestId, hourStartsUtc: futureHours(6) })).toEqual({ ok: false, error: 'INTERNAL' });
    expect(queueBookingNotification).not.toHaveBeenCalled();
  });

  it('does not claim another customer’s booking', async () => {
    const requestId = randomUUID();
    await pay({ requestId });
    vi.clearAllMocks();
    person.userId = 'user_other';
    app.fake.failNext('rpc:booking_pay_with_balance');

    expect(await pay({ requestId })).toEqual({ ok: false, error: 'INTERNAL' });
  });

  it('keeps the booking when the email fails', async () => {
    vi.mocked(queueBookingNotification).mockRejectedValueOnce(new Error('mail down'));
    expect(await pay()).toMatchObject({ ok: true });
    expect(await bookings()).toHaveLength(1);
  });
});
