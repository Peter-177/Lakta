// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getAvailability } from '@/lib/slots/get-availability';
import type { Booking, JsonDatabase } from '@/lib/db/json-store';

const STUDIO_ID = '00000000-0000-0000-0000-000000000001';
const store = vi.hoisted(() => ({ db: null as unknown as JsonDatabase }));

vi.mock('@/lib/db/json-store', () => ({ readDb: () => store.db }));

const range = (fromDate: string, toDate = fromDate, studioId = STUDIO_ID) =>
  getAvailability({ studioId, fromDate, toDate });

describe('getAvailability', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
    store.db = { studios: [], studio_schedules: [], bookings: [], notification_logs: [] };
  });
  afterEach(() => vi.useRealTimers());

  it('returns INVALID_DATE_RANGE when range > 30 days', async () => {
    expect(await range('2026-12-01', '2027-02-01')).toEqual({ ok: false, error: 'INVALID_DATE_RANGE' });
  });

  it('returns INVALID_DATE_RANGE when fromDate > toDate', async () => {
    expect(await range('2026-12-10', '2026-12-01')).toEqual({ ok: false, error: 'INVALID_DATE_RANGE' });
  });

  it('returns STUDIO_NOT_FOUND when studio does not exist', async () => {
    expect(await range('2026-12-05', '2026-12-05', 'nonexistent')).toEqual({ ok: false, error: 'STUDIO_NOT_FOUND' });
  });

  it('excludes Friday slots from result', async () => {
    expect(await range('2026-12-04')).toEqual({ ok: true, slots: [] });
  });

  it('marks every hour of every session of an active order as reserved', async () => {
    store.db.bookings = [
      {
        studio_id: STUDIO_ID,
        status: 'awaiting_payment',
        sessions: [
          { start_utc: '2026-12-05T06:00:00.000Z', end_utc: '2026-12-05T08:00:00.000Z' },
          { start_utc: '2026-12-05T12:00:00.000Z', end_utc: '2026-12-05T15:00:00.000Z' },
        ],
      } as Booking,
      {
        studio_id: STUDIO_ID,
        status: 'expired',
        slot_start_utc: '2026-12-05T18:00:00.000Z',
        slot_end_utc: '2026-12-05T20:00:00.000Z',
      } as Booking,
    ];
    const result = await range('2026-12-05');
    if (!result.ok) throw new Error(result.error);
    expect(result.slots.filter((s) => s.status === 'reserved').map((s) => s.startUtc.slice(11, 16))).toEqual([
      '06:00', '07:00', '12:00', '13:00', '14:00',
    ]);
  });
});
