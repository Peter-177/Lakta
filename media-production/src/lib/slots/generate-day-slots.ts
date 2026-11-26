import { DateTime } from 'luxon';
import type { SlotWindow, GetDaySlotsInput } from './types';

// Fixed 10-slot schedule: 08:00–22:00 (even hours), then overnight 00:00 and 02:00.
// 00:00 and 02:00 are on the NEXT Cairo calendar day but attributed to operatingDayDate.
const SLOT_CAIRO_TIMES = [
  '08:00', '10:00', '12:00', '14:00',
  '16:00', '18:00', '20:00', '22:00',
  '00:00', '02:00',
] as const;

/**
 * The bookable hours of a Cairo operating day, 08:00 until 04:00 the next morning.
 * Steps through real UTC hours, so each hour is unique and back-to-back even on the
 * nights the clocks change (when the day has 19 or 21 hours).
 */
export function generateHourSlots({ operatingDayDate, studioTimezone }: GetDaySlotsInput): SlotWindow[] {
  const day = DateTime.fromISO(operatingDayDate, { zone: studioTimezone });
  if (!day.isValid) {
    throw new Error(`Invalid operatingDayDate: ${operatingDayDate}`);
  }
  const close = day.plus({ days: 1 }).set({ hour: 4 });

  const slots: SlotWindow[] = [];
  for (let start = day.set({ hour: 8 }).toUTC(); start < close; start = start.plus({ hours: 1 })) {
    slots.push({
      operatingDayDate,
      slotIndex: slots.length,
      startCairoTime: start.setZone(studioTimezone).toFormat('HH:mm'),
      startUtc: start.toISO()!,
      endUtc: start.plus({ hours: 1 }).toISO()!,
      status: 'available',
    });
  }
  return slots;
}

/**
 * Returns 10 SlotWindow objects for a Cairo operating day.
 * Pure function — no DB access. Status defaults to 'available'.
 * Callers (getAvailability) are responsible for marking reserved/past slots.
 *
 * Constitution Principle III: all timestamps stored and returned in UTC.
 * Africa/Cairo IANA zone is used via luxon — never a hardcoded +2/+3 offset.
 */
export function generateDaySlots({ operatingDayDate, studioTimezone }: GetDaySlotsInput): SlotWindow[] {
  const [year, month, day] = operatingDayDate.split('-').map(Number);
  const baseDate = DateTime.fromObject({ year, month, day }, { zone: studioTimezone });

  if (!baseDate.isValid) {
    throw new Error(`Invalid operatingDayDate: ${operatingDayDate}`);
  }

  return SLOT_CAIRO_TIMES.map((startCairoTime, slotIndex) => {
    const [hour, minute] = startCairoTime.split(':').map(Number);

    // Overnight slots (00:00, 02:00): they start on the next Cairo calendar day
    // but belong to this operating day's session.
    const isOvernight = hour < 8;
    const slotDate = isOvernight ? baseDate.plus({ days: 1 }) : baseDate;

    const startLocal = slotDate.set({ hour, minute, second: 0, millisecond: 0 });
    const startUtcDt = startLocal.toUTC();
    const endUtcDt = startUtcDt.plus({ minutes: 120 });

    return {
      operatingDayDate,
      slotIndex,
      startCairoTime,
      startUtc: startUtcDt.toISO()!,
      endUtc: endUtcDt.toISO()!,
      status: 'available' as const,
    };
  });
}
