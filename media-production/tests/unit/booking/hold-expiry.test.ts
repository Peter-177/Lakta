// @vitest-environment node
// AI-authored (Claude Code), feature 009.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import { getBooking } from '@/lib/booking/get-booking';
import { getCustomerBookings } from '@/lib/booking/get-customer-bookings';
import { getAvailability } from '@/lib/slots/get-availability';
import { STUDIO_ID, dayHours, futureDay } from '../../helpers/booking-db';
import { ageHold, createAppDb, reserve, type AppDb } from '../../helpers/app-db';

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);

const DAY = futureDay(5);
let app: AppDb;
let bookingId: string;

async function reservedHours() {
  const result = await getAvailability({ studioId: STUDIO_ID, fromDate: DAY, toDate: DAY });
  if (!result.ok) throw new Error(result.error);
  return result.slots.filter((s) => s.status === 'reserved').length;
}

const status = async () =>
  (await app.row<{ status: string }>('SELECT status FROM bookings WHERE id = $1', [bookingId])).status;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  await app.fake.reset();
  bookingId = (await reserve(app, 'customer_1', dayHours(DAY).slice(2, 5))).booking_id;
});

describe('unpaid hold expiry', () => {
  // The exact edge of the 60-second grace is tested on the SQL in booking-engine.test.ts.
  it('keeps the hold during the grace period', async () => {
    await ageHold(app, bookingId, 30);

    expect(await releaseExpiredHolds()).toBe(0);
    expect(await reservedHours()).toBe(3);
    expect(await status()).toBe('awaiting_payment');
  });

  // Reading the calendar writes nothing: the scheduled job of migration 008 expires holds.
  it('frees every hour on the calendar once expiry has run, not by reading it', async () => {
    await ageHold(app, bookingId, 70);

    expect(await reservedHours()).toBe(3);
    expect(await status()).toBe('awaiting_payment');

    await releaseExpiredHolds();

    expect(await reservedHours()).toBe(0);
    expect(await status()).toBe('expired');
  });

  it('records the expiry once, however often it runs', async () => {
    await ageHold(app, bookingId, 70);

    expect(await releaseExpiredHolds()).toBe(1);
    expect(await releaseExpiredHolds()).toBe(0);
    await reservedHours();

    const { n } = await app.row<{ n: number }>(
      `SELECT count(*)::integer AS n FROM booking_audit_logs WHERE action = 'expired'`,
    );
    expect(n).toBe(1);
  });

  it.each(['proof_uploaded', 'confirmed'])('never expires a %s booking', async (kept) => {
    await ageHold(app, bookingId, 24 * 60 * 60);
    await app.db.query('UPDATE bookings SET status = $2 WHERE id = $1', [bookingId, kept]);

    expect(await releaseExpiredHolds()).toBe(0);
    expect(await reservedHours()).toBe(3);
  });

  it('shows the expired status on the booking page', async () => {
    await ageHold(app, bookingId, 70);

    expect(await getBooking(bookingId)).toMatchObject({ ok: true, booking: { status: 'expired' } });
  });

  it('shows the expired status in the customer list', async () => {
    await ageHold(app, bookingId, 70);

    expect((await getCustomerBookings('customer_1'))[0]!.status).toBe('expired');
  });

  it('throws instead of showing stale hours when expiry cannot run', async () => {
    app.fake.failNext('rpc:booking_expire_overdue');

    await expect(releaseExpiredHolds()).rejects.toThrow(/\[db\]/);
  });
});
