// @vitest-environment node
// AI-authored (Claude Code), feature 009.
import { DateTime } from 'luxon';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAvailability } from '@/lib/slots/get-availability';
import { STUDIO_ID, dayHours, futureDay } from '../../helpers/booking-db';
import { createAppDb, reserve, type AppDb } from '../../helpers/app-db';

vi.mock('@/lib/supabase/server', async () => (await import('../../helpers/app-db')).supabaseServerMock);

let app: AppDb;

const range = (fromDate: string, toDate = fromDate, studioId = STUDIO_ID) =>
  getAvailability({ studioId, fromDate, toDate });

/** The next date with this luxon weekday (1 = Monday), at least a week away. */
function next(weekday: number): string {
  let day = DateTime.now().setZone('Africa/Cairo').plus({ days: 7 });
  while (day.weekday !== weekday) day = day.plus({ days: 1 });
  return day.toISODate()!;
}

async function slotsWith(status: string, date: string) {
  const result = await range(date);
  if (!result.ok) throw new Error(result.error);
  return result.slots.filter((s) => s.status === status).map((s) => s.startUtc);
}

beforeAll(async () => {
  app = await createAppDb();
}, 60_000);

beforeEach(async () => {
  await app.fake.reset();
  await app.db.exec('UPDATE studio_schedules SET is_active = (day_of_week <> 5)');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('getAvailability', () => {
  it('returns INVALID_DATE_RANGE when range > 30 days', async () => {
    expect(await range('2026-12-01', '2027-02-01')).toEqual({ ok: false, error: 'INVALID_DATE_RANGE' });
  });

  it('returns INVALID_DATE_RANGE when fromDate > toDate', async () => {
    expect(await range('2026-12-10', '2026-12-01')).toEqual({ ok: false, error: 'INVALID_DATE_RANGE' });
  });

  it.each(['nonexistent', '00000000-0000-0000-0000-0000000000ff'])(
    'returns STUDIO_NOT_FOUND for the studio "%s"',
    async (studioId) => {
      const day = futureDay(5);
      expect(await range(day, day, studioId)).toEqual({ ok: false, error: 'STUDIO_NOT_FOUND' });
    },
  );

  it('excludes Friday slots from result', async () => {
    expect(await range(next(5))).toEqual({ ok: true, slots: [] });
  });

  it('excludes a day the studio schedule closes', async () => {
    await app.db.exec('UPDATE studio_schedules SET is_active = false WHERE day_of_week = 1');

    expect(await range(next(1))).toEqual({ ok: true, slots: [] });
  });

  it('marks every hour of every session of an active order as reserved', async () => {
    const day = futureDay(5);
    const hours = dayHours(day);
    await reserve(app, 'user_a', [...hours.slice(1, 3), ...hours.slice(8, 11)]);
    const released = await reserve(app, 'user_b', hours.slice(14, 16));
    await app.db.query(`UPDATE bookings SET status = 'expired' WHERE id = $1`, [released.booking_id]);

    expect(await slotsWith('reserved', day)).toEqual([...hours.slice(1, 3), ...hours.slice(8, 11)]);
  });

  it('marks hours that have started as past', async () => {
    const yesterday = DateTime.now().setZone('Africa/Cairo').minus({ days: 2 });
    const day = (yesterday.weekday === 5 ? yesterday.minus({ days: 1 }) : yesterday).toISODate()!;

    expect(await slotsWith('past', day)).toEqual(dayHours(day));
  });

  it('reports INTERNAL, never an empty calendar, when the data cannot be read', async () => {
    app.fake.failNext('select:booking_sessions');

    expect(await range(futureDay(5))).toEqual({ ok: false, error: 'INTERNAL' });
  });
});
