// @vitest-environment node
/**
 * Anti-double-booking through booking_create (001 US2, SC-001), on PGlite. PGlite has
 * one connection; real races are in tests/concurrency/booking-overlap.test.ts.
 */
import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
import {
  createBookingDb,
  futureHours,
  reserve,
  STUDIO_ID,
  type BookingDb,
} from '../../helpers/booking-db';

describe('Anti-double-booking (booking_create SQL function)', () => {
  let bdb: BookingDb;

  beforeAll(async () => {
    bdb = await createBookingDb();
  }, 60_000);

  beforeEach(async () => {
    await bdb.reset();
  });

  afterAll(async () => {
    await bdb.db.close();
  });

  const activeSessions = async () =>
    (
      await bdb.row<{ n: number }>(
        'SELECT count(*)::int AS n FROM booking_sessions WHERE studio_id = $1 AND is_active',
        [STUDIO_ID],
      )
    ).n;

  it('sequential: the first order wins, the second gets SLOT_CONFLICT', async () => {
    const hours = futureHours(5, 4);

    expect((await reserve(bdb, 'user-a', hours)).ok).toBe(true);
    expect(await reserve(bdb, 'user-b', hours)).toMatchObject({ ok: false, error: 'SLOT_CONFLICT' });
    expect(await activeSessions()).toBe(1);
  });

  it('requests sent together: exactly one wins', async () => {
    const hours = futureHours(6, 6);

    const results = await Promise.all([reserve(bdb, 'user-c', hours), reserve(bdb, 'user-d', hours)]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => r.error === 'SLOT_CONFLICT')).toHaveLength(1);
    expect(await activeSessions()).toBe(1);
  });

  it('an expired booking releases its hours', async () => {
    const hours = futureHours(7, 2);
    const first = await reserve(bdb, 'user-e', hours);
    await bdb.db.query("UPDATE bookings SET status = 'expired' WHERE id = $1", [first.booking_id]);

    expect((await reserve(bdb, 'user-f', hours)).ok).toBe(true);
    expect(await activeSessions()).toBe(1);
  });
});
