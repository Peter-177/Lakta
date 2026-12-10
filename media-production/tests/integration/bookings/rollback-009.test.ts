// @vitest-environment node
// AI-authored (Claude Code), feature 009.
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBookingDb, futureDay, dayHours, futureHours, reserve, createArgs, STUDIO_ID, type BookingDb } from '../../helpers/booking-db';

const sql = (folder: string, file: string) =>
  readFileSync(join(process.cwd(), 'supabase', folder, file), 'utf-8');
const migration = () => sql('migrations', '009_hourly_multi_session.sql');
const rollback = () => sql('rollbacks', '009_hourly_multi_session_rollback.sql');

let bdb: BookingDb;

beforeEach(async () => {
  bdb = await createBookingDb();
}, 60_000);

afterEach(async () => {
  await bdb.db.close();
});

const hasSessionsTable = async () =>
  (await bdb.row<{ t: string | null }>("SELECT to_regclass('public.booking_sessions')::text AS t")).t !== null;

/** The 007 booking_create takes one fixed 2-hour slot; 08:00 plus 4 hours is on its grid. */
function oldCreate(customerId: string) {
  const operatingDay = futureDay(5);
  const args: Record<string, unknown> = { ...createArgs(customerId) };
  delete args.p_hour_starts;
  return bdb.rpc('booking_create', {
    ...args,
    p_operating_day: operatingDay,
    p_slot_start: dayHours(operatingDay)[4],
  });
}

describe('rollback of migration 009', () => {
  it('applies, rolls back and applies again, giving old bookings their session', async () => {
    await bdb.db.exec(rollback());
    expect(await hasSessionsTable()).toBe(false);

    const old = await oldCreate('user_a');
    expect(old.error).toBeNull();
    expect(old.data).toMatchObject({ ok: true });

    await bdb.db.exec(migration());

    const sessions = await bdb.db.query<{ is_active: boolean; hours: number }>(
      'SELECT is_active, (extract(epoch FROM end_utc - start_utc) / 3600)::int AS hours FROM booking_sessions',
    );
    expect(sessions.rows).toEqual([{ is_active: true, hours: 2 }]);
    // The backfilled hours are protected.
    expect(await reserve(bdb, 'user_b', futureHours(5, 5, 2))).toMatchObject({ error: 'SLOT_CONFLICT' });
  });

  it('restores the old double-booking index', async () => {
    await bdb.db.exec(rollback());

    expect((await oldCreate('user_a')).data).toMatchObject({ ok: true });
    expect((await oldCreate('user_b')).data).toMatchObject({ error: 'SLOT_CONFLICT' });
  });

  it('refuses when a booking cannot fit the old shape, and changes nothing', async () => {
    await reserve(bdb, 'user_a', futureHours(5, 2, 3));

    await expect(bdb.db.exec(rollback())).rejects.toThrow(/Rollback refused/);
    await bdb.db.exec('ROLLBACK');

    expect(await hasSessionsTable()).toBe(true);
    expect((await bdb.row<{ n: number }>(
      'SELECT count(*)::int AS n FROM booking_sessions WHERE studio_id = $1', [STUDIO_ID])).n).toBe(1);
  });
});
