// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import { callBookingFunction } from '@/lib/booking/rpc';
import { getBooking } from '@/lib/booking/get-booking';
import { getCustomerBookings } from '@/lib/booking/get-customer-bookings';
import { getAvailability } from '@/lib/slots/get-availability';
import type { Booking, BookingStatus, JsonDatabase } from '@/lib/db/json-store';

const STUDIO_ID = '00000000-0000-0000-0000-000000000001';
const BOOKING_ID = '00000000-0000-0000-0000-00000000000a';
const DEADLINE = Date.parse('2026-12-01T22:00:00.000Z');

const store = vi.hoisted(() => ({ db: null as unknown as JsonDatabase, writes: 0 }));
vi.mock('@/lib/db/json-store', () => ({
  readDb: () => structuredClone(store.db),
  writeDb: (db: JsonDatabase) => {
    store.db = db;
    store.writes++;
  },
}));

const booking = () => store.db.bookings[0]!;
const seed = (status: BookingStatus = 'awaiting_payment') => {
  store.writes = 0;
  store.db = {
    studios: [],
    studio_schedules: [],
    notification_logs: [],
    bookings: [
      {
        id: BOOKING_ID,
        studio_id: STUDIO_ID,
        customer_id: 'customer_1',
        status,
        expires_at: new Date(DEADLINE).toISOString(),
        sessions: [{ start_utc: '2026-12-05T06:00:00.000Z', end_utc: '2026-12-05T09:00:00.000Z' }],
        slot_start_utc: '2026-12-05T06:00:00.000Z',
        slot_end_utc: '2026-12-05T09:00:00.000Z',
        created_at: '2026-12-01T10:00:00.000Z',
      } as Booking,
    ],
  };
};

async function reservedHours() {
  const result = await getAvailability({ studioId: STUDIO_ID, fromDate: '2026-12-05', toDate: '2026-12-05' });
  if (!result.ok) throw new Error(result.error);
  return result.slots.filter((s) => s.status === 'reserved').length;
}

describe('unpaid hold expiry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    seed();
  });
  afterEach(() => vi.useRealTimers());

  it('keeps the hold through the 60-second grace', async () => {
    vi.setSystemTime(DEADLINE + 60_000);
    expect(releaseExpiredHolds()).toBe(0);
    expect(await reservedHours()).toBe(3);
    expect(booking().status).toBe('awaiting_payment');
    expect(store.writes).toBe(0);
  });

  it('frees every hour as soon as the calendar is read after the grace', async () => {
    vi.setSystemTime(DEADLINE + 60_001);
    expect(await reservedHours()).toBe(0);
    expect(booking().status).toBe('expired');
    expect(booking().audit_log).toMatchObject([
      { actor_type: 'system', actor_id: null, action: 'expired', previous_status: 'awaiting_payment' },
    ]);
  });

  it('records the expiry once, however often it runs', async () => {
    vi.setSystemTime(DEADLINE + 60_001);
    expect(releaseExpiredHolds()).toBe(1);
    expect(releaseExpiredHolds()).toBe(0);
    await reservedHours();
    expect(booking().audit_log).toHaveLength(1);
    expect(store.writes).toBe(1);
  });

  it.each(['proof_uploaded', 'confirmed'] as const)('never expires a %s booking', async (status) => {
    seed(status);
    vi.setSystemTime(DEADLINE + 24 * 60 * 60 * 1000);
    expect(releaseExpiredHolds()).toBe(0);
    expect(await reservedHours()).toBe(3);
  });

  it('shows the expired status on the customer pages', async () => {
    vi.setSystemTime(DEADLINE + 60_001);
    expect(await getBooking(BOOKING_ID)).toMatchObject({ ok: true, booking: { status: 'expired' } });
    seed();
    expect((await getCustomerBookings('customer_1'))[0]!.status).toBe('expired');
  });

  it('refuses a receipt for an overdue hold and saves the expiry', async () => {
    vi.setSystemTime(DEADLINE + 60_001);
    const result = await callBookingFunction('booking_submit_proof', {
      p_booking_id: BOOKING_ID,
      p_customer_id: 'customer_1',
      p_payment_proof_url: '/uploads/x.png',
    });
    expect(result).toEqual({ ok: false, error: 'HOLD_EXPIRED' });
    expect(booking().status).toBe('expired');
  });
});
