import { DateTime } from 'luxon';
import { readDb } from '@/lib/db/json-store';
import { releaseExpiredHolds } from '@/lib/booking/hold-expiry';
import { generateHourSlots } from './generate-day-slots';
import { bookingSessions, rangesOverlap } from '@/lib/booking/sessions';
import type { GetAvailabilityInput, GetAvailabilityResult, SlotWindow } from './types';

const STUDIO_TIMEZONE = 'Africa/Cairo';
const MAX_RANGE_DAYS = 30;

/**
 * Returns the slot grid for a range of Cairo operating days using the local JSON DB.
 */
export async function getAvailability(
  input: GetAvailabilityInput
): Promise<GetAvailabilityResult> {
  const { studioId, fromDate, toDate } = input;

  // ── Validate date range ───────────────────────────────────────────────
  const from = DateTime.fromISO(fromDate, { zone: STUDIO_TIMEZONE });
  const to = DateTime.fromISO(toDate, { zone: STUDIO_TIMEZONE });

  if (!from.isValid || !to.isValid || from > to) {
    return { ok: false, error: 'INVALID_DATE_RANGE' };
  }

  const rangeDays = to.diff(from, 'days').days;
  if (rangeDays > MAX_RANGE_DAYS) {
    return { ok: false, error: 'INVALID_DATE_RANGE' };
  }

  try {
    releaseExpiredHolds();
    const db = readDb();
    const studio = db.studios.find((s) => s.id === studioId);
    if (!studio && studioId !== '00000000-0000-0000-0000-000000000001') {
      return { ok: false, error: 'STUDIO_NOT_FOUND' };
    }

    const closedDays = new Set<number>([5]); // Friday (day 5) is closed
    const schedules = db.studio_schedules.filter((s) => s.studio_id === studioId);
    for (const s of schedules) {
      if (!s.is_active) closedDays.add(s.day_of_week);
    }

    // ── Build list of operating days in range ────────────────────────────
    const operatingDates: string[] = [];
    let cursor = from;
    while (cursor <= to) {
      const dayOfWeek = cursor.weekday % 7;
      if (!closedDays.has(dayOfWeek)) {
        operatingDates.push(cursor.toISODate()!);
      }
      cursor = cursor.plus({ days: 1 });
    }

    if (operatingDates.length === 0) {
      return { ok: true, slots: [] };
    }

    // ── Generate all slots for operating days ────────────────────────────
    const allSlots: SlotWindow[] = operatingDates.flatMap((date) =>
      generateHourSlots({ operatingDayDate: date, studioTimezone: STUDIO_TIMEZONE })
    );

    // Active bookings in DB
    const activeBookings = db.bookings.filter(
      (b) =>
        b.studio_id === studioId &&
        ['awaiting_payment', 'proof_uploaded', 'confirmed'].includes(b.status)
    );
    const reserved = activeBookings.flatMap(bookingSessions);

    const nowMs = Date.now();

    // ── Merge availability into slots ────────────────────────────────────
    const slots = allSlots.map((slot): SlotWindow => {
      const startMs = new Date(slot.startUtc).getTime();
      if (startMs < nowMs) return { ...slot, status: 'past' };
      if (reserved.some((range) => rangesOverlap(range, slot))) return { ...slot, status: 'reserved' };
      return slot;
    });

    return { ok: true, slots };
  } catch (err) {
    console.error('[getAvailability] Error:', err);
    return { ok: false, error: 'INTERNAL' };
  }
}
