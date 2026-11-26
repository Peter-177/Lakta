/**
 * T011 — Anti-double-booking integration tests (US2)
 *
 * Uses PGlite (in-process Postgres) with all migrations applied.
 * Mocks Clerk's `currentUser` / `auth` so `createBooking` can be called without
 * a real Clerk session, and swaps out the Supabase client with one backed by PGlite.
 *
 * SC-001: simultaneous requests → exactly one ok, zero double-bookings.
 */
import { beforeAll, beforeEach, afterAll, describe, it, expect, vi } from 'vitest';
import { createBookingDb, futureSlot, STUDIO_ID } from '../../helpers/booking-db';
import type { BookingDb } from '../../helpers/booking-db';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type RpcResult = { ok: boolean; error?: string; booking_id?: string; existing_booking_id?: string };

async function directCreate(
  bdb: BookingDb,
  customerId: string,
  slot = futureSlot(),
): Promise<RpcResult> {
  const { data, error } = await bdb.rpc('booking_create', {
    p_studio_id: STUDIO_ID,
    p_customer_id: customerId,
    p_operating_day: slot.operatingDayDate,
    p_slot_start: slot.slotStartUtc,
    p_customer_name: 'Test Customer',
    p_customer_email: 'test@example.com',
    p_customer_phone: '01012345678',
    p_locale: 'en',
  });
  if (error) return { ok: false, error: error.message };
  return data as RpcResult;
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('Anti-double-booking (booking_create SQL function)', () => {
  let bdb: BookingDb;

  beforeAll(async () => {
    bdb = await createBookingDb();
  });

  beforeEach(async () => {
    await bdb.reset();
  });

  afterAll(async () => {
    await bdb.db.close?.();
  });

  // -------------------------------------------------------------------------
  // T011-1: Sequential conflict
  // -------------------------------------------------------------------------
  it('sequential: first insert succeeds, second returns SLOT_CONFLICT', async () => {
    const slot = futureSlot(5, 2);
    const r1 = await directCreate(bdb, 'user-a', slot);
    const r2 = await directCreate(bdb, 'user-b', slot);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(false);
    expect(r2.error).toBe('SLOT_CONFLICT');

    // Exactly one booking in DB
    const { rows } = await bdb.db.query<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM bookings WHERE studio_id = $1 AND slot_start_utc = $2`,
      [STUDIO_ID, slot.slotStartUtc],
    );
    expect(rows[0]!.c).toBe(1);
  });

  // -------------------------------------------------------------------------
  // T011-2: Concurrent inserts — exactly one wins
  // -------------------------------------------------------------------------
  it('concurrent: Promise.all → exactly 1 ok, 1 SLOT_CONFLICT', async () => {
    const slot = futureSlot(6, 3);
    const [r1, r2] = await Promise.all([
      directCreate(bdb, 'user-c', slot),
      directCreate(bdb, 'user-d', slot),
    ]);

    const successes = [r1, r2].filter((r) => r.ok);
    const conflicts = [r1, r2].filter((r) => !r.ok && r.error === 'SLOT_CONFLICT');

    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(1);

    // Confirm no phantom row exists
    const { rows } = await bdb.db.query<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM bookings
       WHERE studio_id = $1 AND slot_start_utc = $2
         AND status IN ('awaiting_payment','proof_uploaded','confirmed')`,
      [STUDIO_ID, slot.slotStartUtc],
    );
    expect(rows[0]!.c).toBe(1);
  });

  // -------------------------------------------------------------------------
  // T011-3: Expired slot is rebookable
  // -------------------------------------------------------------------------
  it('expired booking releases the slot for a new booking', async () => {
    const slot = futureSlot(7, 1);
    const first = await directCreate(bdb, 'user-e', slot);
    expect(first.ok).toBe(true);

    // Expire the booking
    await bdb.db.exec(
      `UPDATE bookings SET status = 'expired' WHERE id = '${first.booking_id}'`,
    );

    const second = await directCreate(bdb, 'user-f', slot);
    expect(second.ok).toBe(true);
    expect(second.booking_id).toBeTruthy();
  });

  // -------------------------------------------------------------------------
  // T011-4: Friday operating day → FRIDAY_CLOSED
  // -------------------------------------------------------------------------
  it('Friday operating day returns FRIDAY_CLOSED', async () => {
    // Find the next Friday
    const { DateTime } = await import('luxon');
    let friday = DateTime.now().setZone('Africa/Cairo').plus({ days: 1 });
    while (friday.weekday !== 5) friday = friday.plus({ days: 1 });
    const operatingDayDate = friday.toISODate()!;

    // Slot start: 10:00 Cairo on that Friday
    const slotStart = friday
      .set({ hour: 10, minute: 0, second: 0, millisecond: 0 })
      .toUTC()
      .toISO()!;

    const result = await bdb.rpc('booking_create', {
      p_studio_id: STUDIO_ID,
      p_customer_id: 'user-friday',
      p_operating_day: operatingDayDate,
      p_slot_start: slotStart,
      p_customer_name: 'Test',
      p_customer_email: 'test@example.com',
      p_customer_phone: '01012345678',
      p_locale: 'en',
    });

    const data = result.data as RpcResult;
    expect(data.ok).toBe(false);
    expect(data.error).toBe('FRIDAY_CLOSED');
  });

  // -------------------------------------------------------------------------
  // T011-5: One-active-booking-per-customer guard
  // -------------------------------------------------------------------------
  it('customer with an active booking cannot create a second one on a different slot', async () => {
    const slot1 = futureSlot(8, 0);
    const slot2 = futureSlot(8, 1);

    const r1 = await directCreate(bdb, 'user-g', slot1);
    expect(r1.ok).toBe(true);

    const r2 = await directCreate(bdb, 'user-g', slot2);
    expect(r2.ok).toBe(false);
    expect(r2.error).toBe('EXISTING_PENDING_BOOKING');
    expect(r2.existing_booking_id).toBe(r1.booking_id);
  });

  // -------------------------------------------------------------------------
  // T011-6: Invalid (non-grid) slot time is rejected
  // -------------------------------------------------------------------------
  it('non-grid slot time returns INVALID_SLOT_TIME', async () => {
    const slot = futureSlot(9, 2);
    // Shift the start by 1 minute — not on the 2-hour grid
    const badStart = new Date(new Date(slot.slotStartUtc).getTime() + 60_000).toISOString();

    const result = await bdb.rpc('booking_create', {
      p_studio_id: STUDIO_ID,
      p_customer_id: 'user-h',
      p_operating_day: slot.operatingDayDate,
      p_slot_start: badStart,
      p_customer_name: 'Test',
      p_customer_email: 'test@example.com',
      p_customer_phone: '01012345678',
      p_locale: 'en',
    });

    const data = result.data as RpcResult;
    expect(data.ok).toBe(false);
    expect(data.error).toBe('INVALID_SLOT_TIME');
  });
});
