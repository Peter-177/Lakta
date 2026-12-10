// @vitest-environment node
// AI-authored (Claude Code), feature 009.
/** Creating and cancelling a booking through the app's own actions, on a real database. */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBooking } from '@/lib/booking/create-booking';
import { cancelBooking } from '@/lib/booking/cancel-booking';
import { getBooking } from '@/lib/booking/get-booking';
import { getCustomerBookings } from '@/lib/booking/get-customer-bookings';
import { getCancellationPreview } from '@/lib/booking/get-cancellation-preview';
import { queueBookingNotification } from '@/lib/email/notify-booking';
import { STUDIO_ID, dayHours, futureDay } from '../../helpers/booking-db';
import { confirmedBooking, createAppDb, type AppDb } from '../../helpers/app-db';

const person = vi.hoisted(() => ({ userId: 'user_a' }));

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);
vi.mock('@/lib/email/notify-booking', () => ({ queueBookingNotification: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/auth/session', () => ({
  auth: async () => ({ userId: person.userId }),
  currentUser: async () => ({
    id: person.userId,
    firstName: 'Test',
    lastName: null,
    emailAddresses: [],
    primaryEmailAddress: { emailAddress: 'test@example.com' },
    primaryPhoneNumber: null,
  }),
}));

const DAY = futureDay(5);
const hours = (from: number, count: number, day = DAY) => dayHours(day).slice(from, from + count);

let app: AppDb;

const bookAs = (userId: string, hourStartsUtc = hours(2, 2), locale?: 'ar' | 'en') => {
  person.userId = userId;
  return createBooking({ studioId: STUDIO_ID, hourStartsUtc, phoneNumber: '01012345678', locale });
};

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await app.fake.reset();
  person.userId = 'user_a';
});

describe('createBooking on the database', () => {
  it('returns the reference code and the 12-hour hold, which the booking pages show', async () => {
    const before = Date.now();
    const result = await bookAs('user_a', hours(2, 3), 'en');
    if (!result.ok) throw new Error(result.error);

    expect(result.referenceCode).toMatch(/^LK-[0-9A-F]{6}$/);
    const holdMs = Date.parse(result.expiresAtUtc) - before;
    expect(Math.abs(holdMs - 12 * 60 * 60 * 1000)).toBeLessThan(60_000);

    expect(await getBooking(result.bookingId)).toMatchObject({
      ok: true,
      booking: {
        customerId: 'user_a',
        status: 'awaiting_payment',
        depositAmountEgp: 150,
        referenceCode: result.referenceCode,
        expiresAtUtc: result.expiresAtUtc,
        sessions: [{ startUtc: hours(2, 1)[0], endUtc: hours(5, 1)[0] }],
        studioInstapayDestination: '@lakta.studio',
      },
    });
    expect((await getCustomerBookings('user_a')).map((b) => b.id)).toEqual([result.bookingId]);
    expect(await getCustomerBookings('user_b')).toEqual([]);
  });

  it.each<[string, 'ar' | 'en' | undefined, string]>([
    ['an English booking page', 'en', 'en'],
    ['an Arabic booking page', 'ar', 'ar'],
    ['no language', undefined, 'ar'],
    ['an unknown language', 'fr' as 'en', 'ar'],
  ])('saves the language for %s', async (_label, locale, saved) => {
    await bookAs('user_a', hours(2, 2), locale);

    expect(await app.row('SELECT customer_locale FROM bookings')).toEqual({ customer_locale: saved });
  });

  it('passes the database refusals to the page', async () => {
    const first = await bookAs('user_a');
    if (!first.ok) throw new Error(first.error);

    expect(await bookAs('user_a', hours(8, 2))).toEqual({
      ok: false,
      error: 'EXISTING_PENDING_BOOKING',
      existingBookingId: first.bookingId,
    });
    expect(await bookAs('user_b', hours(3, 2))).toMatchObject({ ok: false, error: 'SLOT_CONFLICT' });
    expect(await bookAs('user_b', hours(10, 1))).toMatchObject({ ok: false, error: 'SESSION_TOO_SHORT' });
  });

  it('reports INTERNAL when the database cannot be reached', async () => {
    app.fake.failNext('rpc:booking_create');

    expect(await bookAs('user_a')).toMatchObject({ ok: false, error: 'INTERNAL' });
  });

  it('does not show another order as the missing booking', async () => {
    expect(await getBooking('00000000-0000-0000-0000-0000000000ff')).toEqual({ ok: false, error: 'NOT_FOUND' });
    expect(await getBooking('bad-id')).toEqual({ ok: false, error: 'NOT_FOUND' });
    app.fake.settings.down = true;
    expect(await getBooking('00000000-0000-0000-0000-0000000000ff')).toEqual({ ok: false, error: 'INTERNAL' });
  });
});

