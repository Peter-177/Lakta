import { DateTime } from 'luxon';
import { findStudio, listClosedWeekdays, listReservedSessions } from '@/lib/db/queries';
import { generateHourSlots } from './generate-day-slots';
import { rangesOverlap } from '@/lib/booking/sessions';
import type { GetAvailabilityInput, GetAvailabilityResult, SlotWindow } from './types';

const STUDIO_TIMEZONE = 'Africa/Cairo';
const MAX_RANGE_DAYS = 30;

/**
 * Returns the slot grid for a range of Cairo operating days.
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
    // Nothing is expired here: the database does it every minute (migration 008), and a new
    // booking expires overdue holds itself before it reserves.
    const [studio, closedWeekdays] = await Promise.all([findStudio(studioId), listClosedWeekdays(studioId)]);
    if (!studio) {
      return { ok: false, error: 'STUDIO_NOT_FOUND' };
    }

    // Friday is always closed; the studio's schedule can close more days.
    const closedDays = new Set<number>([5, ...closedWeekdays]);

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

    const reserved = await listReservedSessions(
      studioId,
      allSlots[0]!.startUtc,
      allSlots[allSlots.length - 1]!.endUtc,
    );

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
