// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createBooking } from '@/lib/booking/create-booking';
import { getAvailability } from '@/lib/slots/get-availability';
import type { Booking, JsonDatabase } from '@/lib/db/json-store';
import { generateHourSlots } from '@/lib/slots/generate-day-slots';

const STUDIO_ID = '00000000-0000-0000-0000-000000000001';
const store = vi.hoisted(() => ({ db: null as unknown as JsonDatabase, userId: 'user_a' }));

vi.mock('@/lib/db/json-store', () => ({
  readDb: () => store.db,
  writeDb: (db: JsonDatabase) => {
    store.db = db;
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@clerk/nextjs/server', () => ({
  currentUser: async () => ({
    id: store.userId,
    firstName: 'Test',
    lastName: null,
    emailAddresses: [],
    primaryEmailAddress: { emailAddress: 'test@example.com' },
    primaryPhoneNumber: null,
  }),
}));

// Tuesday 1 December 2026, noon in Cairo
const NOW = new Date('2026-12-01T10:00:00.000Z');
const SATURDAY = '2026-12-05';
const MONDAY = '2026-12-07';

/** `count` one-hour starts of an operating day, beginning `from` hours after 08:00 Cairo. */
const hours = (from: number, count: number, day = SATURDAY) =>
  generateHourSlots({ operatingDayDate: day, studioTimezone: 'Africa/Cairo' })
    .slice(from, from + count)
    .map((slot) => slot.startUtc);

const bookAs = (userId: string, hourStartsUtc = hours(2, 2)) => {
  store.userId = userId;
  return createBooking({ studioId: STUDIO_ID, hourStartsUtc, phoneNumber: '01012345678' });
};

describe('createBooking against the local store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    store.db = {
      studios: [
        {
          id: STUDIO_ID,
          name: 'Studio',
          timezone: 'Africa/Cairo',
          instapay_destination: 'studio@instapay',
          instapay_account_holder: 'Studio',
          instapay_mobile: '+201000000000',
        },
      ],
      studio_schedules: [],
      bookings: [],
      notification_logs: [],
    };
  });
  afterEach(() => vi.useRealTimers());

  it('creates an unpaid booking with a reference code and a 12-hour hold', async () => {
    const result = await bookAs('user_a');
    expect(result).toMatchObject({ ok: true, expiresAtUtc: '2026-12-01T22:00:00.000Z' });
    if (!result.ok) return;
    expect(result.referenceCode).toMatch(/^LK-[0-9A-F]{6}$/);
    expect(store.db.bookings[0]).toMatchObject({
      id: result.bookingId,
      customer_id: 'user_a',
      status: 'awaiting_payment',
      deposit_amount_egp: 200,
    });
  });

  it.each<[string, 'ar' | 'en' | undefined, string]>([
    ['an English booking page', 'en', 'en'],
    ['an Arabic booking page', 'ar', 'ar'],
    ['no language', undefined, 'ar'],
    ['an unknown language', 'fr' as 'en', 'ar'],
  ])('saves the language for %s', async (_label, locale, saved) => {
    const result = await createBooking({
      studioId: STUDIO_ID,
      hourStartsUtc: hours(2, 2),
      phoneNumber: '01012345678',
      locale,
    });
    expect(result.ok).toBe(true);
    expect(store.db.bookings[0]!.customer_locale).toBe(saved);
  });

  it.each([
    [2, 200],
    [3, 300],
    [6, 600],
  ])('charges %i hours a deposit of %i EGP', async (count, deposit) => {
    await bookAs('user_a', hours(1, count));
    expect(store.db.bookings[0]!.deposit_amount_egp).toBe(deposit);
  });

  it('keeps separate sessions on different days in one order', async () => {
    const result = await bookAs('user_a', [...hours(4, 2, MONDAY), ...hours(1, 3)]);
    expect(result.ok).toBe(true);
    const booking = store.db.bookings[0]!;
    expect(booking.sessions).toEqual([
      { start_utc: '2026-12-05T07:00:00.000Z', end_utc: '2026-12-05T10:00:00.000Z' },
      { start_utc: '2026-12-07T10:00:00.000Z', end_utc: '2026-12-07T12:00:00.000Z' },
    ]);
    expect(booking.slot_start_utc).toBe('2026-12-05T07:00:00.000Z');
    expect(booking.slot_end_utc).toBe('2026-12-07T12:00:00.000Z');
    expect(booking.deposit_amount_egp).toBe(500);
  });

  it('requires every session to be at least two hours', async () => {
    for (const selection of [hours(2, 1), [...hours(2, 2), ...hours(6, 1)]]) {
      expect(await bookAs('user_a', selection)).toMatchObject({ error: 'SESSION_TOO_SHORT' });
    }
    expect(store.db.bookings).toHaveLength(0);
  });

  it('accepts at most 20 hours, and counts a repeated hour once', async () => {
    expect(await bookAs('user_a', [...hours(0, 20), ...hours(0, 1, MONDAY)]))
      .toMatchObject({ error: 'TOO_MANY_HOURS' });
    await bookAs('user_a', [...hours(2, 2), ...hours(2, 1)]);
    expect(store.db.bookings[0]!.deposit_amount_egp).toBe(200);
  });

  it('rejects any overlap with another order, but allows back-to-back sessions', async () => {
    await bookAs('user_a', [...hours(2, 3), ...hours(2, 2, MONDAY)]);
    expect(await bookAs('user_b', hours(4, 2))).toMatchObject({ error: 'SLOT_CONFLICT' });
    // One clashing session refuses the whole order.
    expect(await bookAs('user_b', [...hours(8, 2), ...hours(3, 2, MONDAY)]))
      .toMatchObject({ error: 'SLOT_CONFLICT' });
    expect(await bookAs('user_b', hours(5, 2))).toMatchObject({ ok: true });
    expect(store.db.bookings).toHaveLength(2);
  });

  it('treats a booking made before this change as holding both of its hours', async () => {
    const [first] = hours(2, 1);
    store.db.bookings.push({
      id: 'old', studio_id: STUDIO_ID, customer_id: 'old_user', status: 'confirmed',
      slot_start_utc: first!, slot_end_utc: hours(4, 1)[0]!,
    } as Booking);
    expect(await bookAs('user_b', hours(3, 2))).toMatchObject({ error: 'SLOT_CONFLICT' });

    const availability = await getAvailability({ studioId: STUDIO_ID, fromDate: SATURDAY, toDate: SATURDAY });
    if (!availability.ok) throw new Error(availability.error);
    expect(availability.slots.filter((s) => s.status === 'reserved').map((s) => s.startUtc)).toEqual(hours(2, 2));
  });

  it('allows one unpaid booking per customer and returns its id', async () => {
    const first = await bookAs('user_a');
    expect(await bookAs('user_a', hours(8, 2))).toEqual({
      ok: false,
      error: 'EXISTING_PENDING_BOOKING',
      existingBookingId: first.ok ? first.bookingId : '',
    });
  });

  it('keeps the hold through the 60-second grace, then releases the slot', async () => {
    await bookAs('user_a');
    const expiry = NOW.getTime() + 12 * 60 * 60 * 1000;

    vi.setSystemTime(expiry + 60_000);
    expect(await bookAs('user_b')).toMatchObject({ ok: false, error: 'SLOT_CONFLICT' });

    vi.setSystemTime(expiry + 60_001);
    expect(await bookAs('user_b')).toMatchObject({ ok: true });
    expect(store.db.bookings[0]!.status).toBe('expired');
  });

  it('rejects Friday, an off-grid time, a past hour and a day beyond 30 days', async () => {
    expect(await bookAs('user_a', hours(2, 2, '2026-12-04'))).toMatchObject({ error: 'FRIDAY_CLOSED' });
    expect(await bookAs('user_a', ['2026-12-05T11:23:00.000Z', '2026-12-05T12:23:00.000Z']))
      .toMatchObject({ error: 'INVALID_SLOT_TIME' });
    expect(await bookAs('user_a', hours(0, 2, '2026-12-01'))).toMatchObject({ error: 'SLOT_IN_PAST' });
    expect(await bookAs('user_a', hours(2, 2, '2027-01-02'))).toMatchObject({ error: 'INVALID_SLOT_TIME' });
    expect(store.db.bookings).toHaveLength(0);
  });
});
