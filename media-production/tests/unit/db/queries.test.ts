// @vitest-environment node
// AI-authored (Claude Code), feature 009.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  countBookings,
  findBooking,
  findProofByStoragePath,
  findStudio,
  listBookings,
  listBookingsPage,
  listPendingRefunds,
  listReservedSessions,
} from '@/lib/db/queries';
import { STUDIO_ID, dayHours, futureDay } from '../../helpers/booking-db';
import { confirmedBooking, createAppDb, reserve, submitProof, type AppDb } from '../../helpers/app-db';

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);

let app: AppDb;

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);
beforeEach(() => app.fake.reset());

/** Two separate two-hour sessions on one day. */
const twoSessions = () => {
  const hours = dayHours(futureDay(6));
  return [...hours.slice(6, 8), ...hours.slice(1, 3)];
};

describe('queries: one booking', () => {
  it('returns times as UTC ISO strings and sessions in time order', async () => {
    const hours = twoSessions();
    const created = await reserve(app, 'user_a', hours);

    const booking = await findBooking(created.booking_id);

    expect(booking).toMatchObject({
      id: created.booking_id,
      studio_id: STUDIO_ID,
      customer_id: 'user_a',
      status: 'awaiting_payment',
      deposit_amount_egp: 200,
      customer_locale: 'en',
      slot_start_utc: hours[2],
      current_proof_id: null,
      confirmed_at: null,
    });
    expect(booking!.sessions.map((s) => s.startUtc)).toEqual([hours[2], hours[0]]);
    // The same format the slot grid uses, so strings compare equal.
    expect(booking!.sessions[0]!.startUtc).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(booking!.expires_at).toMatch(/\.\d{3}Z$/);
  });

  it('returns null for an unknown or malformed id', async () => {
    expect(await findBooking('00000000-0000-0000-0000-0000000000ff')).toBeNull();
    expect(await findBooking('not-a-uuid')).toBeNull();
  });

  it('reads the studio', async () => {
    expect(await findStudio(STUDIO_ID)).toMatchObject({ id: STUDIO_ID, name: 'Lakta Media Production' });
    expect(await findStudio('not-a-uuid')).toBeNull();
  });

  it('finds a receipt by its stored path', async () => {
    const created = await reserve(app, 'user_a');
    const proof = await submitProof(app, created.booking_id, 'user_a');
    const { storage_path } = await app.row<{ storage_path: string }>(
      'SELECT storage_path FROM payment_proofs WHERE id = $1',
      [proof.proof_id],
    );

    expect(await findProofByStoragePath(storage_path)).toMatchObject({ id: proof.proof_id });
    expect(await findProofByStoragePath('nothing/here.png')).toBeNull();
  });
});

describe('queries: lists', () => {
  async function fiveCustomers() {
    for (let i = 0; i < 5; i++) {
      await reserve(app, `user_${i}`, dayHours(futureDay(5)).slice(i * 2, i * 2 + 2));
    }
  }

  it('returns every row when the server limits the rows per request', async () => {
    await fiveCustomers();
    app.fake.settings.maxRows = 2;

    const all = await listBookings({});

    expect(new Set(all.map((b) => b.customer_id)).size).toBe(5);
    expect(all).toHaveLength(5);
  });

  it('pages the newest bookings and reports the full total', async () => {
    await fiveCustomers();

    const page = await listBookingsPage({}, 2);

    expect(page.total).toBe(5);
    expect(page.bookings.map((b) => b.customer_id)).toEqual(['user_4', 'user_3']);
  });

  it('filters by customer and status, and counts', async () => {
    await fiveCustomers();
    await confirmedBooking(app, 'user_x', dayHours(futureDay(7)).slice(0, 2));

    expect(await listBookings({ customerId: 'user_x' })).toHaveLength(1);
    expect(await countBookings({ statuses: ['confirmed'] })).toBe(1);
    expect(await countBookings({ statuses: ['awaiting_payment'] })).toBe(5);
    expect(await countBookings({})).toBe(6);
  });

  it('returns only the active sessions that overlap a time range', async () => {
    const day = dayHours(futureDay(5));
    await reserve(app, 'user_a', day.slice(2, 4));
    const other = await reserve(app, 'user_b', day.slice(8, 10));
    await app.db.query(`UPDATE bookings SET status = 'expired' WHERE id = $1`, [other.booking_id]);

    expect(await listReservedSessions(STUDIO_ID, day[0]!, day[19]!)).toEqual([
      { startUtc: day[2], endUtc: day[4] },
    ]);
    // A range that ends where the session starts does not include it.
    expect(await listReservedSessions(STUDIO_ID, day[0]!, day[2]!)).toEqual([]);
  });

  it('returns pending refunds with the booking details', async () => {
    const { bookingId } = await confirmedBooking(app, 'user_a');
    await app.rpc('booking_cancel', {
      p_booking_id: bookingId,
      p_customer_id: 'user_a',
      p_accepted_outcome: 'refundable',
      p_destination: '01012345678',
      p_reason: null,
    });

    expect(await listPendingRefunds()).toEqual([
      expect.objectContaining({
        booking_id: bookingId,
        amount_egp: 100,
        instapay_destination: '01012345678',
        customer_name: 'Test Customer',
      }),
    ]);
  });
});

describe('queries: errors', () => {
  it.each([
    ['one booking', () => findBooking('00000000-0000-0000-0000-0000000000ff')],
    ['a list', () => listBookings({})],
    ['a count', () => countBookings({})],
    ['the reserved sessions', () => listReservedSessions(STUDIO_ID, '2026-12-05T00:00:00Z', '2026-12-06T00:00:00Z')],
    ['the refunds', () => listPendingRefunds()],
  ])('throws, never returns empty data, when %s cannot be read', async (_label, read) => {
    app.fake.settings.down = true;

    await expect(read()).rejects.toThrow(/\[db\]/);
  });
});