describe('cancelling on the database', () => {
  it('previews a refund, cancels, and sends the refundable email', async () => {
    const { bookingId } = await confirmedBooking(app, 'user_a', hours(2, 2));

    expect(await getCancellationPreview({ bookingId })).toMatchObject({
      ok: true,
      preview: { outcome: 'refundable', depositEgp: 100 },
    });
    expect(
      await cancelBooking({ bookingId, acceptedOutcome: 'refundable', instapayDestination: '@studio_fan' }),
    ).toEqual({ ok: true, outcome: 'refundable' });

    expect(queueBookingNotification).toHaveBeenCalledWith(bookingId, 'customer_cancelled_refundable');
    expect(await app.row('SELECT status, instapay_destination, amount_egp FROM refund_records')).toEqual({
      status: 'pending',
      instapay_destination: 'studio_fan',
      amount_egp: 100,
    });
  });

  it('previews and records a forfeit once the free deadline has passed', async () => {
    const { bookingId } = await confirmedBooking(app, 'user_a', hours(2, 2));
    await app.db.query(
      `UPDATE bookings SET free_cancellation_deadline_utc = now() - interval '1 minute' WHERE id = $1`,
      [bookingId],
    );

    expect(await getCancellationPreview({ bookingId })).toMatchObject({ preview: { outcome: 'forfeited' } });
    expect(await cancelBooking({ bookingId, acceptedOutcome: 'refundable', instapayDestination: '01012345678' }))
      .toEqual({ ok: false, error: 'OUTCOME_CHANGED', actualOutcome: 'forfeited' });
    expect(await cancelBooking({ bookingId, acceptedOutcome: 'forfeited' }))
      .toEqual({ ok: true, outcome: 'forfeited' });
    expect(queueBookingNotification).toHaveBeenCalledWith(bookingId, 'customer_cancelled_forfeited');
    expect(await app.row('SELECT count(*)::integer AS n FROM refund_records')).toEqual({ n: 0 });
  });

  it('refuses another customer and an unconfirmed booking', async () => {
    const { bookingId } = await confirmedBooking(app, 'user_a', hours(2, 2));
    person.userId = 'user_b';

    expect(await getCancellationPreview({ bookingId })).toEqual({ ok: false, error: 'NOT_AUTHORIZED' });
    expect(await cancelBooking({ bookingId, acceptedOutcome: 'forfeited' }))
      .toEqual({ ok: false, error: 'NOT_AUTHORIZED' });

    const unpaid = await bookAs('user_c', hours(8, 2));
    if (!unpaid.ok) throw new Error(unpaid.error);
    expect(await cancelBooking({ bookingId: unpaid.bookingId, acceptedOutcome: 'forfeited' }))
      .toEqual({ ok: false, error: 'BOOKING_NOT_CONFIRMED' });
  });

  it('stays cancelled when the email fails', async () => {
    const { bookingId } = await confirmedBooking(app, 'user_a', hours(2, 2));
    vi.mocked(queueBookingNotification).mockRejectedValueOnce(new Error('mail down'));

    expect(await cancelBooking({ bookingId, acceptedOutcome: 'refundable', instapayDestination: '01012345678' }))
      .toEqual({ ok: true, outcome: 'refundable' });
  });
});
